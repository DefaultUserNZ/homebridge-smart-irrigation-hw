/* eslint-env node */
// Sonoff in DIY / LAN mode (port 8081 "zeroconf" API). Single- and
// multi-channel (4CHPRO etc. use `outlet` 0-3).
import { BaseDriver, httpRequest, withRetry } from './base.js'

export class SonoffDiyDriver extends BaseDriver {
  describe () { return 'Sonoff DIY ' + this.cfg.host + (this.multi ? ' outlet ' + this.outlet : '') }

  async init () {
    if (!this.cfg.host) throw new Error('Sonoff DIY needs "host"')
    this.base = 'http://' + this.cfg.host + ':' + (this.cfg.port || 8081) + '/zeroconf/'
    this.outlet = this.cfg.channel === undefined || this.cfg.channel === '' ? null : Number(this.cfg.channel)
    this.multi = this.outlet !== null
    this.deviceid = this.cfg.deviceId || ''
    try {
      const info = await httpRequest(this.base + 'info', { method: 'POST', body: { deviceid: this.deviceid, data: {} } })
      this.log('%s | Linked to Sonoff %s', this.zoneName, info?.data?.deviceid || this.cfg.host)
    } catch (e) { this.log.warn('%s | Sonoff not reachable yet: %s', this.zoneName, e.message) }
  }

  async setOn (on) {
    const sw = on ? 'on' : 'off'
    const req = () => this.multi
      ? httpRequest(this.base + 'switches', { method: 'POST', body: { deviceid: this.deviceid, data: { switches: [{ switch: sw, outlet: this.outlet }] } } })
      : httpRequest(this.base + 'switch', { method: 'POST', body: { deviceid: this.deviceid, data: { switch: sw } } })
    const r = await withRetry(req)
    if (r && r.error) throw new Error('Sonoff returned error ' + r.error)
    this._emitState(on)
  }
}
