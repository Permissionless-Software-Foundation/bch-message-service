/*
  Unit tests for pure validators.
*/

import { assert } from 'chai'
import {
  isPlainObject,
  validateHex64,
  validateNostrEvent,
  validateBroadcastHex,
  validateAddress,
  parseSince,
  parseLimit,
  MAX_TX_HEX_LENGTH,
  DEFAULT_EVENT_LIMIT,
  MAX_EVENT_LIMIT
} from '../../../src/lib/validators.js'
import { makeEvent, TEST_PUBKEY, TEST_EVENT_ID } from '../helpers.js'

describe('#validators', () => {
  describe('#isPlainObject', () => {
    it('should accept plain objects only', () => {
      assert.equal(isPlainObject({}), true)
      assert.equal(isPlainObject([]), false)
      assert.equal(isPlainObject(null), false)
      assert.equal(isPlainObject('x'), false)
      assert.equal(isPlainObject(undefined), false)
    })
  })

  describe('#validateHex64', () => {
    it('should accept 64-char hex strings', () => {
      assert.equal(validateHex64(TEST_PUBKEY), null)
      assert.equal(validateHex64(TEST_EVENT_ID.toUpperCase()), null)
    })

    it('should reject non-strings and bad lengths/characters', () => {
      assert.include(validateHex64(undefined), '64-character hex')
      assert.include(validateHex64(123), '64-character hex')
      assert.include(validateHex64('abc'), '64-character hex')
      assert.include(validateHex64('z'.repeat(64)), '64-character hex')
      assert.include(validateHex64('a'.repeat(63)), '64-character hex')
    })
  })

  describe('#validateNostrEvent', () => {
    it('should accept a valid signed event and ignore extra fields', () => {
      const event = makeEvent({ extra: 'ignored' })
      assert.equal(validateNostrEvent(event), null)
    })

    it('should accept empty content and missing tags', () => {
      assert.equal(validateNostrEvent(makeEvent({ content: '' })), null)
      const event = makeEvent()
      delete event.tags
      assert.equal(validateNostrEvent(event), null)
    })

    it('should treat content as opaque (any string accepted)', () => {
      const content = JSON.stringify({ nested: '☃️', message: '# not a tag' })
      assert.equal(validateNostrEvent(makeEvent({ content })), null)
    })

    it('should reject non-objects', () => {
      assert.include(validateNostrEvent(null), 'JSON object')
      assert.include(validateNostrEvent([]), 'JSON object')
      assert.include(validateNostrEvent('event'), 'JSON object')
      assert.include(validateNostrEvent(undefined), 'JSON object')
    })

    it('should reject each missing required field', () => {
      const required = ['id', 'pubkey', 'sig', 'created_at', 'kind', 'content']
      for (const field of required) {
        const event = makeEvent()
        delete event[field]
        const err = validateNostrEvent(event)
        assert.isString(err, field)
        assert.include(err, `missing required field: ${field}`)
      }
    })

    it('should reject invalid id/pubkey/sig formats', () => {
      assert.include(validateNostrEvent(makeEvent({ id: 'bad' })), 'event.id')
      assert.include(validateNostrEvent(makeEvent({ id: 123 })), 'event.id')
      assert.include(validateNostrEvent(makeEvent({ pubkey: 'z'.repeat(64) })), 'event.pubkey')
      assert.include(validateNostrEvent(makeEvent({ pubkey: 123 })), 'event.pubkey')
      assert.include(validateNostrEvent(makeEvent({ sig: 'a'.repeat(64) })), 'event.sig')
      assert.include(validateNostrEvent(makeEvent({ sig: 123 })), 'event.sig')
    })

    it('should reject non-string content', () => {
      assert.include(validateNostrEvent(makeEvent({ content: 123 })), 'event.content')
      assert.include(validateNostrEvent(makeEvent({ content: null })), 'event.content')
      assert.include(validateNostrEvent(makeEvent({ content: ['x'] })), 'event.content')
    })

    it('should reject non-integer/non-numeric created_at and kind', () => {
      assert.include(validateNostrEvent(makeEvent({ created_at: '1700000000' })), 'event.created_at')
      assert.include(validateNostrEvent(makeEvent({ created_at: 1.5 })), 'event.created_at')
      assert.include(validateNostrEvent(makeEvent({ created_at: -1 })), 'event.created_at')
      assert.include(validateNostrEvent(makeEvent({ kind: '1' })), 'event.kind')
      assert.include(validateNostrEvent(makeEvent({ kind: 1.5 })), 'event.kind')
      assert.include(validateNostrEvent(makeEvent({ kind: -1 })), 'event.kind')
    })

    it('should reject malformed tags', () => {
      assert.include(validateNostrEvent(makeEvent({ tags: 'nope' })), 'event.tags')
      assert.include(validateNostrEvent(makeEvent({ tags: ['p', TEST_PUBKEY] })), 'event.tags')
      assert.include(validateNostrEvent(makeEvent({ tags: [['p', 123]] })), 'event.tags')
    })
  })

  describe('#validateBroadcastHex', () => {
    it('should accept valid even-length hex', () => {
      assert.equal(validateBroadcastHex('0100abcd'), null)
      assert.equal(validateBroadcastHex('AABBCC'), null)
      assert.equal(validateBroadcastHex('00'.repeat(MAX_TX_HEX_LENGTH / 2)), null)
    })

    it('should reject non-strings, empty, odd-length, non-hex, and oversized input', () => {
      assert.include(validateBroadcastHex(undefined), 'must be a string')
      assert.include(validateBroadcastHex(123), 'must be a string')
      assert.include(validateBroadcastHex(''), 'must not be empty')
      assert.include(validateBroadcastHex('abc'), 'even number')
      assert.include(validateBroadcastHex('zz'), 'hexadecimal')
      assert.include(validateBroadcastHex('01 02'), 'even number')
      assert.include(validateBroadcastHex('01 02 '), 'hexadecimal')
      assert.include(validateBroadcastHex('00'.repeat((MAX_TX_HEX_LENGTH / 2) + 1)), 'maximum length')
    })
  })

  describe('#validateAddress', () => {
    it('should accept cashaddr and legacy-looking addresses', () => {
      assert.equal(validateAddress('bitcoincash:qrl2nlsaayk6ekxn80pq0ks32dya8xfclyktem2mqj'), null)
      assert.equal(validateAddress('1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2'), null)
      assert.equal(validateAddress('  bitcoincash:qr123  '), null)
    })

    it('should reject blanks, overlong, and invalid characters', () => {
      assert.include(validateAddress(''), 'required')
      assert.include(validateAddress('   '), 'required')
      assert.include(validateAddress(undefined), 'required')
      assert.include(validateAddress(123), 'required')
      assert.include(validateAddress('a'.repeat(129)), 'too long')
      assert.include(validateAddress('bad address'), 'invalid characters')
      assert.include(validateAddress('bad/address'), 'invalid characters')
    })
  })

  describe('#parseSince', () => {
    it('should treat absent/empty as undefined', () => {
      assert.deepEqual(parseSince(undefined), { value: undefined, error: null })
      assert.deepEqual(parseSince(null), { value: undefined, error: null })
      assert.deepEqual(parseSince(''), { value: undefined, error: null })
    })

    it('should parse non-negative integers', () => {
      assert.deepEqual(parseSince('0'), { value: 0, error: null })
      assert.deepEqual(parseSince('1700000000'), { value: 1700000000, error: null })
      assert.deepEqual(parseSince(' 123 '), { value: 123, error: null })
    })

    it('should reject invalid values', () => {
      assert.isString(parseSince('abc').error)
      assert.isString(parseSince('-1').error)
      assert.isString(parseSince('1.5').error)
      assert.isString(parseSince(['1', '2']).error)
      assert.isString(parseSince('999999999999999999999999').error)
    })
  })

  describe('#parseLimit', () => {
    it('should default to 50 when absent/empty', () => {
      assert.deepEqual(parseLimit(undefined), { value: DEFAULT_EVENT_LIMIT, error: null })
      assert.deepEqual(parseLimit(null), { value: DEFAULT_EVENT_LIMIT, error: null })
      assert.deepEqual(parseLimit(''), { value: DEFAULT_EVENT_LIMIT, error: null })
    })

    it('should parse positive integers and cap at MAX_EVENT_LIMIT', () => {
      assert.deepEqual(parseLimit('1'), { value: 1, error: null })
      assert.deepEqual(parseLimit('25'), { value: 25, error: null })
      assert.deepEqual(parseLimit('1000'), { value: MAX_EVENT_LIMIT, error: null })
    })

    it('should reject invalid values', () => {
      assert.isString(parseLimit('0').error)
      assert.isString(parseLimit('-1').error)
      assert.isString(parseLimit('abc').error)
      assert.isString(parseLimit('1.5').error)
      assert.isString(parseLimit(['1']).error)
    })
  })
})
