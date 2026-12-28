/*
  Nostr relay adapter.

  This is the only place that talks to a Nostr relay. It uses `nostr-tools`
  directly (Relay connect/publish + a filter subscription) and never handles
  keys: the caller supplies an already-signed event, and this adapter simply
  transports it. Event content is opaque.

  The relay URL is required (NOSTR_RELAY_WS). If it is unset, every relay
  operation throws a 503 HTTP error with an explanatory message.

  The Relay class is injectable via `localConfig.Relay` so unit tests can mock
  the websocket layer without touching a live relay.
*/

import { Relay } from 'nostr-tools/relay'
import { createHttpError } from '../lib/errors.js'

function withTimeout (promise, ms, message) {
  let timer
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
    if (timer.unref) timer.unref()
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

export default class NostrAdapter {
  constructor (localConfig = {}) {
    if (!localConfig.config) {
      throw new Error('config object required when instantiating NostrAdapter.')
    }
    this.config = localConfig.config
    this.relayWs = this.config.nostrRelayWs
    this.timeoutMs = this.config.nostrTimeoutMs || 15000
    this.Relay = localConfig.Relay || Relay
  }

  isConfigured () {
    return Boolean(this.relayWs)
  }

  _requireRelay () {
    if (!this.relayWs) {
      throw createHttpError(
        503,
        'Nostr relay is not configured. Relay endpoints require NOSTR_RELAY_WS to be set to a ws:// or wss:// relay URL.',
        {
          code: 'NOSTR_RELAY_WS_UNSET',
          hint: 'Set the NOSTR_RELAY_WS environment variable to a relay WebSocket URL and restart the service.'
        }
      )
    }
  }

  async _connect () {
    this._requireRelay()
    try {
      return await this.Relay.connect(this.relayWs, {
        enableReconnect: false,
        timeout: this.timeoutMs
      })
    } catch (err) {
      throw createHttpError(
        502,
        `Failed to connect to Nostr relay ${this.relayWs}: ${err.message}`
      )
    }
  }

  async _closeQuietly (relay) {
    try {
      if (relay && typeof relay.close === 'function') relay.close()
    } catch (err) {
      // Ignore close errors.
    }
  }

  // Publish an already-signed Nostr event. Returns true on success.
  async publishEvent (event) {
    const relay = await this._connect()
    try {
      if (typeof relay.publishTimeout === 'number') {
        relay.publishTimeout = this.timeoutMs
      }
      await withTimeout(
        relay.publish(event),
        this.timeoutMs,
        `Timed out publishing event to Nostr relay ${this.relayWs}`
      )
      return true
    } catch (err) {
      // Only re-throw errors already decorated with an HTTP status here. Axios
      // 1.x errors carry `.status` themselves; those must still map to the 502
      // relay failure fallback below.
      if (!err.isAxiosError && err.status) throw err
      throw createHttpError(502, `Nostr relay publish failed: ${err.message}`)
    } finally {
      await this._closeQuietly(relay)
    }
  }

  // List raw events tagged with the recipient pubkey (#p filter).
  async listEvents (inObj = {}) {
    const { pubkey, since, limit = 50 } = inObj
    const filter = {
      '#p': [pubkey],
      limit
    }
    if (typeof since === 'number') filter.since = since

    return this._query(filter)
  }

  // Fetch a single raw event by ID using an ids filter.
  async getEvent (id) {
    const events = await this._query({ ids: [id], limit: 1 })
    return events.length > 0 ? events[0] : null
  }

  async _query (filter) {
    const relay = await this._connect()
    try {
      return await this._subscribeOnce(relay, filter)
    } catch (err) {
      // See publishEvent: axios errors carry `.status` and must fall through to
      // the 502 relay query failure fallback rather than propagating raw.
      if (!err.isAxiosError && err.status) throw err
      throw createHttpError(502, `Nostr relay query failed: ${err.message}`)
    } finally {
      await this._closeQuietly(relay)
    }
  }

  // Collect events until EOSE, subscription close, or timeout.
  _subscribeOnce (relay, filter) {
    return new Promise((resolve, reject) => {
      let settled = false
      let sub = null
      const events = []
      const seenIds = new Set()

      const finish = (err) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        try {
          if (sub && typeof sub.close === 'function') sub.close()
        } catch (closeErr) {
          // Ignore subscription close errors.
        }
        if (err) return reject(err)
        resolve(events)
      }

      const timer = setTimeout(() => {
        finish(new Error(`Timed out querying Nostr relay ${this.relayWs}`))
      }, this.timeoutMs)
      if (timer.unref) timer.unref()

      try {
        sub = relay.subscribe([filter], {
          eoseTimeout: this.timeoutMs,
          onevent: (ev) => {
            if (!ev || typeof ev.id !== 'string') return
            if (seenIds.has(ev.id)) return
            seenIds.add(ev.id)
            events.push(ev)
          },
          oneose: () => finish(),
          onclose: (reason) => {
            finish(new Error(`Nostr relay subscription closed: ${reason || 'unknown reason'}`))
          }
        })
      } catch (err) {
        finish(err)
      }
    })
  }
}
