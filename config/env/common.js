/*
  Environment-driven configuration common to all environments.

  All values are read from the environment with safe defaults, except
  NOSTR_RELAY_WS. There is intentionally NO hardcoded relay URL: if
  NOSTR_RELAY_WS is unset, relay endpoints return 503 with explanatory JSON and
  the server logs a startup warning.
*/

export const DEFAULT_PORT = 5010
export const DEFAULT_BCH_REST_URL = 'https://bch.fullstack.cash'
export const DEFAULT_NOSTR_TIMEOUT_MS = 15000
export const DEFAULT_CHAIN_TIMEOUT_MS = 20000
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60 * 1000
export const DEFAULT_RATE_LIMIT_MAX = 30

// Parse a positive integer from an env value, falling back to the default.
export function parsePositiveInt (value, defaultValue) {
  if (value === undefined || value === null || value === '') return defaultValue
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : defaultValue
}

// Normalize a base URL by trimming whitespace and trailing slashes.
export function normalizeBaseUrl (value, defaultValue) {
  if (value === undefined || value === null || !String(value).trim()) {
    return defaultValue
  }
  return String(value).trim().replace(/\/+$/, '')
}

// Build the config object from an environment object (defaults to process.env).
// Kept as a pure function so the env parsing can be unit tested without
// re-importing modules.
export function readEnvConfig (env = process.env) {
  const rawRelay = env.NOSTR_RELAY_WS === undefined || env.NOSTR_RELAY_WS === null
    ? ''
    : String(env.NOSTR_RELAY_WS).trim()

  return {
    serviceName: 'bch-message-service',
    port: parsePositiveInt(env.PORT, DEFAULT_PORT),
    bchRestUrl: normalizeBaseUrl(env.BCH_REST_URL, DEFAULT_BCH_REST_URL),
    // Required for relay endpoints. Deliberately undefined when unset/blank.
    nostrRelayWs: rawRelay || undefined,
    nostrTimeoutMs: parsePositiveInt(env.NOSTR_TIMEOUT_MS, DEFAULT_NOSTR_TIMEOUT_MS),
    chainTimeoutMs: parsePositiveInt(env.CHAIN_TIMEOUT_MS, DEFAULT_CHAIN_TIMEOUT_MS),
    rateLimitWindowMs: parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, DEFAULT_RATE_LIMIT_WINDOW_MS),
    rateLimitMax: parsePositiveInt(env.RATE_LIMIT_MAX, DEFAULT_RATE_LIMIT_MAX)
  }
}

export default readEnvConfig(process.env)
