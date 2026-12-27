/*
  Unit tests for the BCH chain adapter using an injected mock axios client.
*/

import { assert } from 'chai'
import sinon from 'sinon'

import ChainAdapter from '../../../src/adapters/chain.adapter.js'
import { makeConfig, TEST_ADDRESS, TEST_TXID } from '../helpers.js'

describe('#ChainAdapter', () => {
  let adapter, axiosMock

  beforeEach(() => {
    axiosMock = {
      get: sinon.stub(),
      post: sinon.stub()
    }
    adapter = new ChainAdapter({
      config: makeConfig({ bchRestUrl: 'https://bch.example.com/' }),
      axios: axiosMock
    })
  })

  afterEach(() => sinon.restore())

  describe('#constructor', () => {
    it('should throw if config is not passed', () => {
      assert.throws(() => new ChainAdapter(), /config object required/)
    })

    it('should normalize the base URL and use the default when missing', () => {
      assert.equal(adapter.bchRestUrl, 'https://bch.example.com')

      const defaulted = new ChainAdapter({
        config: makeConfig({ bchRestUrl: undefined }),
        axios: axiosMock
      })
      assert.equal(defaulted.bchRestUrl, 'https://bch.fullstack.cash')
    })
  })

  describe('#getAddressTxs', () => {
    it('should GET /v6/fulcrum/transactions/:address and pass raw data through', async () => {
      const raw = {
        success: true,
        transactions: [
          { height: 631219, tx_hash: 'ae2daa01c8172545b5edd205ea438706bcb74e63d4084a26b9ff2a46d46dc97f' }
        ]
      }
      axiosMock.get.resolves({ data: raw })

      const result = await adapter.getAddressTxs(TEST_ADDRESS)

      assert.deepEqual(result, raw)
      assert.equal(axiosMock.get.calledOnce, true)
      assert.equal(
        axiosMock.get.firstCall.args[0],
        `https://bch.example.com/v6/fulcrum/transactions/${encodeURIComponent(TEST_ADDRESS)}`
      )
      assert.deepEqual(axiosMock.get.firstCall.args[1], { timeout: 50 })
    })

    it('should map upstream 4xx errors to the same status', async () => {
      const err = new Error('Request failed with status code 400')
      err.response = { status: 400, data: { success: false, error: 'Invalid address' } }
      axiosMock.get.rejects(err)

      let caught
      try {
        await adapter.getAddressTxs(TEST_ADDRESS)
      } catch (e) {
        caught = e
      }

      assert.isDefined(caught)
      assert.equal(caught.status, 400)
      assert.include(caught.message, 'Invalid address')
    })

    it('should map upstream 5xx errors to 502', async () => {
      const err = new Error('Request failed with status code 500')
      err.response = { status: 500, data: { error: 'fulcrum down' } }
      axiosMock.get.rejects(err)

      let caught
      try {
        await adapter.getAddressTxs(TEST_ADDRESS)
      } catch (e) {
        caught = e
      }

      assert.isDefined(caught)
      assert.equal(caught.status, 502)
      assert.include(caught.message, 'BCH REST API address transactions lookup failed')
      assert.include(caught.message, 'fulcrum down')
    })

    it('should map network errors (no response) to 502', async () => {
      axiosMock.get.rejects(new Error('socket hang up'))

      let caught
      try {
        await adapter.getAddressTxs(TEST_ADDRESS)
      } catch (e) {
        caught = e
      }

      assert.isDefined(caught)
      assert.equal(caught.status, 502)
      assert.include(caught.message, 'socket hang up')
    })

    it('should handle a response with a string body in an upstream error', async () => {
      const err = new Error('Request failed')
      err.response = { status: 400, data: 'plain upstream error' }
      axiosMock.get.rejects(err)

      let caught
      try {
        await adapter.getAddressTxs(TEST_ADDRESS)
      } catch (e) {
        caught = e
      }

      assert.isDefined(caught)
      assert.equal(caught.status, 400)
      assert.include(caught.message, 'plain upstream error')
    })
  })

  describe('#broadcastTx', () => {
    it('should POST {txHex} to /v6/fulcrum/tx/broadcast and return the txid', async () => {
      axiosMock.post.resolves({ data: { success: true, txid: TEST_TXID } })

      const txid = await adapter.broadcastTx('0100abcd')

      assert.equal(txid, TEST_TXID)
      assert.equal(axiosMock.post.calledOnce, true)
      assert.equal(
        axiosMock.post.firstCall.args[0],
        'https://bch.example.com/v6/fulcrum/tx/broadcast'
      )
      assert.deepEqual(axiosMock.post.firstCall.args[1], { txHex: '0100abcd' })
      assert.deepEqual(axiosMock.post.firstCall.args[2], { timeout: 50 })
    })

    it('should defensively extract a nested/alternative txid field', async () => {
      axiosMock.post.resolves({ data: { result: { txid: TEST_TXID } } })

      const txid = await adapter.broadcastTx('0100abcd')

      assert.equal(txid, TEST_TXID)
    })

    it('should return 400 when the API returns success:false', async () => {
      axiosMock.post.resolves({ data: { success: false, error: 'TX decode failed' } })

      let err
      try {
        await adapter.broadcastTx('0100abcd')
      } catch (e) {
        err = e
      }

      assert.isDefined(err)
      assert.equal(err.status, 400)
      assert.include(err.message, 'TX decode failed')
    })

    it('should return 502 when the API response has no txid', async () => {
      axiosMock.post.resolves({ data: { success: true } })

      let err
      try {
        await adapter.broadcastTx('0100abcd')
      } catch (e) {
        err = e
      }

      assert.isDefined(err)
      assert.equal(err.status, 502)
      assert.include(err.message, 'did not include a txid')
    })

    it('should propagate upstream 400 broadcast rejection (error path)', async () => {
      const err = new Error('Request failed with status code 400')
      err.response = {
        status: 400,
        data: { error: 'the transaction was rejected by network rules. TX decode failed' }
      }
      axiosMock.post.rejects(err)

      let caught
      try {
        await adapter.broadcastTx('deadbeef')
      } catch (e) {
        caught = e
      }

      assert.isDefined(caught)
      assert.equal(caught.status, 400)
      assert.include(caught.message, 'BCH REST API transaction broadcast failed')
      assert.include(caught.message, 'TX decode failed')
    })

    it('should surface upstream response.data.error on a 400 rejection', async () => {
      const err = new Error('Request failed with status code 400')
      err.response = {
        status: 400,
        data: { success: false, error: 'transaction already in block chain' }
      }
      axiosMock.post.rejects(err)

      let caught
      try {
        await adapter.broadcastTx('deadbeef')
      } catch (e) {
        caught = e
      }

      assert.isDefined(caught)
      assert.equal(caught.status, 400)
      assert.equal(caught.code, 'UPSTREAM_ERROR')
      assert.equal(caught.upstreamMessage, 'transaction already in block chain')
      assert.include(caught.message, 'transaction already in block chain')
    })

    it('should surface upstream response.data.message on a 400 rejection', async () => {
      const err = new Error('Request failed with status code 400')
      err.response = {
        status: 400,
        data: { message: 'bad-txns-vin-empty' }
      }
      axiosMock.post.rejects(err)

      let caught
      try {
        await adapter.broadcastTx('deadbeef')
      } catch (e) {
        caught = e
      }

      assert.isDefined(caught)
      assert.equal(caught.status, 400)
      assert.equal(caught.code, 'UPSTREAM_ERROR')
      assert.equal(caught.upstreamMessage, 'bad-txns-vin-empty')
      assert.include(caught.message, 'bad-txns-vin-empty')
    })

    it('should preserve the generic fallback when the response has no data', async () => {
      const err = new Error('Request failed with status code 400')
      err.response = { status: 400 }
      axiosMock.post.rejects(err)

      let caught
      try {
        await adapter.broadcastTx('deadbeef')
      } catch (e) {
        caught = e
      }

      assert.isDefined(caught)
      assert.equal(caught.status, 400)
      assert.equal(caught.code, 'UPSTREAM_ERROR')
      assert.isUndefined(caught.upstreamMessage)
      assert.include(caught.message, 'BCH REST API transaction broadcast failed')
      assert.include(caught.message, 'Request failed with status code 400')
    })

    it('should extract nested upstream error objects defensively', async () => {
      const err = new Error('Request failed with status code 400')
      err.response = {
        status: 400,
        data: { success: false, error: { message: 'txn-already-known' } }
      }
      axiosMock.post.rejects(err)

      let caught
      try {
        await adapter.broadcastTx('deadbeef')
      } catch (e) {
        caught = e
      }

      assert.isDefined(caught)
      assert.equal(caught.status, 400)
      assert.equal(caught.upstreamMessage, 'txn-already-known')
    })

    it('should map upstream 5xx/network failures to 502', async () => {
      const err = new Error('Request failed with status code 503')
      err.response = { status: 503, data: { message: 'temporarily unavailable' } }
      axiosMock.post.rejects(err)

      let caught
      try {
        await adapter.broadcastTx('deadbeef')
      } catch (e) {
        caught = e
      }

      assert.isDefined(caught)
      assert.equal(caught.status, 502)
      assert.include(caught.message, 'temporarily unavailable')

      axiosMock.post.rejects(new Error('ETIMEDOUT'))
      let networkErr
      try {
        await adapter.broadcastTx('deadbeef')
      } catch (e) {
        networkErr = e
      }
      assert.isDefined(networkErr)
      assert.equal(networkErr.status, 502)
      assert.include(networkErr.message, 'ETIMEDOUT')
    })
  })
})
