/* eslint-env node */
// Zigbee valve / relay paired to a deCONZ / Phoscon gateway (ConBee, RaspBee).
import { BaseDriver, httpRequest, withRetry } from './base.js'

export class DeconzDriver extends BaseDriver {
  describe () { return 'deCONZ light/' + this.cfg.deviceId }

  async init () {
    if (!this.global.deconzHost || !this.global.deconzApiKey) throw new Error('deCONZ needs global "deconzHost" and "deconzApiKey"')
    if (!this.cfg.deviceId) throw new Error('deCONZ device needs "deviceId" (light id, e.g. 7)')
    this.url = 'http://' + this.global.deconzHost + '/api/' + this.global.deconzApiKey + '/lights/' + this.cfg.deviceId
    try {
      const info = await httpRequest(this.url)
      this.log('%s | Linked to deCONZ device %s (%s)', this.zoneName, info.name, info.modelid)
      this._emitState(info.state?.on)
    } catch (e) { this.log.warn('%s | deCONZ lookup failed: %s', this.zoneName, e.message) }
    this._poll = setInterval(() => {
      httpRequest(this.url).then(i => this._emitState(i.state?.on)).catch(() => {})
    }, 30000)
  }

  async setOn (on) {
    await withRetry(() => httpRequest(this.url + '/state', { method: 'PUT', body: { on } }))
  }

  async close () { clearInterval(this._poll) }
}
