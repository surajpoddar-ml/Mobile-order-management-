/**
 * Lightweight, zero-dependency sliding-window rate limiter middleware
 * Protects sensitive ranking and leaderboard APIs against abuse / scraping.
 */
const buckets = new Map();

// Periodic cleanup of expired rate-limit entries every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of buckets.entries()) {
    if (now > entry.resetAt) {
      buckets.delete(key);
    }
  }
}, 5 * 60 * 1000).unref();

export const createRateLimiter = ({
  windowMs = 60 * 1000,
  maxRequests = 60,
  keyPrefix = 'rl',
  message = 'Too many requests. Please wait a moment and try again.'
} = {}) => {
  return (req, res, next) => {
    const userKey = req.user?.id ? `user:${req.user.id}` : `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
    const bucketKey = `${keyPrefix}:${userKey}`;
    const now = Date.now();

    let record = buckets.get(bucketKey);
    if (!record || now > record.resetAt) {
      record = {
        count: 1,
        resetAt: now + windowMs
      };
      buckets.set(bucketKey, record);
    } else {
      record.count += 1;
    }

    const remaining = Math.max(0, maxRequests - record.count);
    const retryAfterSec = Math.max(1, Math.ceil((record.resetAt - now) / 1000));

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(record.resetAt / 1000)));

    if (record.count > maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        message
      });
    }

    next();
  };
};

export default createRateLimiter;
