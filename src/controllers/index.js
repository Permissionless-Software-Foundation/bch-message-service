/*
  REST controller container. Loads dependencies, creates the rate limiter and
  attaches all REST routers to the Koa app.
*/

import HealthRouter from './rest-api/health/index.js'
import NostrRouter from './rest-api/nostr/index.js'
import ChainRouter from './rest-api/chain/index.js'
import { createRateLimiter } from './rest-api/middleware/rate-limit.js'

class RESTControllers {
  constructor (localConfig = {}) {
    this.adapters = localConfig.adapters
    if (!this.adapters) {
      throw new Error('Instance of Adapters required when instantiating REST Controllers.')
    }
    this.config = localConfig.config
    if (!this.config) {
      throw new Error('Instance of config required when instantiating REST Controllers.')
    }

    // One shared per-IP limiter for both POST endpoints (30/min default).
    this.rateLimiter = localConfig.rateLimiter || createRateLimiter({
      windowMs: this.config.rateLimitWindowMs,
      max: this.config.rateLimitMax
    })

    this.attachRESTControllers = this.attachRESTControllers.bind(this)
  }

  attachRESTControllers (app) {
    const dependencies = {
      adapters: this.adapters,
      rateLimiter: this.rateLimiter
    }

    const healthRouter = new HealthRouter(dependencies)
    healthRouter.attach(app)

    const nostrRouter = new NostrRouter(dependencies)
    nostrRouter.attach(app)

    const chainRouter = new ChainRouter(dependencies)
    chainRouter.attach(app)
  }
}

export default RESTControllers
