/*
  Error-handling middleware: serializes thrown errors to consistent JSON.

  Success endpoints return their documented payloads; errors always return:
    { success: false, error: '<message>', code?, hint? }
*/

export default function errorMiddleware () {
  return async (ctx, next) => {
    try {
      await next()
    } catch (err) {
      const status = err.status || err.statusCode || 500
      ctx.status = status
      ctx.body = {
        success: false,
        error: err.message || 'Internal Server Error'
      }
      if (err.code) ctx.body.code = err.code
      if (err.hint) ctx.body.hint = err.hint
      if (err.upstreamMessage) ctx.body.upstreamMessage = err.upstreamMessage

      if (status >= 500 && !err.expose) {
        console.error('Unhandled error: ', err)
      }
    }
  }
}
