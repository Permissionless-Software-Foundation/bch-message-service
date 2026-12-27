/*
  Final middleware: turn unmatched routes into JSON 404s instead of Koa's
  default plain-text "Not Found".
*/

export default function notFoundMiddleware () {
  return async (ctx, next) => {
    await next()
    if (ctx.status === 404 && (ctx.body === undefined || ctx.body === null)) {
      ctx.status = 404
      ctx.body = {
        success: false,
        error: 'Not found'
      }
    }
  }
}
