/*
  Koa server bootstrap for bch-message-service.

  Thin, stateless REST surface: no DB, no sessions, no keys/wallets/secrets.
*/

import config from '../config/index.js'
import Adapters from '../src/adapters/index.js'
import { createApp } from '../src/app.js'

class Server {
  constructor (localConfig = {}) {
    this.config = localConfig.config || config
    this.adapters = localConfig.adapters || new Adapters({ config: this.config })
    this.createApp = localConfig.createApp || createApp
    this.process = localConfig.process || process
    this.app = null
    this.server = null
  }

  async startServer () {
    try {
      if (!this.config.nostrRelayWs) {
        console.warn(
          'WARNING: NOSTR_RELAY_WS is not set. The Nostr relay endpoints (/nostr/event, /nostr/events/:pubkey, /nostr/event/:id) will return 503 until NOSTR_RELAY_WS is configured. Chain endpoints remain available.'
        )
      }

      this.app = this.createApp({
        config: this.config,
        adapters: this.adapters
      })

      this.server = this.app.listen(this.config.port)
      const listeningPort = this.server && this.server.address && this.server.address()
        ? this.server.address().port
        : this.config.port

      console.log(`bch-message-service listening on port ${listeningPort}`)
      console.log(`BCH_REST_URL: ${this.config.bchRestUrl}`)
      console.log(`NOSTR_RELAY_WS: ${this.config.nostrRelayWs || '(not set - relay endpoints disabled)'}`)

      return this.app
    } catch (err) {
      console.error('Could not start server. Error: ', err)

      console.log(
        'Exiting after 5 seconds. Depending on process manager to restart.'
      )
      await this.sleep(5000)
      this.process.exit(1)
    }
  }

  sleep (ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}

export default Server
