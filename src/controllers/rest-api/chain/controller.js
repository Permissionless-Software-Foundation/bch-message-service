/*
  REST controller for the /chain endpoints.

  Thin passthrough to the BCH REST API: address transaction history is returned
  raw, and pre-signed transaction hex is broadcast after local validation.
*/

import { createHttpError } from '../../../lib/errors.js'
import { validateAddress, validateBroadcastHex } from '../../../lib/validators.js'

class ChainController {
  constructor (localConfig = {}) {
    this.adapters = localConfig.adapters
    if (!this.adapters || !this.adapters.chain) {
      throw new Error('Chain adapter required when instantiating Chain REST Controller.')
    }

    this.getAddressTxs = this.getAddressTxs.bind(this)
    this.broadcastTx = this.broadcastTx.bind(this)
  }

  // GET /chain/address/:address/txs
  async getAddressTxs (ctx) {
    const address = ctx.params.address
    const addressError = validateAddress(address)
    if (addressError) {
      throw createHttpError(400, `Invalid address: ${addressError}`)
    }

    const data = await this.adapters.chain.getAddressTxs(address.trim())

    ctx.status = 200
    ctx.body = data === undefined ? null : data
  }

  // POST /chain/broadcast  { hex: <raw tx hex> }
  async broadcastTx (ctx) {
    const body = ctx.request.body && typeof ctx.request.body === 'object'
      ? ctx.request.body
      : {}
    const hex = body.hex

    const validationError = validateBroadcastHex(hex)
    if (validationError) {
      throw createHttpError(400, `Invalid transaction hex: ${validationError}`)
    }

    const txid = await this.adapters.chain.broadcastTx(hex)
    if (typeof txid !== 'string' || !txid.trim()) {
      throw createHttpError(502, 'Chain broadcast did not return a txid.')
    }

    ctx.status = 200
    ctx.body = { txid: txid.trim() }
  }
}

export default ChainController
