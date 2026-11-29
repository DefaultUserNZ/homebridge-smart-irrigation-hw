/* eslint-env node */
// Tasmota-flashed relay over its HTTP command API.
import { BaseDriver, httpRequest, withRetry } from './base.js'

export class TasmotaDriver extends BaseDriver {
  describe () { return 'Tasmota ' + this.cfg.host + ' Power' + (this.cfg.channel || 1) }

  async init () {
    if (!this.cfg.host) throw new Error('Tasmota needs "host"')
    this.ch = Number(this.cfg.channel || 1)
    this._poll = setInterval(() => this._cmd('Power' + this.ch).then(r => this._read(r)).catch(() => {}), 30000)
    try {
      this._read(await this._cmd('Power' + this.ch))
      this.log('%s | Linked to Tasmota %s', this.zoneName, this.cfg.host)
    } catch (e) { this.log.warn('%s | Tasmota not reachable yet: %s', this.zoneName, e.message) }
  }

  _cmd (c) {
    let url = 'http://' + this.cfg.host + '/cm?cmnd=' + encodeURIComponent(c)
    if (this.cfg.username) url += '&user=' + encodeURIComponent(this.cfg.username) + '&password=' + encodeURIComponent(this.cfg.password || '')
    return httpRequest(url)
  }

  _read (r) {
    const v = r['POWER' + this.ch] ?? (this.ch === 1 ? r.POWER : undefined)
    if (v !== undefined) this._emitState(v === 'ON')
  }

  async setOn (on) {
    this._read(await withRetry(() => this._cmd('Power' + this.ch + ' ' + (on ? 'On' : 'Off'))))
  }

  async close () { clearInterval(this._poll) }
}
