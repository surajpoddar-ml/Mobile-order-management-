import { queryAll, queryGet } from '../database/db.js';

const round2 = (num) => Math.round((Number(num) || 0) * 100) / 100;

/**
 * Canonical SQL predicate defining a VERIFIED, COMPLETED monetary purchase.
 * Single source of truth used across Top 3 leaderboard, individual retailer rank,
 * and Admin ranking audit breakdowns.
 *
 * Rules:
 * - Excludes Cancelled, Rejected, Failed, Refunded orders and Rejected/Failed/Pending Verification payments.
 * - Excludes Reward Points redemptions (non-monetary free redemptions).
 * - Excludes any order with an associated REFUND transaction in distributor_credit_transactions.
 * - Excludes any order with a FAILED/REJECTED/CANCELLED/EXPIRED payment_attempt (unless explicitly Verified & Approved).
 * - Includes:
 *   1) Orders with verified payment statuses: 'Verified & Approved', 'Paid via Credit', 'Paid', 'Completed', 'Verified', 'Settled'
 *   2) Cash on Delivery (COD) orders once orderStatus = 'Delivered'
 * - Counts each order (by orders.id / unique orderNumber) AT MOST ONCE: credit repayments
 *   (PAYMENT_SETTLEMENT) and PURCHASE_DEDUCTION rows are never summed on top of orders.
 */
const VERIFIED_ORDER_PREDICATE_SQL = `
  COALESCE(o.orderStatus, '') NOT IN ('Cancelled', 'Rejected', 'Failed', 'Refunded')
  AND COALESCE(o.paymentMethod, '') != 'Reward Points'
  AND COALESCE(o.paymentStatus, '') NOT IN ('Pending Verification', 'Payment Rejected', 'Rejected', 'Failed', 'Refunded', 'Cancelled')
  AND (
    o.paymentStatus IN ('Verified & Approved', 'Paid via Credit', 'Paid', 'Completed', 'Verified', 'Settled')
    OR (
      (
        o.paymentMethod LIKE '%Cash on Delivery%'
        OR o.paymentMethod LIKE '%COD%'
        OR o.paymentStatus = 'Pending (Cash on Delivery)'
      )
      AND o.orderStatus = 'Delivered'
    )
  )
  AND NOT EXISTS (
    SELECT 1 FROM distributor_credit_transactions dct
    WHERE dct.reference_order_number = o.orderNumber
      AND dct.transaction_type = 'REFUND'
  )
  AND NOT EXISTS (
    SELECT 1 FROM payment_attempts pa
    WHERE o.paymentReference IS NOT NULL
      AND pa.paymentReference = o.paymentReference
      AND pa.status IN ('REJECTED', 'FAILED', 'CANCELLED', 'EXPIRED')
      AND COALESCE(o.paymentStatus, '') != 'Verified & Approved'
  )
`;

/**
 * Evaluate a single order row with the exact same verification rule for Admin audit transparency.
 */
export function evaluateOrderForRanking(order) {
  const orderStatus = String(order.orderStatus || '').trim();
  const paymentStatus = String(order.paymentStatus || '').trim();
  const paymentMethod = String(order.paymentMethod || '').trim();

  if (['Cancelled', 'Rejected', 'Failed', 'Refunded'].includes(orderStatus)) {
    return { counted: false, reason: `Excluded: Order status is ${orderStatus}` };
  }
  if (paymentMethod === 'Reward Points') {
    return { counted: false, reason: 'Excluded: Reward Points redemption (non-monetary)' };
  }
  if (Number(order.hasCreditRefund || 0) > 0) {
    return { counted: false, reason: 'Excluded: Credit purchase refunded' };
  }
  if (['Pending Verification', 'Payment Rejected', 'Rejected', 'Failed', 'Refunded', 'Cancelled'].includes(paymentStatus)) {
    return { counted: false, reason: `Excluded: Payment status is ${paymentStatus}` };
  }
  if (Number(order.hasFailedPaymentAttempt || 0) > 0 && paymentStatus !== 'Verified & Approved') {
    return { counted: false, reason: 'Excluded: Linked payment attempt failed/rejected/expired' };
  }

  const verifiedStatuses = ['Verified & Approved', 'Paid via Credit', 'Paid', 'Completed', 'Verified', 'Settled'];
  if (verifiedStatuses.includes(paymentStatus)) {
    return { counted: true, reason: `Included: ${paymentStatus}` };
  }

  const isCod = paymentMethod.includes('Cash on Delivery') || paymentMethod.includes('COD') || paymentStatus === 'Pending (Cash on Delivery)';
  if (isCod && orderStatus === 'Delivered') {
    return { counted: true, reason: 'Included: COD Delivered & Completed' };
  }
  if (isCod) {
    return { counted: false, reason: `Excluded: COD order still ${orderStatus || 'Pending'}` };
  }

  return { counted: false, reason: `Excluded: Payment not yet verified (${paymentStatus || 'Pending'})` };
}

