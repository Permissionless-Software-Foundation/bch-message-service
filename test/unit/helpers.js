/*
  Shared test helpers: sample config, sample signed Nostr event, mock adapters.
*/

export const TEST_PUBKEY = '2'.repeat(64)
export const TEST_EVENT_ID = '1'.repeat(64)
export const TEST_TXID = 'a'.repeat(64)
export const TEST_SIG = '3'.repeat(128)
export const TEST_ADDRESS = 'bitcoincash:qrl2nlsaayk6ekxn80pq0ks32dya8xfclyktem2mqj'

export function makeEvent (overrides = {}) {
  return {
    id: TEST_EVENT_ID,
    pubkey: 'b'.repeat(64),
    created_at: 1700000000,
    kind: 1,
    tags: [['p', TEST_PUBKEY]],
    content: 'opaque-ciphertext-content',
    sig: TEST_SIG,
    ...overrides
  }
}

export function makeConfig (overrides = {}) {
  return {
    serviceName: 'bch-message-service',
    env: 'test',
    port: 0,
    bchRestUrl: 'https://bch.fullstack.cash',
    nostrRelayWs: 'wss://relay.example',
    nostrTimeoutMs: 50,
    chainTimeoutMs: 50,
    rateLimitWindowMs: 60000,
    rateLimitMax: 30,
    ...overrides
  }
}
