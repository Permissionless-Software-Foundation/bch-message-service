/*
  Service configuration.

  Values come from environment variables (see .env.example). The service is
  stateless and holds no keys, wallets, mnemonics, or payment credentials.
*/

import common from './env/common.js'

const env = process.env.SVC_ENV || 'development'

export default Object.assign({}, common, { env })
