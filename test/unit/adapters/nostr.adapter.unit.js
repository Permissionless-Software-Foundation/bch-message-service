/*
  Unit tests for the Nostr relay adapter using an injected fake Relay class.
*/

import { assert } from 'chai'
import sinon from 'sinon'
import axiosLib from 'axios'

import NostrAdapter from '../../../src/adapters/nostr.adapter.js'
import { createHttpError } from '../../../src/lib/errors.js'
import { makeConfig, makeEvent, TEST_PUBKEY, TEST_EVENT_ID } from '../helpers.js'

function makeAxiosError (status, data, message = `Request failed with status code ${status}`) {
  return new axiosLib.AxiosError(
    message,
    'ERR_BAD_REQUEST',
    { url: 'https://bch.example.com' },
    {},
    { status, data, statusText: '', headers: {}, config: {} }
  )
}

describe('#NostrAdapter', () => {
  let adapter, relayInstance, RelayMock, subCloseStub

  beforeEach(() => {
    subCloseStub = sinon.stub()
    relayInstance = {
      publishTimeout: 999,
      publish: sinon.stub().resolves('ok'),
      subscribe: sinon.stub(),
      close: sinon.stub()
    }
    RelayMock = {
      connect: sinon.stub().resolves(relayInstance)
    }
    adapter = new NostrAdapter({
      config: makeConfig(),
      Relay: RelayMock
    })
  })

  afterEach(() => sinon.restore())

  describe('#constructor', () => {
    it('should throw if config is not passed', () => {
      assert.throws(() => new NostrAdapter(), /config object required/)
    })
  })

  describe('#isConfigured', () => {
    it('should report whether NOSTR_RELAY_WS is configured', () => {
      assert.equal(adapter.isConfigured(), true)
      const unset = new NostrAdapter({ config: makeConfig({ nostrRelayWs: undefined }), Relay: RelayMock })
      assert.equal(unset.isConfigured(), false)
    })
  })

  describe('#publishEvent', () => {
    it('should connect, publish the pre-signed event untouched, and close', async () => {
      const event = makeEvent()

      const result = await adapter.publishEvent(event)

      assert.equal(result, true)
      assert.equal(RelayMock.connect.calledOnce, true)
      assert.equal(RelayMock.connect.firstCall.args[0], 'wss://relay.example')
      assert.deepEqual(RelayMock.connect.firstCall.args[1], {
        enableReconnect: false,
        timeout: 50
      })
      assert.equal(relayInstance.publishTimeout, 50)
      assert.equal(relayInstance.publish.calledOnce, true)
      assert.deepEqual(relayInstance.publish.firstCall.args[0], event)
      assert.equal(relayInstance.close.calledOnce, true)
    })

    it('should return 502 when relay connection fails', async () => {
      RelayMock.connect.rejects(new Error('ECONNREFUSED'))

      let err
      try {
        await adapter.publishEvent(makeEvent())
      } catch (e) {
        err = e
      }

      assert.isDefined(err)
      assert.equal(err.status, 502)
      assert.include(err.message, 'Failed to connect to Nostr relay wss://relay.example')
      assert.include(err.message, 'ECONNREFUSED')
      assert.equal(relayInstance.close.called, false)
    })

    it('should return 502 when relay publish rejects', async () => {
      relayInstance.publish.rejects(new Error('blocked: spam'))

      let err
      try {
        await adapter.publishEvent(makeEvent())
      } catch (e) {
        err = e
      }

      assert.isDefined(err)
      assert.equal(err.status, 502)
      assert.include(err.message, 'Nostr relay publish failed: blocked: spam')
      assert.equal(relayInstance.close.calledOnce, true)
    })

    it('should still fall back to 502 for an axios error carrying .status/.isAxiosError', async () => {
      const axiosErr = makeAxiosError(400, { error: 'rejected' })
      assert.equal(axiosErr.isAxiosError, true)
      assert.equal(axiosErr.status, 400)
      relayInstance.publish.rejects(axiosErr)

      let err
      try {
        await adapter.publishEvent(makeEvent())
      } catch (e) {
        err = e
      }

      assert.isDefined(err)
      assert.equal(err.status, 502)
      assert.equal(err.code, undefined)
      assert.include(err.message, 'Nostr relay publish failed')
      assert.equal(relayInstance.close.calledOnce, true)
    })

    it('should re-throw decorated HTTP errors unchanged when relay publish rejects', async () => {
      const decorated = createHttpError(409, 'duplicate event', { code: 'DUPLICATE_EVENT' })
      relayInstance.publish.rejects(decorated)

      let err
      try {
        await adapter.publishEvent(makeEvent())
      } catch (e) {
        err = e
      }

      assert.strictEqual(err, decorated)
      assert.equal(err.status, 409)
      assert.equal(err.code, 'DUPLICATE_EVENT')
      assert.equal(err.message, 'duplicate event')
      assert.equal(relayInstance.close.calledOnce, true)
    })

    it('should return 502 on publish timeout', async () => {
      relayInstance.publish.returns(new Promise(() => {}))
      const short = new NostrAdapter({
        config: makeConfig({ nostrTimeoutMs: 15 }),
        Relay: RelayMock
      })

      let err
      try {
        await short.publishEvent(makeEvent())
      } catch (e) {
        err = e
      }

      assert.isDefined(err)
      assert.equal(err.status, 502)
      assert.include(err.message, 'Timed out publishing event to Nostr relay')
      assert.equal(relayInstance.close.calledOnce, true)
    })

    it('should ignore errors thrown while closing the relay', async () => {
      relayInstance.close.throws(new Error('close failed'))

      const result = await adapter.publishEvent(makeEvent())

      assert.equal(result, true)
    })
  })

  describe('#listEvents', () => {
    it('should query with a #p filter and since/limit, dedupe events, and close', async () => {
      const events = [
        { id: 'a'.repeat(64), content: 'c1' },
        { id: 'b'.repeat(64), content: 'c2' }
      ]
      let capturedFilters
      let capturedParams

      relayInstance.subscribe.callsFake((filters, params) => {
        capturedFilters = filters
        capturedParams = params
        setImmediate(() => {
          params.onevent(events[0])
          params.onevent(events[0]) // duplicate id should be dropped
          params.onevent(null)
          params.onevent({ id: 123 })
          params.onevent(events[1])
          params.oneose()
        })
        return { close: subCloseStub }
      })

      const result = await adapter.listEvents({
        pubkey: TEST_PUBKEY,
        since: 123,
        limit: 10
      })

      assert.deepEqual(result, events)
      assert.deepEqual(capturedFilters, [{
        '#p': [TEST_PUBKEY],
        limit: 10,
        since: 123
      }])
      assert.equal(capturedParams.eoseTimeout, 50)
      assert.equal(subCloseStub.calledOnce, true)
      assert.equal(relayInstance.close.calledOnce, true)
    })

    it('should omit since when not supplied', async () => {
      let capturedFilters
      relayInstance.subscribe.callsFake((filters, params) => {
        capturedFilters = filters
        setImmediate(() => params.oneose())
        return { close: subCloseStub }
      })

      const result = await adapter.listEvents({ pubkey: TEST_PUBKEY, limit: 5 })

      assert.deepEqual(result, [])
      assert.deepEqual(capturedFilters, [{
        '#p': [TEST_PUBKEY],
        limit: 5
      }])
      assert.notProperty(capturedFilters[0], 'since')
    })

    it('should return 502 when the subscription closes before EOSE', async () => {
      relayInstance.subscribe.callsFake((filters, params) => {
        setImmediate(() => params.onclose('auth-required'))
        return { close: subCloseStub }
      })

      let err
      try {
        await adapter.listEvents({ pubkey: TEST_PUBKEY })
      } catch (e) {
        err = e
      }

      assert.isDefined(err)
      assert.equal(err.status, 502)
      assert.include(err.message, 'Nostr relay query failed')
      assert.include(err.message, 'auth-required')
      assert.equal(relayInstance.close.calledOnce, true)
    })

    it('should return 502 on query timeout', async () => {
      relayInstance.subscribe.callsFake(() => ({ close: subCloseStub }))
      const short = new NostrAdapter({
        config: makeConfig({ nostrTimeoutMs: 15 }),
        Relay: RelayMock
      })

      let err
      try {
        await short.listEvents({ pubkey: TEST_PUBKEY })
      } catch (e) {
        err = e
      }

      assert.isDefined(err)
      assert.equal(err.status, 502)
      assert.include(err.message, 'Timed out querying Nostr relay')
      assert.equal(relayInstance.close.calledOnce, true)
    })

    it('should return 502 when subscribe throws synchronously', async () => {
      relayInstance.subscribe.throws(new Error('bad filter'))

      let err
      try {
        await adapter.listEvents({ pubkey: TEST_PUBKEY })
      } catch (e) {
        err = e
      }

      assert.isDefined(err)
      assert.equal(err.status, 502)
      assert.include(err.message, 'Nostr relay query failed: bad filter')
      assert.equal(relayInstance.close.calledOnce, true)
    })

    it('should still fall back to 502 for an axios error carrying .status/.isAxiosError', async () => {
      const axiosErr = makeAxiosError(400, { error: 'bad filter' })
      relayInstance.subscribe.throws(axiosErr)

      let err
      try {
        await adapter.listEvents({ pubkey: TEST_PUBKEY })
      } catch (e) {
        err = e
      }

      assert.isDefined(err)
      assert.equal(err.status, 502)
      assert.include(err.message, 'Nostr relay query failed')
      assert.equal(relayInstance.close.calledOnce, true)
    })

    it('should re-throw decorated HTTP errors unchanged on query failure', async () => {
      const decorated = createHttpError(503, 'relay unavailable', { code: 'RELAY_DOWN' })
      relayInstance.subscribe.throws(decorated)

      let err
      try {
        await adapter.listEvents({ pubkey: TEST_PUBKEY })
      } catch (e) {
        err = e
      }

      assert.strictEqual(err, decorated)
      assert.equal(err.status, 503)
      assert.equal(err.code, 'RELAY_DOWN')
      assert.equal(relayInstance.close.calledOnce, true)
    })
  })

  describe('#getEvent', () => {
    it('should fetch a single event by ids filter', async () => {
      const event = { id: TEST_EVENT_ID, content: 'c1' }
      let capturedFilters

      relayInstance.subscribe.callsFake((filters, params) => {
        capturedFilters = filters
        setImmediate(() => {
          params.onevent(event)
          params.oneose()
        })
        return { close: subCloseStub }
      })

      const result = await adapter.getEvent(TEST_EVENT_ID)

      assert.deepEqual(result, event)
      assert.deepEqual(capturedFilters, [{ ids: [TEST_EVENT_ID], limit: 1 }])
      assert.equal(relayInstance.close.calledOnce, true)
    })

    it('should return null when no event is found', async () => {
      relayInstance.subscribe.callsFake((filters, params) => {
        setImmediate(() => params.oneose())
        return { close: subCloseStub }
      })

      const result = await adapter.getEvent(TEST_EVENT_ID)

      assert.equal(result, null)
    })
  })

  describe('when NOSTR_RELAY_WS is unset', () => {
    it('should return 503 explanatory errors for all relay operations', async () => {
      const unset = new NostrAdapter({
        config: makeConfig({ nostrRelayWs: undefined }),
        Relay: RelayMock
      })

      const operations = [
        () => unset.publishEvent(makeEvent()),
        () => unset.listEvents({ pubkey: TEST_PUBKEY }),
        () => unset.getEvent(TEST_EVENT_ID)
      ]

      for (const op of operations) {
        let err
        try {
          await op()
        } catch (e) {
          err = e
        }

        assert.isDefined(err)
        assert.equal(err.status, 503)
        assert.equal(err.code, 'NOSTR_RELAY_WS_UNSET')
        assert.include(err.message, 'NOSTR_RELAY_WS')
        assert.include(err.hint, 'NOSTR_RELAY_WS')
      }

      assert.equal(RelayMock.connect.called, false)
    })
  })
})