/**
 * Compute authoritative rankings for all Active retailers from the database.
 */
export async function computeAllRetailerRankings({ includeSuspended = false } = {}) {
  const statusFilterSql = includeSuspended
    ? "u.userType = 'Retailer'"
    : "u.userType = 'Retailer' AND u.accountStatus = 'Active'";

  const rows = await queryAll(`
    SELECT
      u.id AS userPk,
      u.userId AS retailerId,
      u.fullName,
      u.shopName,
      u.businessName,
      u.email,
      u.phoneNumber,
      u.city,
      u.district,
      u.state,
      u.accountStatus,
      u.createdDate AS joinedDate,
      COUNT(DISTINCT CASE WHEN (${VERIFIED_ORDER_PREDICATE_SQL}) THEN o.id END) AS verifiedOrdersCount,
      COUNT(DISTINCT CASE WHEN o.id IS NOT NULL AND NOT (${VERIFIED_ORDER_PREDICATE_SQL}) THEN o.id END) AS excludedOrdersCount,
      COALESCE(SUM(CASE WHEN (${VERIFIED_ORDER_PREDICATE_SQL}) THEN GREATEST(0, COALESCE(o.totalAmount, 0)) ELSE 0 END), 0) AS totalPurchaseAmount,
      COALESCE(SUM(CASE WHEN (${VERIFIED_ORDER_PREDICATE_SQL}) AND o.paymentMethod = 'Purchase with Available Credit' THEN GREATEST(0, COALESCE(o.totalAmount, 0)) ELSE 0 END), 0) AS creditPurchaseAmount,
      COALESCE(SUM(CASE WHEN (${VERIFIED_ORDER_PREDICATE_SQL}) AND (o.paymentMethod LIKE '%UPI%' OR o.paymentMethod LIKE '%QR%' OR o.paymentMethod LIKE '%Online%') THEN GREATEST(0, COALESCE(o.totalAmount, 0)) ELSE 0 END), 0) AS onlinePurchaseAmount,
      COALESCE(SUM(CASE WHEN (${VERIFIED_ORDER_PREDICATE_SQL}) AND (o.paymentMethod LIKE '%Cash on Delivery%' OR o.paymentMethod LIKE '%COD%') THEN GREATEST(0, COALESCE(o.totalAmount, 0)) ELSE 0 END), 0) AS codPurchaseAmount,
      MAX(CASE WHEN (${VERIFIED_ORDER_PREDICATE_SQL}) THEN o.createdDate ELSE NULL END) AS lastPurchaseAt
    FROM users u
    LEFT JOIN orders o ON (
      o.userId = u.userId
      OR o.userId = CAST(u.id AS CHAR)
      OR ((o.userId IS NULL OR TRIM(o.userId) = '') AND LOWER(o.customerEmail) = LOWER(u.email))
    )
    WHERE ${statusFilterSql}
    GROUP BY
      u.id, u.userId, u.fullName, u.shopName, u.businessName,
      u.email, u.phoneNumber, u.city, u.district, u.state,
      u.accountStatus, u.createdDate
  `);

  const normalized = (rows || []).map((r) => ({
    userPk: Number(r.userPk),
    retailerId: String(r.retailerId || ''),
    fullName: r.fullName || '',
    shopName: r.shopName || r.businessName || '',
    email: r.email || '',
    phoneNumber: r.phoneNumber || '',
    city: r.city || '',
    district: r.district || '',
    state: r.state || '',
    accountStatus: r.accountStatus || 'Active',
    joinedDate: r.joinedDate || null,
    verifiedOrdersCount: Number(r.verifiedOrdersCount || 0),
    excludedOrdersCount: Number(r.excludedOrdersCount || 0),
    totalPurchaseAmount: round2(r.totalPurchaseAmount || 0),
    creditPurchaseAmount: round2(r.creditPurchaseAmount || 0),
    onlinePurchaseAmount: round2(r.onlinePurchaseAmount || 0),
    codPurchaseAmount: round2(r.codPurchaseAmount || 0),
    lastPurchaseAt: r.lastPurchaseAt || null
  }));

  // Deterministic ranking sort:
  // 1. Active accounts ranked before non-active (if includeSuspended is true)
  // 2. Higher totalPurchaseAmount first
  // 3. Higher verifiedOrdersCount first
  // 4. Earlier achiever (lastPurchaseAt ASC) first
  // 5. Lower userPk first
  normalized.sort((a, b) => {
    const aActive = a.accountStatus === 'Active' ? 1 : 0;
    const bActive = b.accountStatus === 'Active' ? 1 : 0;
    if (bActive !== aActive) return bActive - aActive;

    if (b.totalPurchaseAmount !== a.totalPurchaseAmount) {
      return b.totalPurchaseAmount - a.totalPurchaseAmount;
    }
    if (b.verifiedOrdersCount !== a.verifiedOrdersCount) {
      return b.verifiedOrdersCount - a.verifiedOrdersCount;
    }
    if (a.lastPurchaseAt && b.lastPurchaseAt && a.lastPurchaseAt !== b.lastPurchaseAt) {
      return a.lastPurchaseAt.localeCompare(b.lastPurchaseAt);
    }
    return a.userPk - b.userPk;
  });

  let nextRank = 1;
  let rankedRetailersCount = 0;
  for (const item of normalized) {
    if (item.accountStatus === 'Active' && item.totalPurchaseAmount > 0) {
      item.rank = nextRank++;
      rankedRetailersCount++;
    } else {
      item.rank = null;
    }
  }

  return {
    retailers: normalized,
    rankedRetailersCount,
    totalActiveRetailers: normalized.filter((r) => r.accountStatus === 'Active').length,
    computedAt: new Date().toISOString()
  };
}

