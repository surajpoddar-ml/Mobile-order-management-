import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { queryAll, queryGet, queryRun } from '../database/db.js';
import { verifyToken, requireAdmin } from '../middleware/auth.js';
import { createNotification } from '../services/notificationService.js';
import { calculateOrderAmount } from '../services/paymentService.js';
import { uploadFileToS3 } from '../services/s3Service.js';
import { broadcastRankingUpdate } from '../services/socketService.js';
import jwt from 'jsonwebtoken';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'mobile_parts_super_secret_jwt_key_2026_auth_system';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const paymentUploadDir = path.resolve(__dirname, '../../uploads/payments');

// Ensure payments upload directory exists
if (!fs.existsSync(paymentUploadDir)) {
  fs.mkdirSync(paymentUploadDir, { recursive: true });
}

// Multer storage for payment screenshot proofs
const paymentStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, paymentUploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const cleanBase = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9]/g, '_');
    const unique = `${Date.now()}_${Math.round(Math.random() * 1e6)}`;
    cb(null, `proof_${cleanBase}_${unique}${ext}`);
  }
});

const fileFilter = (req, file, cb) => {
  const allowed = /\.(jpg|jpeg|png|webp|gif|pdf)$/i;
  if (allowed.test(path.extname(file.originalname)) || file.mimetype.startsWith('image/')) {
    cb(null, true);
  } else {
    cb(new Error('Only image files (JPG, PNG, WEBP) are supported for payment screenshots.'));
  }
};

const upload = multer({
  storage: paymentStorage,
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB max
  fileFilter
});

/**
 * 0. Upload Payment Screenshot Proof
 */
router.post('/upload-payment-proof', verifyToken, upload.single('paymentProof'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No screenshot file uploaded.' });
    }
    let fileUrl = `/uploads/payments/${req.file.filename}`;
    let s3Result = null;
    try {
      s3Result = await uploadFileToS3({
        filePath: req.file.path,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        folder: 'payments'
      });
      if (s3Result?.url) {
        fileUrl = s3Result.url;
      }
    } catch (e) {
      console.warn('[AWS S3] Payment proof fallback to local:', e.message);
    }

    return res.status(200).json({
      success: true,
      message: 'Payment screenshot uploaded successfully.',
      fileUrl,
      fileName: s3Result?.filename || req.file.filename,
      storage: s3Result?.url ? 's3' : 'local'
    });
  } catch (error) {
    console.error('Error uploading payment proof:', error);
    return res.status(500).json({ success: false, message: 'Failed to upload payment proof.' });
  }
});

/**
 * 1. Create a New Order
 * Requires user authentication via verifyToken middleware (Customer or Distributor)
 */
