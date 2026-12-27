/*
  Dependency-light in-memory per-IP rate limiter.

  Fixed-window counter keyed by client IP (ctx.ip, which honours
  X-Forwarded-For because the app sets app.proxy = true). Only the two POST
  endpoints are wrapped with this middleware.

  This is deliberately process-local and stateless-friendly: no DB, no
  sessions. In production, nginx per-IP limit_req zones are the complementary
  edge defense; these counters reset on restart and are not shared across
  multiple instances.

  Options:
    windowMs (default 60000) - window length in milliseconds
    max      (default 30)    - allowed requests per window per IP
    now      (default Date.now) - clock injection for tests
    keyGenerator (default ctx.ip) - client key function
*/

export function createRateLimiter (options = {}) {
  const windowMs = options.windowMs || 60 * 1000
  const max = options.max || 30
  const now = options.now || Date.now
  const keyGenerator = options.keyGenerator || ((ctx) => ctx.ip || 'unknown')

  const hits = new Map()
  let lastCleanup = now()

  function cleanup (currentTime) {
    if (currentTime - lastCleanup < windowMs) return
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= currentTime) hits.delete(key)
    }
    lastCleanup = currentTime
  }

  return async function rateLimiter (ctx, next) {
    const currentTime = now()
    cleanup(currentTime)

    const key = keyGenerator(ctx)
    let entry = hits.get(key)
    if (!entry || entry.resetAt <= currentTime) {
      entry = { count: 0, resetAt: currentTime + windowMs }
      hits.set(key, entry)
    }
    entry.count += 1

    ctx.set('X-RateLimit-Limit', String(max))
    ctx.set('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)))
    ctx.set('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)))

    if (entry.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - currentTime) / 1000))
      ctx.set('Retry-After', String(retryAfterSeconds))
      ctx.status = 429
      ctx.body = {
        success: false,
        error: 'Rate limit exceeded. Try again later.',
        retryAfterSeconds
      }
      return
    }

    await next()
  }
}