/**
 * Strictly anonymized Top 3 + personal My Ranking payload for an authenticated Retailer.
 * NEVER includes other retailers' names, phones, emails, shop names, or locations.
 */
export async function getRetailerRankingView(currentUser) {
  const { retailers, rankedRetailersCount, totalActiveRetailers, computedAt } = await computeAllRetailerRankings({
    includeSuspended: false
  });

  const qualifiedBuyers = retailers.filter((r) => r.rank !== null && r.totalPurchaseAmount > 0);
  const topThree = qualifiedBuyers.slice(0, 3).map((entry) => ({
    rank: entry.rank,
    retailerId: entry.retailerId,
    totalPurchaseAmount: entry.totalPurchaseAmount,
    isCurrentUser: entry.userPk === Number(currentUser.id) || entry.retailerId === String(currentUser.userId)
  }));

  const me = retailers.find(
    (r) => r.userPk === Number(currentUser.id) || r.retailerId === String(currentUser.userId)
  );

  const myTotal = me ? me.totalPurchaseAmount : 0;
  const myRank = me ? me.rank : null;

  // Helpful non-PII gap to Top 3
  let amountToTop3 = 0;
  if (myRank === null || myRank > 3) {
    if (qualifiedBuyers.length >= 3) {
      const thirdPlaceAmount = qualifiedBuyers[2].totalPurchaseAmount;
      amountToTop3 = Math.max(0, round2(thirdPlaceAmount - myTotal + 0.01));
    } else if (myTotal <= 0) {
      amountToTop3 = 1;
    }
  }

  return {
    topThree,
    myRanking: {
      rank: myRank,
      retailerId: String(currentUser.userId || me?.retailerId || ''),
      totalPurchaseAmount: myTotal,
      amountToTop3,
      isInTop3: myRank !== null && myRank <= 3
    },
    stats: {
      rankedRetailersCount,
      totalActiveRetailers
    },
    lastUpdated: computedAt
  };
}

