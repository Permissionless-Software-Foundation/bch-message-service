/*
  Tests for the required NOSTR_RELAY_WS behavior: when unset, relay endpoints
  return 503 with explanatory JSON, while chain endpoints keep working.
*/

import { assert } from 'chai'
import sinon from 'sinon'
import request from 'supertest'

import { createApp } from '../../../../src/app.js'
import Adapters from '../../../../src/adapters/index.js'
import { makeConfig, makeEvent, TEST_PUBKEY, TEST_EVENT_ID, TEST_TXID } from '../../helpers.js'

describe('#REST-relay-unset', () => {
  let app, chainMock, config

  const host = () => request(app.callback())

  beforeEach(() => {
    config = makeConfig({ nostrRelayWs: undefined })
    chainMock = {
      getAddressTxs: sinon.stub().resolves({ success: true, transactions: [] }),
      broadcastTx: sinon.stub().resolves(TEST_TXID)
    }
    // Use the real Adapters container so the real NostrAdapter 503 path runs.
    const adapters = new Adapters({ config, chainAdapter: chainMock })
    app = createApp({ config, adapters })
  })

  afterEach(() => sinon.restore())

  it('POST /nostr/event should return 503 with explanatory JSON', async () => {
    const res = await host()
      .post('/nostr/event')
      .send({ event: makeEvent() })

    assert.equal(res.status, 503)
    assert.equal(res.body.success, false)
    assert.equal(res.body.code, 'NOSTR_RELAY_WS_UNSET')
    assert.include(res.body.error, 'NOSTR_RELAY_WS')
    assert.include(res.body.hint, 'NOSTR_RELAY_WS')
  })

  it('GET /nostr/events/:pubkey should return 503', async () => {
    const res = await host().get(`/nostr/events/${TEST_PUBKEY}`)

    assert.equal(res.status, 503)
    assert.equal(res.body.code, 'NOSTR_RELAY_WS_UNSET')
    assert.include(res.body.error, 'NOSTR_RELAY_WS')
  })

  it('GET /nostr/event/:id should return 503', async () => {
    const res = await host().get(`/nostr/event/${TEST_EVENT_ID}`)

    assert.equal(res.status, 503)
    assert.equal(res.body.code, 'NOSTR_RELAY_WS_UNSET')
    assert.include(res.body.error, 'NOSTR_RELAY_WS')
  })

  it('should still validate malformed events with 400 before the relay check', async () => {
    const res = await host()
      .post('/nostr/event')
      .send({ event: { id: 'bad' } })

    assert.equal(res.status, 400)
  })

  it('chain endpoints should remain available when the relay is unset', async () => {
    const txsRes = await host().get('/chain/address/bitcoincash:qr123/txs')
    assert.equal(txsRes.status, 200)

    const broadcastRes = await host()
      .post('/chain/broadcast')
      .send({ hex: '0100abcd' })
    assert.equal(broadcastRes.status, 200)
    assert.deepEqual(broadcastRes.body, { txid: TEST_TXID })
  })
})