router.post('/', verifyToken, async (req, res) => {
  try {
    const {
      customerName,
      customerEmail,
      customerPhone,
      shippingAddress,
      district,
      city,
      state,
      postalCode,
      items,
      totalAmount,
      paymentMethod = 'Cash on Delivery',
      paymentReference = null,
      transactionId = null,
      paymentScreenshot = null,
      notes = ''
    } = req.body;

    // Check mandatory fields (including District)
    if (!customerName || !customerEmail || !customerPhone || !shippingAddress || !district || !items || !items.length) {
      return res.status(400).json({
        success: false,
        message: 'Missing required order details (Full Name, Email, Phone, Delivery Address, District, and Items are required).'
      });
    }

    let parsedItems = items;
    if (typeof parsedItems === 'string') {
      try { parsedItems = JSON.parse(parsedItems); } catch(e) {}
    }

    const userId = req.user.userId;
    const userType = req.user.userType;

    // Authoritative server-side price calculation
    let authoritativeTotal = Number(totalAmount) || 0;
    try {
      const calcResult = await calculateOrderAmount(parsedItems, userType);
      authoritativeTotal = calcResult.totalAmount;
    } catch (calcError) {
      return res.status(400).json({
        success: false,
        message: calcError.message || 'Error validating items and prices.'
      });
    }

    const isOnlinePayment = paymentMethod.includes('Online') || paymentMethod.includes('QR') || paymentMethod.includes('UPI');
    let paymentStatus = isOnlinePayment ? 'Pending Verification' : 'Pending (Cash on Delivery)';
    if (paymentMethod === 'Purchase with Available Credit') {
      if (userType !== 'Distributor' && userType !== 'Retailer') {
        return res.status(403).json({
          success: false,
          message: 'Purchase with Available Credit is exclusively available for wholesale distributors and approved retailers.'
        });
      }

      // Check available credit balance
      const creditRecord = await queryGet(
        'SELECT * FROM distributor_credits WHERE distributor_id = ? OR user_id = ?',
        [userId, req.user.id]
      );

      const availableCredit = creditRecord
        ? Math.max(
            0,
            Number(creditRecord.total_credit || 0) -
              Number(
                creditRecord.outstanding_balance !== undefined && creditRecord.outstanding_balance !== null
                  ? creditRecord.outstanding_balance
                  : Math.max(0, Number(creditRecord.used_credit || 0) - Number(creditRecord.total_paid || 0))
              )
          )
        : 0;

      if (availableCredit < authoritativeTotal) {
        return res.status(400).json({
          success: false,
          message: 'Insufficient credit limit. Please contact the admin/owner or support to increase your credit limit.'
        });
      }

      paymentStatus = 'Paid via Credit';
    } else if (paymentMethod.includes('Wholesale Invoice')) {
      paymentStatus = 'Invoice Net 30';
    }

    const orderNumber = `MWS-ORD-${Math.floor(100000 + Math.random() * 900000)}`;
    const now = new Date().toISOString();
    const itemsJson = typeof items === 'string' ? items : JSON.stringify(items);

    const result = await queryRun(
      `INSERT INTO orders (
        orderNumber, userId, customerName, customerEmail, customerPhone, userType,
        shippingAddress, district, city, state, postalCode, items, totalAmount, paymentMethod,
        paymentReference, transactionId, paymentScreenshot, paymentStatus, orderStatus, notes, createdDate, updatedDate
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?)`,
      [
        orderNumber,
        userId,
        customerName.trim(),
        customerEmail.trim().toLowerCase(),
        customerPhone.trim(),
        userType,
        shippingAddress.trim(),
        district.trim(),
        city ? city.trim() : '',
        state ? state.trim() : '',
        postalCode ? postalCode.trim() : '',
        itemsJson,
        authoritativeTotal,
        paymentMethod,
        paymentReference ? paymentReference.trim() : null,
        transactionId ? transactionId.trim() : null,
        paymentScreenshot || null,
        paymentStatus,
        notes || '',
        now,
        now
      ]
    );

    // Link payment_attempts if paymentReference was provided
    if (paymentReference) {
      try {
        await queryRun(
          'UPDATE payment_attempts SET orderNumber = ?, transactionId = ?, screenshotUrl = ?, updatedDate = ? WHERE paymentReference = ?',
          [orderNumber, transactionId ? transactionId.trim() : null, paymentScreenshot || null, now, paymentReference.trim()]
        );
      } catch (err) {}
    }

    // Automatically deduct distributor credit if paid via Available Credit
    if (paymentMethod === 'Purchase with Available Credit') {
      try {
        const prevCreditRecord = await queryGet(
          'SELECT * FROM distributor_credits WHERE distributor_id = ? OR user_id = ?',
          [userId, req.user.id]
        );
        const prevUsed = Number(prevCreditRecord?.used_credit || 0);
        const prevTotal = Number(prevCreditRecord?.total_credit || 0);
        const prevPaid = Number(prevCreditRecord?.total_paid || 0);
        const prevOutstanding = prevCreditRecord?.outstanding_balance !== undefined && prevCreditRecord?.outstanding_balance !== null
          ? Number(prevCreditRecord.outstanding_balance)
          : Math.max(0, prevUsed - prevPaid);
        const prevAvail = Math.max(0, prevTotal - prevOutstanding);

        const newUsed = prevUsed + authoritativeTotal;
        const newOutstanding = Math.max(0, prevOutstanding + authoritativeTotal);
        const newAvail = Math.max(0, prevTotal - newOutstanding);

        await queryRun(
          `UPDATE distributor_credits
           SET used_credit = ?,
               outstanding_balance = ?,
               available_credit = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE distributor_id = ? OR user_id = ?`,
          [newUsed, newOutstanding, newAvail, userId, req.user.id]
        );

        const txnNumber = 'TXN-CR-' + Date.now().toString(36).toUpperCase() + '-' + Math.floor(1000 + Math.random() * 9000);

        await queryRun(
          `INSERT INTO distributor_credit_transactions
           (txn_number, distributor_id, user_id, transaction_type, amount, credit_added, credit_removed,
            payment_amount, previous_credit, new_credit, outstanding_before, outstanding_after,
            reference_id, reference_order_number, description)
           VALUES (?, ?, ?, 'PURCHASE_DEDUCTION', ?, 0.00, ?, 0.00, ?, ?, ?, ?, ?, ?, ?)`,
          [
            txnNumber,
            userId,
            req.user.id,
            authoritativeTotal,
            authoritativeTotal,
            prevAvail,
            newAvail,
            prevOutstanding,
            newOutstanding,
            orderNumber,
            orderNumber,
            `Order ${orderNumber} - Purchase with Available Credit`
          ]
        );
      } catch (creditErr) {
        console.error('Error recording credit deduction:', creditErr);
      }
    }

    const createdOrder = await queryGet('SELECT * FROM orders WHERE id = ?', [result.lastID]);
    if (createdOrder) {
      try {
        createdOrder.items = JSON.parse(createdOrder.items);
      } catch (e) {}
    }

    // 1. Notify Admin of New Order (with deduplication)
    await createNotification({
      recipientId: 'ADMIN',
      recipientRole: 'Admin',
      title: `🛒 New Order: ${orderNumber}`,
      message: `${customerName} (${userType}) placed order for ₹${Number(totalAmount).toLocaleString()} via ${paymentMethod}.`,
      type: 'order_created',
      entityId: orderNumber,
      linkUrl: '/admin?tab=orders',
      dedupKey: `order_created_${orderNumber}_ADMIN`
    });

    // 2. Notify Customer or Distributor of Successful Placement
    await createNotification({
      recipientId: userId || customerEmail,
      recipientRole: userType,
      title: `Order Confirmed: ${orderNumber}`,
      message: `Your order for ₹${Number(totalAmount).toLocaleString()} has been received and is being prepared.`,
      type: 'order_created',
      entityId: orderNumber,
      linkUrl: userType === 'Distributor' ? '/distributor?tab=orders' : '/customer?tab=orders',
      dedupKey: `order_created_${orderNumber}_USER`
    });

    // 3. If online payment was used with proof, notify Admin to verify
    if (isOnlinePayment && (transactionId || paymentScreenshot)) {
      await createNotification({
        recipientId: 'ADMIN',
        recipientRole: 'Admin',
        title: `💳 Payment Proof Submitted`,
        message: `Payment proof received for ${orderNumber} (Txn ID: ${transactionId || 'Uploaded Screenshot'}). Requires approval.`,
        type: 'payment_submitted',
        entityId: orderNumber,
        linkUrl: '/admin?tab=orders',
        dedupKey: `payment_submitted_${orderNumber}_ADMIN`
      });
    }

    // 4. Broadcast live ranking update if a Retailer completed an immediate credit purchase
    if (userType === 'Retailer' && paymentStatus === 'Paid via Credit') {
      broadcastRankingUpdate('retailer_credit_order').catch(() => {});
    }

    return res.status(201).json({
      success: true,
      message: 'Order placed successfully!',
      orderNumber,
      order: createdOrder
    });
  } catch (error) {
    console.error('Error creating order:', error);
    return res.status(500).json({ success: false, message: 'Failed to create order.' });
  }
});