/**
 * Lightweight anonymized Top 3 summary for real-time WebSocket broadcasts.
 * Contains NO PII whatsoever.
 */
export async function getAnonymizedTop3BroadcastPayload() {
  const { retailers, rankedRetailersCount, computedAt } = await computeAllRetailerRankings({
    includeSuspended: false
  });

  const topThree = retailers
    .filter((r) => r.rank !== null && r.totalPurchaseAmount > 0)
    .slice(0, 3)
    .map((entry) => ({
      rank: entry.rank,
      retailerId: entry.retailerId,
      totalPurchaseAmount: entry.totalPurchaseAmount
    }));

  return {
    topThree,
    rankedRetailersCount,
    updatedAt: computedAt
  };
}

/**
 * Detailed order audit breakdown for a specific retailer (Admin-only).
 */
export async function getRetailerOrdersAudit(retailerIdentifier) {
  const retailer = await queryGet(
    "SELECT id, userId, fullName, shopName, businessName, email, phoneNumber, district, state, accountStatus FROM users WHERE (userId = ? OR id = ?) AND userType = 'Retailer' LIMIT 1",
    [retailerIdentifier, retailerIdentifier]
  );

  if (!retailer) {
    return null;
  }

  const orders = await queryAll(
    `SELECT
       o.id,
       o.orderNumber,
       o.totalAmount,
       o.paymentMethod,
       o.paymentStatus,
       o.orderStatus,
       o.paymentReference,
       o.transactionId,
       o.createdDate,
       o.updatedDate,
       EXISTS (
         SELECT 1 FROM distributor_credit_transactions dct
         WHERE dct.reference_order_number = o.orderNumber
           AND dct.transaction_type = 'REFUND'
       ) AS hasCreditRefund,
       EXISTS (
         SELECT 1 FROM payment_attempts pa
         WHERE o.paymentReference IS NOT NULL
           AND pa.paymentReference = o.paymentReference
           AND pa.status IN ('REJECTED', 'FAILED', 'CANCELLED', 'EXPIRED')
       ) AS hasFailedPaymentAttempt
     FROM orders o
     WHERE o.userId = ?
        OR o.userId = CAST(? AS CHAR)
        OR ((o.userId IS NULL OR TRIM(o.userId) = '') AND LOWER(o.customerEmail) = LOWER(?))
     ORDER BY o.id DESC
     LIMIT 200`,
    [retailer.userId, retailer.id, retailer.email]
  );

  let verifiedTotal = 0;
  let verifiedCount = 0;
  let excludedCount = 0;

  const evaluatedOrders = (orders || []).map((ord) => {
    const verdict = evaluateOrderForRanking(ord);
    const amt = round2(ord.totalAmount || 0);
    if (verdict.counted) {
      verifiedTotal = round2(verifiedTotal + amt);
      verifiedCount += 1;
    } else {
      excludedCount += 1;
    }
    return {
      id: ord.id,
      orderNumber: ord.orderNumber,
      totalAmount: amt,
      paymentMethod: ord.paymentMethod,
      paymentStatus: ord.paymentStatus,
      orderStatus: ord.orderStatus,
      transactionId: ord.transactionId,
      createdDate: ord.createdDate,
      countedInRanking: verdict.counted,
      rankingNote: verdict.reason
    };
  });

  return {
    retailer: {
      retailerId: retailer.userId,
      fullName: retailer.fullName,
      shopName: retailer.shopName || retailer.businessName || '',
      email: retailer.email,
      phoneNumber: retailer.phoneNumber,
      district: retailer.district,
      state: retailer.state,
      accountStatus: retailer.accountStatus
    },
    summary: {
      verifiedTotal,
      verifiedCount,
      excludedCount,
      totalOrdersChecked: evaluatedOrders.length
    },
    orders: evaluatedOrders
  };
}
