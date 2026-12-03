import express from 'express';
import { verifyToken, requireRole, requireAdmin } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimiter.js';
import {
  getRetailerRankingView,
  computeAllRetailerRankings,
  getRetailerOrdersAudit
} from '../services/rankingService.js';

const router = express.Router();

const rankingRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 60,
  keyPrefix: 'rankings',
  message: 'Too many ranking refresh requests. Please wait a few seconds.'
});

const adminRankingRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 90,
  keyPrefix: 'rankings_admin',
  message: 'Too many admin ranking requests. Please wait a moment.'
});

/**
 * 1. GET /api/rankings/retailer
 * Strictly authenticated Retailers only.
 * Returns ONLY:
 *  - topThree: anonymized [{ rank, retailerId, totalPurchaseAmount, isCurrentUser }]
 *  - myRanking: authenticated retailer's own rank, retailerId, totalPurchaseAmount
 * NEVER returns other retailers' names, emails, phones, addresses, or full lists.
 */
router.get(
  '/retailer',
  verifyToken,
  requireRole(['Retailer']),
  rankingRateLimiter,
  async (req, res) => {
    try {
      // Extra guard: ensure userType itself is strictly Retailer
      if (req.user.userType !== 'Retailer') {
        return res.status(403).json({
          success: false,
          message: 'Access restricted to verified Retailer accounts.'
        });
      }

      const data = await getRetailerRankingView(req.user);

      // Prevent caching of live ranking snapshots
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      return res.status(200).json({
        success: true,
        ...data
      });
    } catch (error) {
      console.error('Error fetching retailer ranking view:', error);
      return res.status(500).json({
        success: false,
        message: 'Failed to load live Top Buyer rankings.'
      });
    }
  }
);

/**
 * 2. GET /api/rankings/admin/retailers
 * Strictly authorized Super Admin only (Points & Rewards Management Section).
 * Supports validated search, filtering, sorting, and pagination.
 */
