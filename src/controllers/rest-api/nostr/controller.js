/*
  REST controller for the /nostr endpoints.

  The service is transport-only: it validates event SHAPE, then relays the
  pre-signed event untouched. Content is opaque; no keys or decryption here.
*/

import { createHttpError } from '../../../lib/errors.js'
import {
  validateNostrEvent,
  validateHex64,
  parseSince,
  parseLimit
} from '../../../lib/validators.js'

class NostrController {
  constructor (localConfig = {}) {
    this.adapters = localConfig.adapters
    if (!this.adapters || !this.adapters.nostr) {
      throw new Error('Nostr adapter required when instantiating Nostr REST Controller.')
    }

    this.publishEvent = this.publishEvent.bind(this)
    this.listEvents = this.listEvents.bind(this)
    this.getEvent = this.getEvent.bind(this)
  }

  // POST /nostr/event  { event: <signed Nostr event> }
  async publishEvent (ctx) {
    const body = ctx.request.body && typeof ctx.request.body === 'object'
      ? ctx.request.body
      : {}
    const event = body.event

    const validationError = validateNostrEvent(event)
    if (validationError) {
      throw createHttpError(400, `Invalid Nostr event: ${validationError}`)
    }

    await this.adapters.nostr.publishEvent(event)

    ctx.status = 200
    ctx.body = { published: true }
  }

  // GET /nostr/events/:pubkey?since=&limit=
  async listEvents (ctx) {
    const pubkey = ctx.params.pubkey
    const pubkeyError = validateHex64(pubkey)
    if (pubkeyError) {
      throw createHttpError(400, `Invalid pubkey: ${pubkeyError}`)
    }

    const sinceResult = parseSince(ctx.query.since)
    if (sinceResult.error) {
      throw createHttpError(400, `Invalid query parameter: ${sinceResult.error}`)
    }

    const limitResult = parseLimit(ctx.query.limit)
    if (limitResult.error) {
      throw createHttpError(400, `Invalid query parameter: ${limitResult.error}`)
    }

    const events = await this.adapters.nostr.listEvents({
      pubkey: pubkey.toLowerCase(),
      since: sinceResult.value,
      limit: limitResult.value
    })

    ctx.status = 200
    ctx.body = Array.isArray(events) ? events : []
  }

  // GET /nostr/event/:id
  async getEvent (ctx) {
    const id = ctx.params.id
    const idError = validateHex64(id)
    if (idError) {
      throw createHttpError(400, `Invalid event id: ${idError}`)
    }

    const event = await this.adapters.nostr.getEvent(id.toLowerCase())
    if (!event) {
      throw createHttpError(404, `Nostr event not found: ${id.toLowerCase()}`)
    }

    ctx.status = 200
    ctx.body = event
  }
}

export default NostrController
