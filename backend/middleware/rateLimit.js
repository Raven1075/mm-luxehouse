'use strict';

const { consumeRateLimit } = require('../services/cache');

function createRateLimiter({ key, limit, windowSeconds, message }) {
  if (!key || !Number.isInteger(limit) || limit < 1 || !Number.isInteger(windowSeconds) || windowSeconds < 1) {
    throw new TypeError('A rate limiter requires a key, positive integer limit, and positive integer windowSeconds.');
  }
  return async function rateLimitMiddleware(req, res, next) {
    try {
      const ip = String(req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 100);
      const result = await consumeRateLimit(`mm-luxe:rate:${key}:${ip}`, windowSeconds);
      res.setHeader('RateLimit-Limit', String(limit));
      res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - result.count)));
      if (result.count > limit) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))));
        return res.status(429).json({ error: 'too_many_requests', message });
      }
      next();
    } catch (error) {
      // Fail closed if the limiter itself cannot make a decision.
      console.error(`[rate-limit:${key}] ${error.message}`);
      return res.status(503).json({ error: 'security_control_unavailable', message: 'This request cannot be processed right now. Please try again shortly.' });
    }
  };
}

module.exports = { createRateLimiter };
