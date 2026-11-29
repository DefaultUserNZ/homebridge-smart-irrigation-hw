/* eslint-env node */
// Shelly relay (Gen1: 1, 1PM, 2.5, Uni ... / Gen2+: Plus 1, Pro 4PM ...).
// Uses the device's own auto-off timer as a hardware failsafe.
import { BaseDriver, httpRequest, withRetry } from './base.js'

export class ShellyDriver extends BaseDriver {
  describe () { return 'Shelly ' + this.cfg.host + ' relay ' + (this.cfg.channel || 0) }

  async init () {
    if (!this.cfg.host) throw new Error('Shelly needs "host" (IP or hostname)')
    this.ch = Number(this.cfg.channel || 0)
    this.base = 'http://' + this.cfg.host
    this.auth = this.cfg.username ? { user: this.cfg.username, pass: this.cfg.password } : undefined
    try {
      const info = await httpRequest(this.base + '/shelly', { auth: this.auth })
      this.gen = info.gen || 1
      this.log('%s | Linked to Shelly %s (gen %s)', this.zoneName, info.model || info.type || info.app, this.gen)
      if (this.gen >= 2 && info.auth_en) this.log.warn('%s | Shelly gen2 auth (digest) is not supported - disable auth on the device or use the http type', this.zoneName)
    } catch (e) {
      this.gen = Number(this.cfg.generation || 1)
      this.log.warn('%s | Shelly not reachable yet (%s), assuming gen %s', this.zoneName, e.message, this.gen)
    }
    this._poll = setInterval(() => this._refresh().catch(() => {}), 30000)
    this._refresh().catch(() => {})
  }

  async _refresh () {
    if (this.gen >= 2) {
      const s = await httpRequest(this.base + '/rpc/Switch.GetStatus?id=' + this.ch)
      this._emitState(s.output)
    } else {
      const s = await httpRequest(this.base + '/relay/' + this.ch, { auth: this.auth })
      this._emitState(s.ison)
    }
  }

  async setOn (on, seconds) {
    const timer = on && seconds > 0 ? Math.ceil(seconds) + 60 : 0
    const url = this.gen >= 2
      ? this.base + '/rpc/Switch.Set?id=' + this.ch + '&on=' + on + (timer ? '&toggle_after=' + timer : '')
      : this.base + '/relay/' + this.ch + '?turn=' + (on ? 'on' : 'off') + (timer ? '&timer=' + timer : '')
    await withRetry(() => httpRequest(url, { auth: this.auth }))
    this._emitState(on)
  }

  async close () { clearInterval(this._poll) }
}
