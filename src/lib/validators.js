/*
  Pure input validators for the REST surface.

  Event content is treated as opaque: the service checks shape and field types
  only. It never decrypts, decodes, or inspects content, and it never sees keys.
*/

export const MAX_TX_HEX_LENGTH = 100 * 1024 // 100 KiB of hex characters
export const DEFAULT_EVENT_LIMIT = 50
export const MAX_EVENT_LIMIT = 500

const HEX64_RE = /^[0-9a-f]{64}$/i
const HEX128_RE = /^[0-9a-f]{128}$/i
const HEX_RE = /^[0-9a-f]+$/i
const ADDRESS_RE = /^[A-Za-z0-9:]+$/
const DIGITS_RE = /^\d+$/

export function isPlainObject (value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function validateHex64 (value) {
  if (typeof value !== 'string' || !HEX64_RE.test(value)) {
    return 'must be a 64-character hex string'
  }
  return null
}

// Validate a signed Nostr event object. Returns an error message string, or
// null when the event has the required shape.
export function validateNostrEvent (event) {
  if (!isPlainObject(event)) {
    return 'event must be a JSON object'
  }

  const requiredFields = ['id', 'pubkey', 'sig', 'created_at', 'kind', 'content']
  for (const field of requiredFields) {
    if (!Object.prototype.hasOwnProperty.call(event, field)) {
      return `event is missing required field: ${field}`
    }
  }

  if (typeof event.id !== 'string' || !HEX64_RE.test(event.id)) {
    return 'event.id must be a 64-character hex string'
  }
  if (typeof event.pubkey !== 'string' || !HEX64_RE.test(event.pubkey)) {
    return 'event.pubkey must be a 64-character hex string'
  }
  if (typeof event.sig !== 'string' || !HEX128_RE.test(event.sig)) {
    return 'event.sig must be a 128-character hex string'
  }
  if (typeof event.content !== 'string') {
    return 'event.content must be a string'
  }
  if (typeof event.created_at !== 'number' || !Number.isInteger(event.created_at) || event.created_at < 0) {
    return 'event.created_at must be a non-negative integer'
  }
  if (typeof event.kind !== 'number' || !Number.isInteger(event.kind) || event.kind < 0) {
    return 'event.kind must be a non-negative integer'
  }

  if (event.tags !== undefined) {
    if (!Array.isArray(event.tags)) {
      return 'event.tags must be an array'
    }
    for (const tag of event.tags) {
      if (!Array.isArray(tag) || !tag.every((part) => typeof part === 'string')) {
        return 'event.tags must be an array of string arrays'
      }
    }
  }

  return null
}

// Validate raw transaction hex: non-empty, even length, hex characters only,
// and bounded in size. Returns an error message string, or null when valid.
export function validateBroadcastHex (hex) {
  if (typeof hex !== 'string') {
    return 'hex must be a string'
  }
  if (hex.length === 0) {
    return 'hex must not be empty'
  }
  if (hex.length % 2 !== 0) {
    return 'hex must have an even number of characters'
  }
  if (!HEX_RE.test(hex)) {
    return 'hex must contain only hexadecimal characters'
  }
  if (hex.length > MAX_TX_HEX_LENGTH) {
    return `hex exceeds the maximum length of ${MAX_TX_HEX_LENGTH} characters`
  }
  return null
}

// Minimal address validation: non-empty, bounded, URL-safe address characters
// (cashaddr includes a prefix colon; legacy addresses are alphanumeric).
// Detailed address-format validation is left to the chain API.
export function validateAddress (address) {
  if (typeof address !== 'string' || !address.trim()) {
    return 'address is required'
  }
  const trimmed = address.trim()
  if (trimmed.length > 128) {
    return 'address is too long'
  }
  if (!ADDRESS_RE.test(trimmed)) {
    return 'address contains invalid characters'
  }
  return null
}

// Parse an optional 'since' query parameter (unix seconds). Returns
// { value, error }. value is undefined when absent.
export function parseSince (raw) {
  if (raw === undefined || raw === null || raw === '') {
    return { value: undefined, error: null }
  }
  if (Array.isArray(raw)) {
    return { value: undefined, error: 'since must be a single non-negative integer' }
  }
  const str = String(raw).trim()
  if (!DIGITS_RE.test(str)) {
    return { value: undefined, error: 'since must be a non-negative integer' }
  }
  const value = Number(str)
  if (!Number.isSafeInteger(value)) {
    return { value: undefined, error: 'since is out of range' }
  }
  return { value, error: null }
}

// Parse an optional 'limit' query parameter. Defaults to 50; values above 500
// are capped at 500. Returns { value, error }.
export function parseLimit (raw) {
  if (raw === undefined || raw === null || raw === '') {
    return { value: DEFAULT_EVENT_LIMIT, error: null }
  }
  if (Array.isArray(raw)) {
    return { value: undefined, error: 'limit must be a single positive integer' }
  }
  const str = String(raw).trim()
  if (!DIGITS_RE.test(str)) {
    return { value: undefined, error: 'limit must be a positive integer' }
  }
  const parsed = Number(str)
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return { value: undefined, error: 'limit must be a positive integer' }
  }
  return { value: Math.min(parsed, MAX_EVENT_LIMIT), error: null }
}
