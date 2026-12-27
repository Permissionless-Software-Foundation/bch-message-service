/*
  Unit tests for rate-limit, error, and not-found middleware.
*/

import { assert } from 'chai'
import sinon from 'sinon'

import { createRateLimiter } from '../../../../src/controllers/rest-api/middleware/rate-limit.js'
import errorMiddleware from '../../../../src/controllers/rest-api/middleware/error.js'
import notFoundMiddleware from '../../../../src/controllers/rest-api/middleware/not-found.js'

function makeCtx (ip = '127.0.0.1') {
  const headers = {}
  return {
    ip,
    status: 200,
    body: null,
    headers,
    set (key, value) {
      headers[key.toLowerCase()] = value
    },
    request: {}
  }
}

describe('#middleware', () => {
  afterEach(() => sinon.restore())

  describe('#createRateLimiter', () => {
    it('should allow requests up to max, then return 429, and reset after the window', async () => {
      let currentTime = 1000000
      const limiter = createRateLimiter({
        windowMs: 1000,
        max: 2,
        now: () => currentTime
      })
      const next = sinon.stub().resolves()

      const ctx1 = makeCtx()
      await limiter(ctx1, next)
      assert.equal(next.callCount, 1)
      assert.equal(ctx1.headers['x-ratelimit-limit'], '2')
      assert.equal(ctx1.headers['x-ratelimit-remaining'], '1')

      const ctx2 = makeCtx()
      await limiter(ctx2, next)
      assert.equal(next.callCount, 2)
      assert.equal(ctx2.headers['x-ratelimit-remaining'], '0')

      const ctx3 = makeCtx()
      await limiter(ctx3, next)
      assert.equal(next.callCount, 2)
      assert.equal(ctx3.status, 429)
      assert.equal(ctx3.body.success, false)
      assert.include(ctx3.body.error, 'Rate limit exceeded')
      assert.equal(ctx3.body.retryAfterSeconds, 1)
      assert.equal(ctx3.headers['retry-after'], '1')

      // Advance past the window: the entry resets and the request is allowed.
      currentTime += 1001
      const ctx4 = makeCtx()
      await limiter(ctx4, next)
      assert.equal(next.callCount, 3)
      assert.equal(ctx4.status, 200)
    })

    it('should track separate keys per IP and clean up expired entries', async () => {
      let currentTime = 1000000
      const limiter = createRateLimiter({
        windowMs: 1000,
        max: 1,
        now: () => currentTime
      })
      const next = sinon.stub().resolves()

      const ctxA = makeCtx('1.1.1.1')
      await limiter(ctxA, next)
      const ctxB = makeCtx('2.2.2.2')
      await limiter(ctxB, next)
      assert.equal(next.callCount, 2)

      const ctxA2 = makeCtx('1.1.1.1')
      await limiter(ctxA2, next)
      assert.equal(ctxA2.status, 429)

      // Trigger cleanup after the window expires; both IPs allowed again.
      currentTime += 2000
      const ctxA3 = makeCtx('1.1.1.1')
      await limiter(ctxA3, next)
      assert.equal(next.callCount, 3)
    })

    it('should support a custom keyGenerator', async () => {
      const limiter = createRateLimiter({
        windowMs: 1000,
        max: 1,
        keyGenerator: (ctx) => ctx.request.apiKey
      })
      const next = sinon.stub().resolves()

      const ctx1 = makeCtx()
      ctx1.request.apiKey = 'key-a'
      await limiter(ctx1, next)

      const ctx2 = makeCtx()
      ctx2.request.apiKey = 'key-a'
      await limiter(ctx2, next)
      assert.equal(ctx2.status, 429)

      const ctx3 = makeCtx()
      ctx3.request.apiKey = 'key-b'
      await limiter(ctx3, next)
      assert.equal(next.callCount, 2)
    })

    it('should default to ctx.ip and fall back to "unknown"', async () => {
      const limiter = createRateLimiter({ windowMs: 1000, max: 1 })
      const next = sinon.stub().resolves()

      const ctx1 = { status: 200, request: {}, set: () => {} }
      await limiter(ctx1, next)

      const ctx2 = { status: 200, request: {}, set: () => {} }
      await limiter(ctx2, next)
      assert.equal(ctx2.status, 429)
    })
  })

  describe('#errorMiddleware', () => {
    it('should serialize HTTP errors with code and hint', async () => {
      const middleware = errorMiddleware()
      const ctx = makeCtx()
      const err = new Error('relay not configured')
      err.status = 503
      err.expose = true
      err.code = 'NOSTR_RELAY_WS_UNSET'
      err.hint = 'set the env var'

      await middleware(ctx, async () => { throw err })

      assert.equal(ctx.status, 503)
      assert.deepEqual(ctx.body, {
        success: false,
        error: 'relay not configured',
        code: 'NOSTR_RELAY_WS_UNSET',
        hint: 'set the env var'
      })
    })

    it('should default to 500 and log unexpected errors', async () => {
      const middleware = errorMiddleware()
      const ctx = makeCtx()
      const logStub = sinon.stub(console, 'error')

      await middleware(ctx, async () => { throw new Error('boom') })

      assert.equal(ctx.status, 500)
      assert.deepEqual(ctx.body, {
        success: false,
        error: 'boom'
      })
      assert.equal(logStub.calledOnce, true)
    })

    it('should pass through successful responses', async () => {
      const middleware = errorMiddleware()
      const ctx = makeCtx()

      await middleware(ctx, async () => {
        ctx.status = 200
        ctx.body = { ok: true }
      })

      assert.equal(ctx.status, 200)
      assert.deepEqual(ctx.body, { ok: true })
    })
  })

  describe('#notFoundMiddleware', () => {
    it('should turn an empty 404 into JSON', async () => {
      const middleware = notFoundMiddleware()
      const ctx = makeCtx()
      ctx.status = 404

      await middleware(ctx, async () => {})

      assert.equal(ctx.status, 404)
      assert.deepEqual(ctx.body, {
        success: false,
        error: 'Not found'
      })
    })

    it('should leave existing responses untouched', async () => {
      const middleware = notFoundMiddleware()
      const ctx = makeCtx()

      await middleware(ctx, async () => {
        ctx.status = 200
        ctx.body = { status: 'live' }
      })

      assert.equal(ctx.status, 200)
      assert.deepEqual(ctx.body, { status: 'live' })
    })
  })
})
