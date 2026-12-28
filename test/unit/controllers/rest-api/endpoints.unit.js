/*
  Supertest-style endpoint tests against the full Koa app with injectable mock
  Nostr and chain adapters. Covers all endpoint shapes and validation paths.
*/

import { assert } from 'chai'
import sinon from 'sinon'
import request from 'supertest'
import axiosLib from 'axios'

import { createApp } from '../../../../src/app.js'
import ChainAdapter from '../../../../src/adapters/chain.adapter.js'
import {
  makeConfig,
  makeEvent,
  TEST_PUBKEY,
  TEST_EVENT_ID,
  TEST_TXID,
  TEST_ADDRESS
} from '../../helpers.js'
import { MAX_TX_HEX_LENGTH } from '../../../../src/lib/validators.js'

describe('#REST-endpoints', () => {
  let app, nostrMock, chainMock, config

  const host = () => request(app.callback())

  beforeEach(() => {
    config = makeConfig()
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

  describe('GET /', () => {
    it('should return the live service health payload', async () => {
      const res = await host().get('/')

      assert.equal(res.status, 200)
      assert.deepEqual(res.body, {
        status: 'live',
        service: 'bch-message-service'
      })
    })
  })

  describe('POST /nostr/event', () => {
    it('should publish a valid signed event and return {published:true}', async () => {
      const event = makeEvent()

      const res = await host()
        .post('/nostr/event')
        .send({ event })

      assert.equal(res.status, 200)
      assert.deepEqual(res.body, { published: true })
      assert.equal(nostrMock.publishEvent.calledOnce, true)
      assert.deepEqual(nostrMock.publishEvent.firstCall.args[0], event)
    })

    it('should treat event content as opaque and pass it through unchanged', async () => {
      const content = 'ciphertext-not-inspected-\u2603-\n-second-line'
      const event = makeEvent({ content })

      const res = await host()
        .post('/nostr/event')
        .send({ event })

      assert.equal(res.status, 200)
      assert.equal(nostrMock.publishEvent.firstCall.args[0].content, content)
    })

    it('should return 400 when the body or event is missing', async () => {
      const noBody = await host().post('/nostr/event')
      assert.equal(noBody.status, 400)
      assert.equal(noBody.body.success, false)
      assert.include(noBody.body.error, 'Invalid Nostr event')

      const noEvent = await host().post('/nostr/event').send({})
      assert.equal(noEvent.status, 400)
      assert.equal(nostrMock.publishEvent.called, false)
    })

    it('should return 400 when a required event field is missing', async () => {
      const required = ['id', 'pubkey', 'sig', 'created_at', 'kind', 'content']

      for (const field of required) {
        const event = makeEvent()
        delete event[field]

        const res = await host().post('/nostr/event').send({ event })

        assert.equal(res.status, 400, `missing ${field}`)
        assert.equal(res.body.success, false)
        assert.include(res.body.error, `missing required field: ${field}`)
      }

      assert.equal(nostrMock.publishEvent.called, false)
    })

    it('should return 400 for non-string/non-number fields', async () => {
      const badEvents = [
        makeEvent({ id: 123 }),
        makeEvent({ pubkey: 123 }),
        makeEvent({ sig: 123 }),
        makeEvent({ content: 123 }),
        makeEvent({ created_at: '1700000000' }),
        makeEvent({ kind: '1' })
      ]

      for (const event of badEvents) {
        const res = await host().post('/nostr/event').send({ event })
        assert.equal(res.status, 400)
        assert.equal(res.body.success, false)
      }

      assert.equal(nostrMock.publishEvent.called, false)
    })

    it('should return 400 for malformed hex fields and tags', async () => {
      const badEvents = [
        makeEvent({ id: 'bad' }),
        makeEvent({ pubkey: 'z'.repeat(64) }),
        makeEvent({ sig: 'a'.repeat(64) }),
        makeEvent({ tags: 'nope' }),
        makeEvent({ tags: [['p', 123]] })
      ]

      for (const event of badEvents) {
        const res = await host().post('/nostr/event').send({ event })
        assert.equal(res.status, 400)
        assert.equal(res.body.success, false)
      }

      assert.equal(nostrMock.publishEvent.called, false)
    })

    it('should propagate adapter HTTP errors (e.g. 502 relay failure)', async () => {
      const err = new Error('Nostr relay publish failed: blocked')
      err.status = 502
      nostrMock.publishEvent.rejects(err)

      const res = await host()
        .post('/nostr/event')
        .send({ event: makeEvent() })

      assert.equal(res.status, 502)
      assert.equal(res.body.success, false)
      assert.include(res.body.error, 'blocked')
    })
  })

  describe('GET /nostr/events/:pubkey', () => {
    it('should return the raw events array and forward since/limit filters', async () => {
      const rawEvents = [
        { id: 'a'.repeat(64), content: 'c1', created_at: 100, kind: 1 },
        { id: 'b'.repeat(64), content: 'c2', created_at: 200, kind: 1 }
      ]
      nostrMock.listEvents.resolves(rawEvents)

      const res = await host()
        .get(`/nostr/events/${TEST_PUBKEY}`)
        .query({ since: '123', limit: '10' })

      assert.equal(res.status, 200)
      assert.isArray(res.body)
      assert.deepEqual(res.body, rawEvents)
      assert.equal(nostrMock.listEvents.calledOnce, true)
      assert.deepEqual(nostrMock.listEvents.firstCall.args[0], {
        pubkey: TEST_PUBKEY,
        since: 123,
        limit: 10
      })
    })

    it('should use default limit and undefined since when query params are absent', async () => {
      await host().get(`/nostr/events/${TEST_PUBKEY.toUpperCase()}`)

      assert.deepEqual(nostrMock.listEvents.firstCall.args[0], {
        pubkey: TEST_PUBKEY,
        since: undefined,
        limit: 50
      })
    })

    it('should cap limit at 500', async () => {
      await host()
        .get(`/nostr/events/${TEST_PUBKEY}`)
        .query({ limit: '1000' })

      assert.equal(nostrMock.listEvents.firstCall.args[0].limit, 500)
    })

    it('should return 400 for an invalid pubkey', async () => {
      const res = await host().get('/nostr/events/not-a-pubkey')

      assert.equal(res.status, 400)
      assert.equal(res.body.success, false)
      assert.include(res.body.error, 'Invalid pubkey')
      assert.equal(nostrMock.listEvents.called, false)
    })

    it('should return 400 for invalid since/limit query params', async () => {
      const badQueries = [
        { since: 'abc' },
        { since: '-1' },
        { limit: '0' },
        { limit: 'abc' }
      ]

      for (const query of badQueries) {
        const res = await host()
          .get(`/nostr/events/${TEST_PUBKEY}`)
          .query(query)
        assert.equal(res.status, 400)
        assert.equal(res.body.success, false)
        assert.include(res.body.error, 'Invalid query parameter')
      }

      assert.equal(nostrMock.listEvents.called, false)
    })

    it('should propagate adapter HTTP errors', async () => {
      const err = new Error('Nostr relay query failed: timeout')
      err.status = 502
      nostrMock.listEvents.rejects(err)

      const res = await host().get(`/nostr/events/${TEST_PUBKEY}`)

      assert.equal(res.status, 502)
      assert.include(res.body.error, 'timeout')
    })
  })

  describe('GET /nostr/event/:id', () => {
    it('should return a single raw event object', async () => {
      const event = makeEvent({ content: 'c1' })
      nostrMock.getEvent.resolves(event)

      const res = await host().get(`/nostr/event/${TEST_EVENT_ID.toUpperCase()}`)

      assert.equal(res.status, 200)
      assert.deepEqual(res.body, event)
      assert.equal(nostrMock.getEvent.calledOnce, true)
      assert.equal(nostrMock.getEvent.firstCall.args[0], TEST_EVENT_ID)
    })

    it('should return 404 when the event is not found', async () => {
      nostrMock.getEvent.resolves(null)

      const res = await host().get(`/nostr/event/${TEST_EVENT_ID}`)

      assert.equal(res.status, 404)
      assert.equal(res.body.success, false)
      assert.include(res.body.error, 'not found')
    })

    it('should return 400 for an invalid event id', async () => {
      const res = await host().get('/nostr/event/bad-id')

      assert.equal(res.status, 400)
      assert.include(res.body.error, 'Invalid event id')
      assert.equal(nostrMock.getEvent.called, false)
    })
  })

  describe('GET /chain/address/:address/txs', () => {
    it('should pass through the raw upstream address transactions shape', async () => {
      const raw = {
        success: true,
        transactions: [
          { height: 631219, tx_hash: 'ae2daa01c8172545b5edd205ea438706bcb74e63d4084a26b9ff2a46d46dc97f' }
        ]
      }
      chainMock.getAddressTxs.resolves(raw)

      const res = await host().get(`/chain/address/${encodeURIComponent(TEST_ADDRESS)}/txs`)

      assert.equal(res.status, 200)
      assert.deepEqual(res.body, raw)
      assert.equal(chainMock.getAddressTxs.calledOnce, true)
      assert.equal(chainMock.getAddressTxs.firstCall.args[0], TEST_ADDRESS)
    })

    it('should accept a cashaddr with a literal colon in the path', async () => {
      chainMock.getAddressTxs.resolves({ success: true, transactions: [] })

      const res = await host().get(`/chain/address/${TEST_ADDRESS}/txs`)

      assert.equal(res.status, 200)
      assert.equal(chainMock.getAddressTxs.firstCall.args[0], TEST_ADDRESS)
    })

    it('should return 400 for an invalid address', async () => {
      const res = await host().get('/chain/address/bad!address/txs')

      assert.equal(res.status, 400)
      assert.equal(res.body.success, false)
      assert.include(res.body.error, 'Invalid address')
      assert.equal(chainMock.getAddressTxs.called, false)
    })

    it('should propagate adapter HTTP errors', async () => {
      const err = new Error('BCH REST API address transactions lookup failed: boom')
      err.status = 502
      chainMock.getAddressTxs.rejects(err)

      const res = await host().get(`/chain/address/${TEST_ADDRESS}/txs`)

      assert.equal(res.status, 502)
      assert.equal(res.body.success, false)
      assert.include(res.body.error, 'boom')
    })
  })

  describe('POST /chain/broadcast', () => {
    it('should broadcast valid hex and return {txid}', async () => {
      const res = await host()
        .post('/chain/broadcast')
        .send({ hex: '0100abcd' })

      assert.equal(res.status, 200)
      assert.deepEqual(res.body, { txid: TEST_TXID })
      assert.equal(chainMock.broadcastTx.calledOnce, true)
      assert.equal(chainMock.broadcastTx.firstCall.args[0], '0100abcd')
    })

    it('should return 400 when the body/hex is missing', async () => {
      const noBody = await host().post('/chain/broadcast')
      assert.equal(noBody.status, 400)
      assert.equal(noBody.body.success, false)

      const noHex = await host().post('/chain/broadcast').send({})
      assert.equal(noHex.status, 400)
      assert.include(noHex.body.error, 'Invalid transaction hex')
      assert.equal(chainMock.broadcastTx.called, false)
    })

    it('should return 400 for malformed/odd/non-hex/oversized input', async () => {
      const badBodies = [
        { hex: 123 },
        { hex: '' },
        { hex: 'abc' },
        { hex: 'zz' },
        { hex: '01 02' },
        { hex: '00'.repeat((MAX_TX_HEX_LENGTH / 2) + 1) }
      ]

      for (const body of badBodies) {
        const res = await host().post('/chain/broadcast').send(body)
        assert.equal(res.status, 400)
        assert.equal(res.body.success, false)
        assert.include(res.body.error, 'Invalid transaction hex')
      }

      assert.equal(chainMock.broadcastTx.called, false)
    })

    it('should return 400 on upstream broadcast rejection (error path)', async () => {
      const err = new Error('BCH REST API transaction broadcast failed: TX decode failed')
      err.status = 400
      chainMock.broadcastTx.rejects(err)

      const res = await host()
        .post('/chain/broadcast')
        .send({ hex: 'deadbeef' })

      assert.equal(res.status, 400)
      assert.equal(res.body.success, false)
      assert.include(res.body.error, 'TX decode failed')
    })

    it('should serialize code and upstreamMessage for upstream broadcast rejection', async () => {
      const err = new Error('BCH REST API transaction broadcast failed: transaction already in block chain')
      err.status = 400
      err.code = 'UPSTREAM_ERROR'
      err.upstreamMessage = 'transaction already in block chain'
      chainMock.broadcastTx.rejects(err)

      const res = await host()
        .post('/chain/broadcast')
        .send({ hex: 'deadbeef' })

      assert.equal(res.status, 400)
      assert.deepEqual(res.body, {
        success: false,
        error: 'BCH REST API transaction broadcast failed: transaction already in block chain',
        code: 'UPSTREAM_ERROR',
        upstreamMessage: 'transaction already in block chain'
      })
    })

    it('should decorate a real production-shape AxiosError from upstream into 400 UPSTREAM_ERROR', async () => {
      // End-to-end regression through the real ChainAdapter: axios 1.x throws
      // an AxiosError with .status=400, .code='ERR_BAD_REQUEST', and
      // .response.data carrying the upstream rejection reason.
      const axiosMock = {
        get: sinon.stub(),
        post: sinon.stub().rejects(new axiosLib.AxiosError(
          'Request failed with status code 400',
          'ERR_BAD_REQUEST',
          { url: 'https://bch.fullstack.cash/v6/fulcrum/tx/broadcast' },
          {},
          {
            status: 400,
            data: { success: false, error: 'transaction already in block chain' },
            statusText: '',
            headers: {},
            config: {}
          }
        ))
      }
      const chainAdapter = new ChainAdapter({ config, axios: axiosMock })
      const axiosApp = createApp({
        config,
        adapters: { nostr: nostrMock, chain: chainAdapter }
      })

      const res = await request(axiosApp.callback())
        .post('/chain/broadcast')
        .send({ hex: 'deadbeef' })

      assert.equal(res.status, 400)
      assert.deepEqual(res.body, {
        success: false,
        error: 'BCH REST API transaction broadcast failed: transaction already in block chain',
        code: 'UPSTREAM_ERROR',
        upstreamMessage: 'transaction already in block chain'
      })
    })

    it('should return 502 when the chain adapter returns no txid', async () => {
      chainMock.broadcastTx.resolves(undefined)

      const res = await host()
        .post('/chain/broadcast')
        .send({ hex: '0100abcd' })

      assert.equal(res.status, 502)
      assert.equal(res.body.success, false)
      assert.include(res.body.error, 'txid')
    })
  })

  describe('unknown routes', () => {
    it('should return a JSON 404', async () => {
      const res = await host().get('/does-not-exist')

      assert.equal(res.status, 404)
      assert.deepEqual(res.body, {
        success: false,
        error: 'Not found'
      })
    })
  })
})