router.get(
  '/admin/retailers',
  verifyToken,
  requireAdmin,
  adminRankingRateLimiter,
  async (req, res) => {
    try {
      const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 60) : '';
      const rawFilter = typeof req.query.filter === 'string' ? req.query.filter.trim().toLowerCase() : 'all';
      const rawSortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy.trim() : 'rank';
      const rawSortDir = typeof req.query.sortDir === 'string' ? req.query.sortDir.trim().toLowerCase() : 'asc';

      const allowedFilters = new Set(['all', 'ranked', 'unranked']);
      const filter = allowedFilters.has(rawFilter) ? rawFilter : 'all';

      const allowedSortBy = new Set(['rank', 'totalPurchaseAmount', 'verifiedOrdersCount', 'lastPurchaseAt']);
      const sortBy = allowedSortBy.has(rawSortBy) ? rawSortBy : 'rank';
      const sortDir = rawSortDir === 'desc' ? 'desc' : 'asc';

      const page = Math.max(1, Math.min(1000, parseInt(req.query.page, 10) || 1));
      const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));

      const { retailers, rankedRetailersCount, totalActiveRetailers, computedAt } = await computeAllRetailerRankings({
        includeSuspended: true
      });

      const activeRanked = retailers.filter((r) => r.accountStatus === 'Active' && r.rank !== null && r.totalPurchaseAmount > 0);
      const topThree = activeRanked.slice(0, 3);
      const totalVerifiedRevenue = retailers.reduce((acc, r) => acc + r.totalPurchaseAmount, 0);
      const totalVerifiedOrders = retailers.reduce((acc, r) => acc + r.verifiedOrdersCount, 0);
      const totalCreditRevenue = retailers.reduce((acc, r) => acc + r.creditPurchaseAmount, 0);
      const totalOnlineRevenue = retailers.reduce((acc, r) => acc + r.onlinePurchaseAmount, 0);
      const totalCodRevenue = retailers.reduce((acc, r) => acc + r.codPurchaseAmount, 0);

      let filtered = retailers;
      if (filter === 'ranked') {
        filtered = filtered.filter((r) => r.rank !== null && r.totalPurchaseAmount > 0);
      } else if (filter === 'unranked') {
        filtered = filtered.filter((r) => r.rank === null || r.totalPurchaseAmount === 0);
      }

      if (rawSearch) {
        const q = rawSearch.toLowerCase();
        filtered = filtered.filter(
          (r) =>
            r.retailerId.toLowerCase().includes(q) ||
            r.fullName.toLowerCase().includes(q) ||
            r.shopName.toLowerCase().includes(q) ||
            r.phoneNumber.toLowerCase().includes(q) ||
            r.email.toLowerCase().includes(q) ||
            r.district.toLowerCase().includes(q) ||
            r.state.toLowerCase().includes(q)
        );
      }

      // Apply validated sort
      filtered = [...filtered].sort((a, b) => {
        let cmp = 0;
        if (sortBy === 'rank') {
          const rankA = a.rank ?? Number.MAX_SAFE_INTEGER;
          const rankB = b.rank ?? Number.MAX_SAFE_INTEGER;
          cmp = rankA - rankB;
          if (cmp === 0) cmp = b.totalPurchaseAmount - a.totalPurchaseAmount;
        } else if (sortBy === 'totalPurchaseAmount') {
          cmp = a.totalPurchaseAmount - b.totalPurchaseAmount;
        } else if (sortBy === 'verifiedOrdersCount') {
          cmp = a.verifiedOrdersCount - b.verifiedOrdersCount;
        } else if (sortBy === 'lastPurchaseAt') {
          const tA = a.lastPurchaseAt || '';
          const tB = b.lastPurchaseAt || '';
          cmp = tA.localeCompare(tB);
        }
        return sortDir === 'desc' ? -cmp : cmp;
      });

      const totalMatching = filtered.length;
      const offset = (page - 1) * limit;
      const paginated = filtered.slice(offset, offset + limit);

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      return res.status(200).json({
        success: true,
        summary: {
          totalRetailers: retailers.length,
          totalActiveRetailers,
          rankedRetailersCount,
          totalVerifiedRevenue: Math.round(totalVerifiedRevenue * 100) / 100,
          totalVerifiedOrders,
          totalCreditRevenue: Math.round(totalCreditRevenue * 100) / 100,
          totalOnlineRevenue: Math.round(totalOnlineRevenue * 100) / 100,
          totalCodRevenue: Math.round(totalCodRevenue * 100) / 100,
          topBuyer: topThree[0] || null
        },
        topThree,
        rankings: paginated,
        pagination: {
          page,
          limit,
          total: totalMatching,
          totalPages: Math.max(1, Math.ceil(totalMatching / limit))
        },
        lastUpdated: computedAt
      });
    } catch (error) {
      console.error('Error fetching admin retailer rankings:', error);
      return res.status(500).json({
        success: false,
        message: 'Failed to load retailer rankings.'
      });
    }
  }
);

/**
 * 3. GET /api/rankings/admin/retailers/:retailerId/orders
 * Strictly Admin-only audit breakdown of counted vs excluded orders for a retailer.
 */
router.get(
  '/admin/retailers/:retailerId/orders',
  verifyToken,
  requireAdmin,
  adminRankingRateLimiter,
  async (req, res) => {
    try {
      const retailerId = String(req.params.retailerId || '').trim();
      if (!/^[A-Za-z0-9_-]{1,50}$/.test(retailerId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid retailer identifier format.'
        });
      }

      const audit = await getRetailerOrdersAudit(retailerId);
      if (!audit) {
        return res.status(404).json({
          success: false,
          message: 'Retailer account not found.'
        });
      }

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      return res.status(200).json({
        success: true,
        ...audit
      });
    } catch (error) {
      console.error('Error auditing retailer ranking orders:', error);
      return res.status(500).json({
        success: false,
        message: 'Failed to fetch retailer order audit breakdown.'
      });
    }
  }
);

/**
 * Explicit read-only guard: block any attempt to tamper with or manipulate rankings via write verbs.
 */
router.all('*', (req, res) => {
  return res.status(405).json({
    success: false,
    message: 'Method not allowed. Top Buyer rankings are calculated exclusively on the server.'
  });
});

export default router;