/**
 * 2. Get My Orders (Logged-in user)
 */
router.get('/my-orders', verifyToken, async (req, res) => {
  try {
    const orders = await queryAll(
      'SELECT * FROM orders WHERE userId = ? OR customerEmail = ? ORDER BY id DESC',
      [req.user.userId, req.user.email]
    );

    const parsedOrders = orders.map(ord => {
      let items = [];
      try {
        items = JSON.parse(ord.items);
      } catch (e) {}
      return { ...ord, items };
    });

    return res.status(200).json({
      success: true,
      count: parsedOrders.length,
      orders: parsedOrders
    });
  } catch (error) {
    console.error('Error fetching user orders:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch your orders.' });
  }
});

/**
 * 3. Track Order by Order Number or Phone / Email (Public)
 */
router.get('/track/:query', async (req, res) => {
  try {
    const q = req.params.query.trim();
    const orders = await queryAll(
      'SELECT * FROM orders WHERE orderNumber = ? OR customerPhone = ? OR customerEmail = ? ORDER BY id DESC',
      [q, q, q.toLowerCase()]
    );

    if (!orders || orders.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'No orders found matching this order number, phone, or email.'
      });
    }

    const parsed = orders.map(o => {
      let items = [];
      try {
        items = JSON.parse(o.items);
      } catch (e) {}
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        customerName: o.customerName,
        userType: o.userType,
        orderStatus: o.orderStatus,
        totalAmount: o.totalAmount,
        paymentMethod: o.paymentMethod,
        createdDate: o.createdDate,
        shippingAddress: o.shippingAddress,
        items
      };
    });

    return res.status(200).json({
      success: true,
      orders: parsed
    });
  } catch (error) {
    console.error('Error tracking order:', error);
    return res.status(500).json({ success: false, message: 'Failed to track order.' });
  }
});

