/*
  Endpoint tests for per-IP rate limiting on the two POST endpoints.
*/

import { assert } from 'chai'
import sinon from 'sinon'
import request from 'supertest'

import { createApp } from '../../../../src/app.js'
import { makeConfig, makeEvent, TEST_TXID } from '../../helpers.js'

describe('#REST-rate-limit', () => {
  let app, nostrMock, chainMock, config

  const host = () => request(app.callback())

  beforeEach(() => {
    config = makeConfig({ rateLimitMax: 3, rateLimitWindowMs: 60000 })
    nostrMock = {
      publishEvent: sinon.stub().resolves(true),
      listEvents: sinon.stub().resolves([]),
      getEvent: sinon.stub().resolves(null)
    }
    chainMock = {
      getAddressTxs: sinon.stub().resolves({ success: true, transactions: [] }),
      broadcastTx: sinon.stub().resolves(TEST_TXID)
    }
    app = createApp({
      config,
      adapters: { nostr: nostrMock, chain: chainMock }
    })
  })

  afterEach(() => sinon.restore())

  it('should allow 30 requests/min by default and return 429 JSON after the limit', async () => {
    // Use the default config max (30) for this check.
    const defaultConfig = makeConfig()
    const defaultApp = createApp({
      config: defaultConfig,
      adapters: { nostr: nostrMock, chain: chainMock }
    })
    const req = () => request(defaultApp.callback())

    for (let i = 0; i < 30; i++) {
      const res = await req().post('/nostr/event').send({ event: makeEvent() })
      assert.equal(res.status, 200, `request ${i + 1}`)
    }

    const limited = await req().post('/nostr/event').send({ event: makeEvent() })
    assert.equal(limited.status, 429)
    assert.equal(limited.body.success, false)
    assert.include(limited.body.error, 'Rate limit exceeded')
    assert.isNumber(limited.body.retryAfterSeconds)
    assert.isString(limited.headers['retry-after'])
    assert.equal(limited.headers['x-ratelimit-limit'], '30')
    assert.equal(limited.headers['x-ratelimit-remaining'], '0')
  })

  it('should return 429 JSON on the fourth POST within the window (max=3)', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await host().post('/nostr/event').send({ event: makeEvent() })
      assert.equal(res.status, 200)
    }

    const res = await host().post('/nostr/event').send({ event: makeEvent() })

    assert.equal(res.status, 429)
    assert.equal(res.body.success, false)
    assert.include(res.body.error, 'Rate limit exceeded')
    assert.isNumber(res.body.retryAfterSeconds)
    assert.equal(res.headers['x-ratelimit-limit'], '3')
  })

  it('should share the per-IP POST limiter across both POST endpoints', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await host().post('/nostr/event').send({ event: makeEvent() })
      assert.equal(res.status, 200)
    }

    const res = await host().post('/chain/broadcast').send({ hex: '0100abcd' })

    assert.equal(res.status, 429)
    assert.equal(chainMock.broadcastTx.called, false)
  })

  it('should not rate-limit GET endpoints', async () => {
    for (let i = 0; i < 4; i++) {
      await host().post('/nostr/event').send({ event: makeEvent() })
    }

    const res = await host().get('/')
    assert.equal(res.status, 200)
  })

  it('should track limits independently per IP (X-Forwarded-For)', async () => {
    const ipA = '203.0.113.10'
    const ipB = '203.0.113.20'

    for (let i = 0; i < 3; i++) {
      const res = await host()
        .post('/nostr/event')
        .set('X-Forwarded-For', ipA)
        .send({ event: makeEvent() })
      assert.equal(res.status, 200)
    }

    const limitedA = await host()
      .post('/nostr/event')
      .set('X-Forwarded-For', ipA)
      .send({ event: makeEvent() })
    assert.equal(limitedA.status, 429)

    const allowedB = await host()
      .post('/nostr/event')
      .set('X-Forwarded-For', ipB)
      .send({ event: makeEvent() })
    assert.equal(allowedB.status, 200)
  })
})
