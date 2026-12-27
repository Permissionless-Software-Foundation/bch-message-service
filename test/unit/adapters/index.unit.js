/*
  Unit tests for the Adapters container.
*/

import { assert } from 'chai'
import sinon from 'sinon'

import Adapters from '../../../src/adapters/index.js'
import NostrAdapter from '../../../src/adapters/nostr.adapter.js'
import ChainAdapter from '../../../src/adapters/chain.adapter.js'
import { makeConfig } from '../helpers.js'

describe('#Adapters', () => {
  afterEach(() => sinon.restore())

  it('should require config', () => {
    assert.throws(() => new Adapters(), /config required/)
  })

  it('should build default Nostr and Chain adapters', () => {
    const adapters = new Adapters({ config: makeConfig() })

    assert.instanceOf(adapters.nostr, NostrAdapter)
    assert.instanceOf(adapters.chain, ChainAdapter)
  })

  it('should allow injecting mock adapters', () => {
    const nostrAdapter = { publishEvent: sinon.stub() }
    const chainAdapter = { getAddressTxs: sinon.stub() }

    const adapters = new Adapters({
      config: makeConfig(),
      nostrAdapter,
      chainAdapter
    })

    assert.equal(adapters.nostr, nostrAdapter)
    assert.equal(adapters.chain, chainAdapter)
  })
})
