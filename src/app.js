/*
  Koa application factory.

  Dependencies (adapters and config) are injectable so tests can run the full
  HTTP surface with mock Nostr/chain adapters and no network or database.
*/

import Koa from 'koa'
import cors from '@koa/cors'
import logger from 'koa-logger'
import { koaBody } from 'koa-body'

import defaultConfig from '../config/index.js'
import Adapters from './adapters/index.js'
import RESTControllers from './controllers/index.js'
import errorMiddleware from './controllers/rest-api/middleware/error.js'
import notFoundMiddleware from './controllers/rest-api/middleware/not-found.js'

export function createApp (localConfig = {}) {
  const config = localConfig.config || defaultConfig
  const adapters = localConfig.adapters || new Adapters({ config })

  const app = new Koa()

  // Trust X-Forwarded-* from the local nginx reverse proxy (per-IP rate limit
  // and request logging).
  app.proxy = true

  if (config.env !== 'test') {
    app.use(logger())
  }

  // CORS: allow all origins for GETs and POSTs. Agents call from anywhere and
  // the service is stateless / unauthenticated.
  app.use(cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Accept']
  }))

  app.use(errorMiddleware())
  app.use(koaBody({
    json: true,
    urlencoded: false,
    text: false,
    multipart: false,
    jsonLimit: '1mb'
  }))

  const controllers = new RESTControllers({ adapters, config })
  controllers.attachRESTControllers(app)

  app.use(notFoundMiddleware())

  app.context.adapters = adapters
  app.context.controllers = controllers

  return app
}

export default createApp
