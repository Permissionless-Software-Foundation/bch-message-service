/*
  Adapter container. Injects the default Nostr relay and BCH chain adapters.
  Tests can pass pre-built mock adapters directly to createApp() instead.
*/

import NostrAdapter from './nostr.adapter.js'
import ChainAdapter from './chain.adapter.js'

export default class Adapters {
  constructor (localConfig = {}) {
    if (!localConfig.config) {
      throw new Error('Instance of config required when instantiating Adapters.')
    }

    this.nostr = localConfig.nostrAdapter || new NostrAdapter({
      config: localConfig.config,
      Relay: localConfig.Relay
    })
    this.chain = localConfig.chainAdapter || new ChainAdapter({
      config: localConfig.config,
      axios: localConfig.axios
    })
  }
}
