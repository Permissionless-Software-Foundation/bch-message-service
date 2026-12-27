/*
  Health/landing endpoint controller.
*/

class HealthController {
  constructor () {
    this.getStatus = this.getStatus.bind(this)
  }

  getStatus (ctx) {
    ctx.status = 200
    ctx.body = {
      status: 'live',
      service: 'bch-message-service'
    }
  }
}

export default HealthController
