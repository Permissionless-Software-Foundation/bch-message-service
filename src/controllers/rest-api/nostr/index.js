/*
  Router for /nostr endpoints.
*/

import Router from 'koa-router'
import NostrController from './controller.js'

class NostrRouter {
  constructor (localConfig = {}) {
    this.adapters = localConfig.adapters
    if (!this.adapters) {
      throw new Error('Adapters required when instantiating Nostr REST Router.')
    }
    this.rateLimiter = localConfig.rateLimiter
    if (!this.rateLimiter) {
      throw new Error('Rate limiter middleware required when instantiating Nostr REST Router.')
    }

    this.controller = localConfig.controller || new NostrController({
      adapters: this.adapters
    })
    this.router = new Router({ prefix: '/nostr' })
  }

  attach (app) {
    if (!app) {
      throw new Error('Must pass app object when attaching REST API controllers.')
    }

    this.router.post('/event', this.rateLimiter, this.controller.publishEvent)
    this.router.get('/events/:pubkey', this.controller.listEvents)
    this.router.get('/event/:id', this.controller.getEvent)

    app.use(this.router.routes())
    app.use(this.router.allowedMethods())
  }
}

export default NostrRouter
