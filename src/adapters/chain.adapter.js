/*
  BCH chain data adapter.

  Thin passthrough to the BCH REST API (psf-bch-api v6) configured with
  BCH_REST_URL (default https://bch.fullstack.cash). Endpoint shapes verified
  against the live API on 2026-12-27:

    GET  /v6/fulcrum/transactions/:address  -> raw address transaction history
    POST /v6/fulcrum/tx/broadcast {txHex}   -> { success, txid } or error

  Note: the handoff plan named `/v6/address/transactions/:address` and
  `/v6/tx/broadcast` with `{hex}`. Those paths return 404 on the default API;
  the actual working routes above are used instead. The public surface of this
  service still accepts `{hex}` and returns `{txid}` per the spec.

  The axios client is injectable via `localConfig.axios` so unit tests can mock
  upstream responses without network access.
*/

import axiosLib from 'axios'
import { DEFAULT_BCH_REST_URL, DEFAULT_CHAIN_TIMEOUT_MS } from '../../config/env/common.js'
import { createHttpError } from '../lib/errors.js'

function extractTxid (data) {
  if (typeof data === 'string') {
    const trimmed = data.trim()
    return trimmed || null
  }
  if (!data || typeof data !== 'object') return null

  const candidates = ['txid', 'txId', 'tx_hash', 'hash', 'result']
  for (const key of candidates) {
    const value = data[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (value && typeof value === 'object') {
      for (const nestedKey of ['txid', 'txId', 'tx_hash', 'hash']) {
        const nested = value[nestedKey]
        if (typeof nested === 'string' && nested.trim()) return nested.trim()
      }
    }
  }
  return null
}

const ERROR_MESSAGE_KEYS = ['error', 'message', 'msg', 'reason', 'detail', 'description']
const MAX_UPSTREAM_MESSAGE_LENGTH = 500

// Extract a human-readable rejection reason from an upstream payload. Upstream
// shapes vary (psf-bch-api and Fulcrum wrappers), so probe common fields and
// nested objects defensively. Never includes request config or headers.
function extractUpstreamMessage (data, depth = 0) {
  if (depth > 3) return null

  if (typeof data === 'string') {
    const trimmed = data.trim()
    if (!trimmed) return null
    // Some upstreams return a JSON-encoded error body as a string.
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed)
        const nested = extractUpstreamMessage(parsed, depth + 1)
        if (nested) return nested
      } catch (_) {
        // Not JSON; fall through and use the raw string.
      }
    }
    return trimmed.slice(0, MAX_UPSTREAM_MESSAGE_LENGTH)
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) return null

  for (const key of ERROR_MESSAGE_KEYS) {
    const value = data[key]
    if (typeof value === 'string' && value.trim()) {
      return value.trim().slice(0, MAX_UPSTREAM_MESSAGE_LENGTH)
    }
    if (value && typeof value === 'object') {
      const nested = extractUpstreamMessage(value, depth + 1)
      if (nested) return nested
    }
  }

  if (data.data && typeof data.data === 'object') {
    return extractUpstreamMessage(data.data, depth + 1)
  }

  return null
}

function extractErrorMessage (err) {
  const response = err && err.response
  if (!response) return err && err.message ? err.message : 'unknown error'

  const upstream = extractUpstreamMessage(response.data)
  if (upstream) return upstream
  if (err && err.message) return err.message
  return `HTTP ${response?.status}`
}

export default class ChainAdapter {
  constructor (localConfig = {}) {
    if (!localConfig.config) {
      throw new Error('config object required when instantiating ChainAdapter.')
    }
    this.config = localConfig.config
    this.bchRestUrl = String(this.config.bchRestUrl || DEFAULT_BCH_REST_URL).trim().replace(/\/+$/, '')
    this.timeoutMs = this.config.chainTimeoutMs || DEFAULT_CHAIN_TIMEOUT_MS
    this.axios = localConfig.axios || axiosLib
  }

  // Fetch raw address transaction history from the BCH REST API.
  async getAddressTxs (address) {
    const url = `${this.bchRestUrl}/v6/fulcrum/transactions/${encodeURIComponent(address)}`
    try {
      const res = await this.axios.get(url, { timeout: this.timeoutMs })
      return res ? res.data : undefined
    } catch (err) {
      throw this._normalizeError(err, 'address transactions lookup')
    }
  }

  // Broadcast a pre-signed transaction hex. Returns the txid string.
  async broadcastTx (hex) {
    const url = `${this.bchRestUrl}/v6/fulcrum/tx/broadcast`
    try {
      const res = await this.axios.post(url, { txHex: hex }, { timeout: this.timeoutMs })
      const data = res ? res.data : undefined

      if (data && typeof data === 'object' && data.success === false) {
        const upstreamMessage = extractUpstreamMessage(data)
        const detail = upstreamMessage || extractErrorMessage({ response: { data } })
        const extra = { code: 'UPSTREAM_ERROR' }
        if (upstreamMessage) extra.upstreamMessage = upstreamMessage
        throw createHttpError(
          400,
          `BCH REST API transaction broadcast failed: ${detail}`,
          extra
        )
      }

      const txid = extractTxid(data)
      if (!txid) {
        throw createHttpError(502, 'Chain API broadcast response did not include a txid.')
      }
      return txid
    } catch (err) {
      // Axios 1.x errors carry their own `.status` (e.g. 400 on upstream
      // rejection). Only re-throw non-axios errors that were already decorated
      // with an HTTP status here; raw axios errors must be normalized so the
      // upstream reject reason in err.response.data is extracted.
      if (!err.isAxiosError && err.status) throw err
      throw this._normalizeError(err, 'transaction broadcast')
    }
  }

  // Convert an axios failure into an HTTP error with a useful status.
  // Upstream 4xx errors (e.g. rejected tx) keep their status; transport and
  // upstream 5xx failures become 502 Bad Gateway.
  _normalizeError (err, action) {
    const response = err && err.response
    if (response) {
      const status = response.status >= 400 && response.status < 500 ? response.status : 502
      const upstreamMessage = extractUpstreamMessage(response.data)
      const detail = upstreamMessage || extractErrorMessage(err)
      const extra = { code: 'UPSTREAM_ERROR' }
      if (upstreamMessage) extra.upstreamMessage = upstreamMessage
      return createHttpError(
        status,
        `BCH REST API ${action} failed: ${detail}`,
        extra
      )
    }
    return createHttpError(
      502,
      `BCH REST API ${action} failed: ${err && err.message ? err.message : 'unknown error'}`,
      { code: 'UPSTREAM_ERROR' }
    )
  }
}
