import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import authRoutes from './routes/authRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import productRoutes from './routes/productRoutes.js';
import adRoutes from './routes/adRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import rewardRoutes from './routes/rewardRoutes.js';
import stickerRoutes from './routes/stickerRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import customerWarrantyRouter, { adminWarrantyRouter } from './routes/warrantyRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import imageRoutes, { serveImageHandler } from './routes/imageRoutes.js';
import creditRoutes from './routes/creditRoutes.js';
import distributionRoutes from './routes/distributionRoutes.js';
import rankingRoutes from './routes/rankingRoutes.js';
import { initSocketIO } from './services/socketService.js';
import { seedDatabase } from './database/seed.js';
import { startCreditInterestScheduler } from './services/creditInterestService.js';
import { streamS3Object, isS3Configured } from './services/s3Service.js';
import { runMigration } from './scripts/migrateImagesToS3.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5001;

// Native Cookie Parser Middleware for HTTP-only Refresh Tokens
app.use((req, res, next) => {
  const cookieHeader = req.headers.cookie;
  req.cookies = {};
  if (cookieHeader) {
    cookieHeader.split(';').forEach(cookie => {
      const parts = cookie.split('=');
      const name = parts[0]?.trim();
      const value = parts.slice(1).join('=').trim();
      if (name) req.cookies[name] = decodeURIComponent(value);
    });
  }
  next();
});

// Middleware
app.use(cors({
  origin: (origin, callback) => callback(null, true),
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'x-refresh-token']
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Serve uploaded media files statically (supports external persistent storage e.g. on Hostinger)
if (process.env.IMAGE_UPLOAD_DIR) {
  try {
    const persistentDir = path.resolve(process.env.IMAGE_UPLOAD_DIR);
    if (fs.existsSync(persistentDir)) {
      app.use('/uploads', express.static(persistentDir));
    }
  } catch (e) {}
}
const uploadsPath = path.resolve(__dirname, '../uploads');
app.use('/uploads', express.static(uploadsPath));

// AWS S3 direct proxy endpoint (ensures images render reliably even if S3 bucket is private)
app.get('/api/s3/:folder/:file', (req, res) => {
  const { folder, file } = req.params;
  streamS3Object(`${folder}/${file}`, res);
});
app.get('/api/s3/*', (req, res) => {
  const s3Key = req.params[0] || req.url.replace(/^\/api\/s3\//, '');
  streamS3Object(s3Key, res);
});

// Fallback for /uploads/:folder/:file if file was saved directly to S3
app.get('/uploads/:folder/:file', (req, res, next) => {
  if (isS3Configured()) {
    const { folder, file } = req.params;
    return streamS3Object(`${folder}/${file}`, res);
  }
  next();
});
app.get('/uploads/*', (req, res, next) => {
  if (isS3Configured()) {
    const s3Key = req.params[0] || req.url.replace(/^\/uploads\//, '');
    return streamS3Object(s3Key, res);
  }
  next();
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/products', productRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/advertisements', adRoutes);
app.use('/api/stickers', stickerRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/rewards', rewardRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/credits', creditRoutes);
app.use('/api/distribution', distributionRoutes);
app.use('/api/rankings', rankingRoutes);
app.get('/images/:filename', serveImageHandler);
app.use('/api/images', imageRoutes);
app.use('/api/admin/warranties', adminWarrantyRouter);
app.use('/api/warranties', customerWarrantyRouter);
app.use('/api/my/warranties', (req, res, next) => {
  req.url = '/my' + (req.url === '/' ? '' : req.url);
  customerWarrantyRouter(req, res, next);
});

let dbConnected = false;
let dbError = null;

// Health check endpoint with diagnostic information
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: dbConnected ? 'healthy' : 'database_unavailable',
    database: {
      connected: dbConnected,
      error: dbError || null
    },
    timestamp: new Date().toISOString()
  });
});

// Root endpoint - redirect to frontend if CLIENT_URL is set, or return API status
app.get('/', (req, res) => {
  if (process.env.CLIENT_URL) {
    return res.redirect(process.env.CLIENT_URL);
  }
  res.status(200).json({
    name: 'MWS Eagle Marketplace Backend API',
    status: 'online',
    healthCheck: '/api/health'
  });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);
  res.status(500).json({
    success: false,
    message: err.message || 'Internal server error occurred.'
  });
});

// Start HTTP server immediately so cloud platforms and LiteSpeed can connect
const listenPort = typeof process.env.PORT !== 'undefined' ? process.env.PORT : 5001;
const server = app.listen(listenPort, () => {
  console.log(`===============================================`);
  console.log(` MWS EAGLE — Mobile Parts Marketplace Server`);
  console.log(` Listening on: ${listenPort}`);
  console.log(` Health check: /api/health`);
  console.log(` Media uploads: /uploads`);
  console.log(` Live Messaging: Socket.IO initialized`);
  console.log(`===============================================`);

  // Initialize real-time Socket.IO
  initSocketIO(server);

  // Initialize and seed database in background without crashing the web service
  seedDatabase()
    .then(async () => {
      dbConnected = true;
      console.log('[DATABASE] MySQL tables initialized and seeded successfully.');
      startCreditInterestScheduler();
      if (isS3Configured()) {
        try {
          console.log('[AWS S3] Checking and migrating any legacy database image paths to S3 URLs...');
          await runMigration();
        } catch (migErr) {
          console.warn('[AWS S3] Auto-migration check notice:', migErr.message);
        }
      }
    })
    .catch((err) => {
      dbError = err.message;
      console.error('[DATABASE ERROR] Failed to connect/seed database:', err.message);
      console.error('[DATABASE GUIDE] Ensure DATABASE_URL or DB_HOST, DB_USER, DB_PASSWORD, DB_NAME are set in your hosting dashboard.');
    });
});

export default app;

