const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isCrossOriginMutation(req) {
  if (SAFE_METHODS.has(String(req.method || 'GET').toUpperCase())) return false;

  // Gateway ingestion is authenticated by a high-entropy per-agent bearer
  // credential, not by the browser session cookie.
  const url = new URL(req.url || '/', 'http://localhost');
  const authorization = String(req.headers?.authorization || '');
  if (['/api/gateway/events', '/api/agents/enroll', '/api/agents/heartbeat'].includes(url.pathname) && authorization.startsWith('Bearer ')) {
    return false;
  }

  if (String(req.headers?.['sec-fetch-site'] || '').toLowerCase() === 'cross-site') {
    return true;
  }

  const origin = req.headers?.origin;
  if (origin === undefined) return false;
  if (typeof origin !== 'string' || origin === 'null') return true;

  try {
    const originUrl = new URL(origin);
    const requestHost = String(req.headers?.host || '').toLowerCase();
    const forwardedProto = String(req.headers?.['x-forwarded-proto'] || '')
      .split(',')
      .map(value => value.trim().toLowerCase())
      .filter(Boolean)
      .at(-1);
    const requestProtocol = forwardedProto
      ? `${forwardedProto}:`
      : (req.socket?.encrypted ? 'https:' : 'http:');
    return !requestHost || originUrl.host.toLowerCase() !== requestHost ||
      originUrl.protocol !== requestProtocol;
  } catch {
    return true;
  }
}

export function createLoginRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxAttempts = 10,
  now = Date.now,
} = {}) {
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new TypeError('windowMs must be positive');
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new TypeError('maxAttempts must be a positive integer');

  const attempts = new Map();

  return {
    consume(key) {
      const currentTime = now();
      const normalizedKey = String(key || 'unknown');
      let entry = attempts.get(normalizedKey);

      if (!entry || currentTime - entry.startedAt >= windowMs || currentTime < entry.startedAt) {
        entry = { startedAt: currentTime, count: 0 };
      }

      entry.count += 1;
      attempts.set(normalizedKey, entry);

      // Opportunistically expire stale keys and cap memory growth.
      if (attempts.size > 10_000) {
        for (const [storedKey, value] of attempts) {
          if (currentTime - value.startedAt >= windowMs) attempts.delete(storedKey);
        }
        if (attempts.size > 10_000) attempts.delete(attempts.keys().next().value);
      }

      return {
        allowed: entry.count <= maxAttempts,
        remaining: Math.max(0, maxAttempts - entry.count),
        retryAfterSeconds: Math.max(1, Math.ceil((entry.startedAt + windowMs - currentTime) / 1000))
      };
    }
  };
}

export function loginRateLimitKey(req) {
  // The app is loopback-bound behind Caddy. Caddy appends the connecting
  // client address to X-Forwarded-For; use that final (proxy-added) value.
  const forwarded = String(req.headers?.['x-forwarded-for'] || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);
  return forwarded.at(-1) || req.socket?.remoteAddress || 'unknown';
}
