/*
  Small HTTP error helper shared by controllers and adapters.

  Errors carry an HTTP status plus optional machine-readable 'code' and
  human-readable 'hint'. The error middleware serializes them to JSON.
*/

export function createHttpError (status, message, extra = {}) {
  const err = new Error(message)
  err.status = status
  // Explicit HTTP errors carry a message meant for the client (including
  // explanatory 502/503 responses), so mark them exposed.
  err.expose = true
  if (extra.code) err.code = extra.code
  if (extra.hint) err.hint = extra.hint
  if (extra.upstreamMessage) err.upstreamMessage = extra.upstreamMessage
  return err
}
