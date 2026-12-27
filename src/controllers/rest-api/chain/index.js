/*
  Router for /chain endpoints.
*/

import Router from 'koa-router'
import ChainController from './controller.js'

class ChainRouter {
  constructor (localConfig = {}) {
    this.adapters = localConfig.adapters
    if (!this.adapters) {
      throw new Error('Adapters required when instantiating Chain REST Router.')
    }
    this.rateLimiter = localConfig.rateLimiter
    if (!this.rateLimiter) {
      throw new Error('Rate limiter middleware required when instantiating Chain REST Router.')
    }

    this.controller = localConfig.controller || new ChainController({
      adapters: this.adapters
    })
    this.router = new Router({ prefix: '/chain' })
  }

  attach (app) {
    if (!app) {
      throw new Error('Must pass app object when attaching REST API controllers.')
    }

    this.router.get('/address/:address/txs', this.controller.getAddressTxs)
    this.router.post('/broadcast', this.rateLimiter, this.controller.broadcastTx)

    app.use(this.router.routes())
    app.use(this.router.allowedMethods())
  }
}

export default ChainRouter
