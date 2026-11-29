/* eslint-env node */
// Generic HTTP: any controller with on/off URLs (ESPHome web_server,
// OpenSprinkler, Rachio-style local bridges, Home Assistant webhooks ...).
import { BaseDriver, httpRequest, withRetry } from './base.js'

export class HttpDriver extends BaseDriver {
  describe () { return 'HTTP ' + (this.cfg.onUrl || '').replace(/\?.*/, '') }

  async init () {
    if (!this.cfg.onUrl || !this.cfg.offUrl) throw new Error('HTTP device needs "onUrl" and "offUrl"')
    this.method = (this.cfg.method || 'GET').toUpperCase()
    this.headers = this.cfg.headers || {}
    if (this.cfg.statusUrl) {
      this._poll = setInterval(() => this._refresh().catch(() => {}), (this.cfg.pollSeconds || 30) * 1000)
      this._refresh().catch(e => this.log.warn('%s | status check failed: %s', this.zoneName, e.message))
    }
  }

  async _refresh () {
    const r = await httpRequest(this.cfg.statusUrl, { headers: this.headers })
    const v = this.cfg.statusJsonPath ? String(this.cfg.statusJsonPath).split('.').reduce((o, k) => o?.[k], r) : r
    const onV = this.cfg.statusOnValue ?? true
    this._emitState(String(v).trim().toLowerCase() === String(onV).toLowerCase())
  }

  async setOn (on, seconds) {
    const tpl = s => s && String(s).replace(/\{seconds\}/g, Math.ceil(seconds || 0)).replace(/\{minutes\}/g, Math.ceil((seconds || 0) / 60))
    const url = tpl(on ? this.cfg.onUrl : this.cfg.offUrl)
    const body = tpl(on ? this.cfg.onBody : this.cfg.offBody)
    await withRetry(() => httpRequest(url, { method: this.method, headers: this.headers, body: body || undefined }))
    if (!this.cfg.statusUrl) this._emitState(on)
  }

  async close () { clearInterval(this._poll) }
}
