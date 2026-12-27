/*
  Unit tests for the bin/server.js bootstrap.
*/

import { assert } from 'chai'
import sinon from 'sinon'

import Server from '../../../bin/server.js'
import { makeConfig } from '../helpers.js'

function makeAdapters () {
  return {
    nostr: {
      publishEvent: sinon.stub().resolves(true),
      listEvents: sinon.stub().resolves([]),
      getEvent: sinon.stub().resolves(null)
    },
    chain: {
      getAddressTxs: sinon.stub().resolves({ success: true, transactions: [] }),
      broadcastTx: sinon.stub().resolves('a'.repeat(64))
    }
  }
}

function closeServer (server) {
  return new Promise((resolve) => {
    if (!server.server) return resolve()
    server.server.close(resolve)
  })
}

describe('#server', () => {
  let sandbox

  beforeEach(() => {
    sandbox = sinon.createSandbox()
  })

  afterEach(async () => {
    sandbox.restore()
  })

  describe('#startServer', () => {
    it('should start on an ephemeral port and warn when NOSTR_RELAY_WS is unset', async () => {
      const warnStub = sandbox.stub(console, 'warn')
      const logStub = sandbox.stub(console, 'log')
      const server = new Server({
        config: makeConfig({ port: 0, nostrRelayWs: undefined }),
        adapters: makeAdapters()
      })

      const app = await server.startServer()

      assert.isDefined(app)
      assert.equal(warnStub.calledOnce, true)
      assert.include(warnStub.firstCall.args[0], 'NOSTR_RELAY_WS')
      assert.include(warnStub.firstCall.args[0], '503')
      assert.equal(logStub.called, true)

      await closeServer(server)
    })

    it('should not warn when NOSTR_RELAY_WS is configured', async () => {
      const warnStub = sandbox.stub(console, 'warn')
      sandbox.stub(console, 'log')
      const server = new Server({
        config: makeConfig({ port: 0, nostrRelayWs: 'wss://relay.example' }),
        adapters: makeAdapters()
      })

      const app = await server.startServer()

      assert.isDefined(app)
      assert.equal(warnStub.called, false)

      await closeServer(server)
    })

    it('should log and exit after a startup failure', async () => {
      const errorStub = sandbox.stub(console, 'error')
      sandbox.stub(console, 'log')
      const exitStub = sandbox.stub()
      const server = new Server({
        config: makeConfig({ port: 0 }),
        adapters: makeAdapters(),
        createApp: () => { throw new Error('boom') },
        process: { exit: exitStub }
      })
      sandbox.stub(server, 'sleep').resolves()

      await server.startServer()

      assert.equal(errorStub.calledOnce, true)
      assert.equal(exitStub.calledOnce, true)
      assert.equal(exitStub.firstCall.args[0], 1)
    })
  })

  describe('#sleep', () => {
    it('should resolve after the requested delay', async () => {
      const server = new Server({
        config: makeConfig(),
        adapters: makeAdapters()
      })

      await server.sleep(1)
    })
  })
})
