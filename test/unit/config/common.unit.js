/*
  Unit tests for env parsing in config/env/common.js
*/

import { assert } from 'chai'
import {
  readEnvConfig,
  parsePositiveInt,
  normalizeBaseUrl,
  DEFAULT_PORT,
  DEFAULT_BCH_REST_URL,
  DEFAULT_NOSTR_TIMEOUT_MS,
  DEFAULT_CHAIN_TIMEOUT_MS,
  DEFAULT_RATE_LIMIT_WINDOW_MS,
  DEFAULT_RATE_LIMIT_MAX
} from '../../../config/env/common.js'

describe('#config-env', () => {
  describe('#readEnvConfig defaults', () => {
    it('should use safe defaults when env is empty', () => {
      const cfg = readEnvConfig({})

      assert.equal(cfg.serviceName, 'bch-message-service')
      assert.equal(cfg.port, DEFAULT_PORT)
      assert.equal(cfg.port, 5010)
      assert.equal(cfg.bchRestUrl, DEFAULT_BCH_REST_URL)
      assert.equal(cfg.bchRestUrl, 'https://bch.fullstack.cash')
      assert.equal(cfg.nostrRelayWs, undefined)
      assert.equal(cfg.nostrTimeoutMs, DEFAULT_NOSTR_TIMEOUT_MS)
      assert.equal(cfg.chainTimeoutMs, DEFAULT_CHAIN_TIMEOUT_MS)
      assert.equal(cfg.rateLimitWindowMs, DEFAULT_RATE_LIMIT_WINDOW_MS)
      assert.equal(cfg.rateLimitMax, DEFAULT_RATE_LIMIT_MAX)
      assert.equal(cfg.rateLimitMax, 30)
    })

    it('should leave NOSTR_RELAY_WS undefined when blank/whitespace', () => {
      assert.equal(readEnvConfig({ NOSTR_RELAY_WS: '' }).nostrRelayWs, undefined)
      assert.equal(readEnvConfig({ NOSTR_RELAY_WS: '   ' }).nostrRelayWs, undefined)
    })

    it('should honour custom env values', () => {
      const cfg = readEnvConfig({
        PORT: '6000',
        BCH_REST_URL: ' https://bch.example.com/ ',
        NOSTR_RELAY_WS: ' wss://relay.example ',
        NOSTR_TIMEOUT_MS: '2500',
        CHAIN_TIMEOUT_MS: '3000',
        RATE_LIMIT_WINDOW_MS: '120000',
        RATE_LIMIT_MAX: '10'
      })

      assert.equal(cfg.port, 6000)
      assert.equal(cfg.bchRestUrl, 'https://bch.example.com')
      assert.equal(cfg.nostrRelayWs, 'wss://relay.example')
      assert.equal(cfg.nostrTimeoutMs, 2500)
      assert.equal(cfg.chainTimeoutMs, 3000)
      assert.equal(cfg.rateLimitWindowMs, 120000)
      assert.equal(cfg.rateLimitMax, 10)
    })

    it('should fall back to defaults on invalid numeric values', () => {
      const cfg = readEnvConfig({
        PORT: 'abc',
        NOSTR_TIMEOUT_MS: '0',
        CHAIN_TIMEOUT_MS: '-5',
        RATE_LIMIT_WINDOW_MS: '1.5',
        RATE_LIMIT_MAX: 'NaN'
      })

      assert.equal(cfg.port, DEFAULT_PORT)
      assert.equal(cfg.nostrTimeoutMs, DEFAULT_NOSTR_TIMEOUT_MS)
      assert.equal(cfg.chainTimeoutMs, DEFAULT_CHAIN_TIMEOUT_MS)
      assert.equal(cfg.rateLimitWindowMs, DEFAULT_RATE_LIMIT_WINDOW_MS)
      assert.equal(cfg.rateLimitMax, DEFAULT_RATE_LIMIT_MAX)
    })

    it('should fall back to the default BCH_REST_URL when blank', () => {
      assert.equal(readEnvConfig({ BCH_REST_URL: '   ' }).bchRestUrl, DEFAULT_BCH_REST_URL)
    })
  })

  describe('#parsePositiveInt', () => {
    it('should parse positive integers and reject the rest', () => {
      assert.equal(parsePositiveInt('12', 5), 12)
      assert.equal(parsePositiveInt(12, 5), 12)
      assert.equal(parsePositiveInt('0', 5), 5)
      assert.equal(parsePositiveInt('-1', 5), 5)
      assert.equal(parsePositiveInt('1.2', 5), 5)
      assert.equal(parsePositiveInt('', 5), 5)
      assert.equal(parsePositiveInt(undefined, 5), 5)
      assert.equal(parsePositiveInt(null, 5), 5)
      assert.equal(parsePositiveInt('abc', 5), 5)
    })
  })

  describe('#normalizeBaseUrl', () => {
    it('should trim and strip trailing slashes', () => {
      assert.equal(normalizeBaseUrl('https://x.example///', 'fallback'), 'https://x.example')
      assert.equal(normalizeBaseUrl('  https://x.example  ', 'fallback'), 'https://x.example')
    })

    it('should return the default for blank values', () => {
      assert.equal(normalizeBaseUrl('', 'fallback'), 'fallback')
      assert.equal(normalizeBaseUrl('  ', 'fallback'), 'fallback')
      assert.equal(normalizeBaseUrl(undefined, 'fallback'), 'fallback')
      assert.equal(normalizeBaseUrl(null, 'fallback'), 'fallback')
    })
  })
})