/**
 * 4. Admin Endpoint: Get All Orders
 */
router.get('/admin/all', verifyToken, requireAdmin, async (req, res) => {
  try {
    const orders = await queryAll('SELECT * FROM orders ORDER BY id DESC');

    const parsedOrders = orders.map(ord => {
      let items = [];
      try {
        items = JSON.parse(ord.items);
      } catch (e) {}
      return { ...ord, items };
    });

    return res.status(200).json({
      success: true,
      count: parsedOrders.length,
      orders: parsedOrders
    });
  } catch (error) {
    console.error('Error fetching admin orders:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch all orders.' });
  }
});

/**
 * 5. Admin Endpoint: Update Order Status & Payment Status
 */
router.put('/admin/:id/status', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, paymentStatus } = req.body;

    const validStatuses = ['Pending', 'Processing', 'Dispatched', 'Delivered', 'Cancelled'];
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Must be one of: ${validStatuses.join(', ')}`
      });
    }

    const existing = await queryGet('SELECT * FROM orders WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    const now = new Date().toISOString();
    const newStatus = status || existing.orderStatus;
    const newPaymentStatus = paymentStatus || existing.paymentStatus;

    // Point Refund Check: If an order placed with Reward Points is cancelled, safely refund points back to the user
    if (newStatus === 'Cancelled' && existing.orderStatus !== 'Cancelled' && existing.paymentMethod === 'Reward Points') {
      const refundPoints = Math.round(Number(existing.totalAmount) || 0);
      if (refundPoints > 0 && existing.userId) {
        await queryRun(
          'UPDATE users SET pointsBalance = pointsBalance + ?, updatedDate = ? WHERE id = ?',
          [refundPoints, now, existing.userId]
        );
        const userRow = await queryGet('SELECT pointsBalance FROM users WHERE id = ?', [existing.userId]);
        const balAfter = userRow ? userRow.pointsBalance : refundPoints;
        await queryRun(
          `INSERT INTO point_transactions (
            userId, userType, type, points, balanceAfter, referenceId, description, createdDate
          ) VALUES (?, ?, 'reward_order_refund', ?, ?, ?, ?, ?)`,
          [
            existing.userId,
            existing.userType,
            refundPoints,
            balAfter,
            existing.orderNumber,
            `Refund: Order ${existing.orderNumber} Cancelled (+${refundPoints} pts)`,
            now
          ]
        );
        // Synchronize linked redemption_requests record
        await queryRun(
          'UPDATE redemption_requests SET status = "Rejected", rejectionReason = "Order Cancelled - Points Refunded", updatedDate = ? WHERE orderNumber = ?',
          [now, existing.orderNumber]
        );

        // Notify user of points refund
        try {
          await createNotification({
            recipientId: String(existing.userId),
            recipientRole: existing.userType,
            title: `🔄 ${refundPoints} Reward Points Refunded`,
            message: `Your cancelled order ${existing.orderNumber} has been refunded. ${refundPoints} points have been credited back to your balance.`,
            type: 'order_status',
            entityId: existing.orderNumber,
            linkUrl: existing.userType === 'Distributor' ? '/distributor?tab=rewards' : '/customer?tab=rewards',
            dedupKey: `refund_points_${existing.orderNumber}_${Date.now()}`
          });
        } catch (e) {}
      }
    }

    // If order was paid via Available Credit and is being Cancelled, restore credit balance
    if (newStatus === 'Cancelled' && existing.orderStatus !== 'Cancelled' && existing.paymentMethod === 'Purchase with Available Credit') {
      try {
        const refundAmount = Number(existing.totalAmount || 0);
        const refCreditBefore = await queryGet(
          'SELECT * FROM distributor_credits WHERE distributor_id = ? OR user_id = ?',
          [existing.userId, existing.userId]
        );
        const refTotal = Number(refCreditBefore?.total_credit || 0);
        const refUsedBefore = Number(refCreditBefore?.used_credit || 0);
        const refPaid = Number(refCreditBefore?.total_paid || 0);
        const refOutstandingBefore = refCreditBefore?.outstanding_balance !== undefined && refCreditBefore?.outstanding_balance !== null
          ? Number(refCreditBefore.outstanding_balance)
          : Math.max(0, refUsedBefore - refPaid);
        const refAvailBefore = Math.max(0, refTotal - refOutstandingBefore);

        const refUsedAfter = Math.max(0, refUsedBefore - refundAmount);
        const refOutstandingAfter = Math.max(0, refOutstandingBefore - refundAmount);
        const refAvailAfter = Math.max(0, refTotal - refOutstandingAfter);

        await queryRun(
          `UPDATE distributor_credits
           SET used_credit = ?,
               outstanding_balance = ?,
               available_credit = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE distributor_id = ? OR user_id = ?`,
          [refUsedAfter, refOutstandingAfter, refAvailAfter, existing.userId, existing.userId]
        );

        // Fetch user numeric ID
        const distUser = await queryGet(
          'SELECT id, userId FROM users WHERE userId = ? OR id = ? LIMIT 1',
          [existing.userId, existing.userId]
        );

        const refundTxnNumber = 'TXN-CR-' + Date.now().toString(36).toUpperCase() + '-' + Math.floor(1000 + Math.random() * 9000);

        await queryRun(
          `INSERT INTO distributor_credit_transactions
           (txn_number, distributor_id, user_id, transaction_type, amount, credit_added, credit_removed,
            payment_amount, previous_credit, new_credit, outstanding_before, outstanding_after,
            reference_id, reference_order_number, description)
           VALUES (?, ?, ?, 'REFUND', ?, ?, 0.00, 0.00, ?, ?, ?, ?, ?, ?, ?)`,
          [
            refundTxnNumber,
            existing.userId,
            distUser?.id || 0,
            refundAmount,
            refundAmount,
            refAvailBefore,
            refAvailAfter,
            refOutstandingBefore,
            refOutstandingAfter,
            existing.orderNumber,
            existing.orderNumber,
            `Refund: Order ${existing.orderNumber} Cancelled (+₹${refundAmount.toLocaleString('en-IN')})`
          ]
        );

        // Notify distributor of credit refund
        try {
          await createNotification({
            recipientId: String(existing.userId),
            recipientRole: existing.userType,
            title: `🔄 Credit Refund: ₹${refundAmount.toLocaleString('en-IN')}`,
            message: `Your cancelled order ${existing.orderNumber} has been refunded. ₹${refundAmount.toLocaleString('en-IN')} has been restored to your available credit.`,
            type: 'credit_update',
            entityId: existing.orderNumber,
            linkUrl: '/portal/distributor?tab=credit',
            dedupKey: `credit_refund_${existing.orderNumber}_${Date.now()}`
          });
        } catch (e) {}
      } catch (err) {
        console.error('Error refunding credit for cancelled order:', err);
      }
    }

    await queryRun(
      'UPDATE orders SET orderStatus = ?, paymentStatus = ?, updatedDate = ? WHERE id = ?',
      [newStatus, newPaymentStatus, now, id]
    );

    const updatedOrder = await queryGet('SELECT * FROM orders WHERE id = ?', [id]);
    try {
      updatedOrder.items = JSON.parse(updatedOrder.items);
    } catch (e) {}

    // Notify customer/distributor of order status update if status changed
    if (status && status !== existing.orderStatus) {
      await createNotification({
        recipientId: existing.userId || existing.customerEmail,
        recipientRole: existing.userType,
        title: `📦 Order ${newStatus}`,
        message: `Your order ${existing.orderNumber} status has been updated to "${newStatus}".`,
        type: 'order_status',
        entityId: existing.orderNumber,
        linkUrl: existing.userType === 'Distributor' ? '/distributor?tab=orders' : '/customer?tab=orders',
        dedupKey: `order_status_${newStatus}_${existing.orderNumber}`
      });
    }

    if (existing.userType === 'Retailer') {
      broadcastRankingUpdate('order_status_updated').catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: `Order status updated to "${newStatus}" successfully.`,
      order: updatedOrder
    });
  } catch (error) {
    console.error('Error updating order status:', error);
    return res.status(500).json({ success: false, message: 'Failed to update order status.' });
  }
});

/**
 * 6. Admin Endpoint: Approve Online Payment Proof
 */
router.put('/admin/:id/approve-payment', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await queryGet('SELECT * FROM orders WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    const now = new Date().toISOString();
    await queryRun(
      "UPDATE orders SET paymentStatus = 'Verified & Approved', orderStatus = 'Processing', updatedDate = ? WHERE id = ?",
      [now, id]
    );

    // Synchronize payment_attempts audit record
    if (existing.orderNumber) {
      try {
        await queryRun(
          'UPDATE payment_attempts SET status = "VERIFIED", reconciledBy = ?, reconciledAt = ?, updatedDate = ? WHERE orderNumber = ?',
          [req.user?.email || 'Admin', now, now, existing.orderNumber]
        );
      } catch (e) {}
    }

    const updatedOrder = await queryGet('SELECT * FROM orders WHERE id = ?', [id]);
    try {
      updatedOrder.items = JSON.parse(updatedOrder.items);
    } catch (e) {}

    // Notify Customer / Distributor of approved payment
    await createNotification({
      recipientId: existing.userId || existing.customerEmail,
      recipientRole: existing.userType,
      title: `✅ Payment Verified & Approved`,
      message: `Your payment for order ${existing.orderNumber} has been verified and approved by Admin. Your order is now Processing.`,
      type: 'payment_approved',
      entityId: existing.orderNumber,
      linkUrl: existing.userType === 'Distributor' ? '/distributor?tab=orders' : '/customer?tab=orders',
      dedupKey: `payment_approved_${existing.orderNumber}`
    });

    if (existing.userType === 'Retailer') {
      broadcastRankingUpdate('payment_approved').catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: 'Payment verified and approved! Order moved to Processing.',
      order: updatedOrder
    });
  } catch (error) {
    console.error('Error approving payment:', error);
    return res.status(500).json({ success: false, message: 'Failed to approve payment.' });
  }
});

/**
 * 7. Admin Endpoint: Reject Online Payment Proof
 */
router.put('/admin/:id/reject-payment', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { reason = 'Invalid payment proof / transaction mismatch' } = req.body;
    const existing = await queryGet('SELECT * FROM orders WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    const now = new Date().toISOString();
    await queryRun(
      "UPDATE orders SET paymentStatus = 'Payment Rejected', orderStatus = 'Cancelled', notes = ?, updatedDate = ? WHERE id = ?",
      [`Payment Rejected: ${reason}`, now, id]
    );

    // Synchronize payment_attempts audit record
    if (existing.orderNumber) {
      try {
        await queryRun(
          'UPDATE payment_attempts SET status = "REJECTED", reconciledBy = ?, reconciledAt = ?, updatedDate = ? WHERE orderNumber = ?',
          [req.user?.email || 'Admin', now, now, existing.orderNumber]
        );
      } catch (e) {}
    }

    const updatedOrder = await queryGet('SELECT * FROM orders WHERE id = ?', [id]);
    try {
      updatedOrder.items = JSON.parse(updatedOrder.items);
    } catch (e) {}

    // Notify Customer / Distributor of rejected payment
    await createNotification({
      recipientId: existing.userId || existing.customerEmail,
      recipientRole: existing.userType,
      title: `❌ Payment Proof Rejected`,
      message: `Payment proof for order ${existing.orderNumber} was rejected: "${reason}". The order has been cancelled.`,
      type: 'payment_rejected',
      entityId: existing.orderNumber,
      linkUrl: existing.userType === 'Distributor' ? '/distributor?tab=orders' : '/customer?tab=orders',
      dedupKey: `payment_rejected_${existing.orderNumber}_${Date.now()}`
    });

    if (existing.userType === 'Retailer') {
      broadcastRankingUpdate('payment_rejected').catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: 'Payment rejected. Order marked as Cancelled.',
      order: updatedOrder
    });
  } catch (error) {
    console.error('Error rejecting payment:', error);
    return res.status(500).json({ success: false, message: 'Failed to reject payment.' });
  }
});

export default router;
