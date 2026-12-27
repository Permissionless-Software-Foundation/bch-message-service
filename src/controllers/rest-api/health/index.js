/*
  Router for the root health endpoint: GET /
*/

import Router from 'koa-router'
import HealthController from './controller.js'

class HealthRouter {
  constructor (localConfig = {}) {
    this.controller = localConfig.controller || new HealthController()
    this.router = new Router()
  }

  attach (app) {
    if (!app) {
      throw new Error('Must pass app object when attaching REST API controllers.')
    }

    this.router.get('/', this.controller.getStatus)

    app.use(this.router.routes())
    app.use(this.router.allowedMethods())
  }
}

export default HealthRouter
