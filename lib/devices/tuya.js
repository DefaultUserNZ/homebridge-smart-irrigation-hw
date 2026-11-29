/* eslint-env node */
// Tuya / Smart Life device controlled locally (LAN, no cloud) via tuyapi.
//
// Two shapes:
//  * WiFi valve/relay:  deviceId + localKey of the device itself.
//  * Zigbee valve paired to a Tuya Zigbee gateway (e.g. QT-06Z):
//      deviceId + localKey + host of the GATEWAY, and `cid` = the valve's
//      Zigbee node id. One TCP connection per gateway is shared by all
//      zones (Tuya gateways only accept one local client at a time).
//
// Get ids/keys/cid with `python -m tinytuya wizard` or `npx @tuyapi/cli wizard`.
// Find which DP is the switch with: node bin/discover.js tuya-dps ...
import { BaseDriver, optionalImport } from './base.js'

const links = new Map() // deviceId -> shared connection

class TuyaLink {
  constructor (TuyAPI, cfg, log) {
    this.log = log
    this.listeners = new Set()
    this.connected = false
    this.dev = new TuyAPI({
      id: cfg.deviceId,
      key: cfg.localKey,
      ip: cfg.host || undefined,
      version: cfg.tuyaVersion || '3.3',
      port: Number(cfg.tuyaPort) || 6668,
      // A gateway-level query would return the gateway's own DPs, not the valve's
      issueRefreshOnConnect: !cfg.cid,
      issueGetOnConnect: !cfg.cid
    })
    const fan = d => { for (const fn of this.listeners) fn(d) }
    this.dev.on('data', fan)
    this.dev.on('dp-refresh', fan)
    this.dev.on('error', e => log.debug('Tuya %s error: %s', cfg.deviceId, e.message))
    this.dev.on('connected', () => {
      this.connected = true
      for (const cb of this.onConnect) { try { cb() } catch {} }
    })
    // Keep trying until connected - also when the very FIRST connect fails
    // (gateway briefly off Wi-Fi at startup). Upstream of this fix, a failed
    // first connect was never retried, so a reversed valve went unguarded.
    this.onConnect = new Set()
    this.retry = delay => {
      if (this._closed) return
      clearTimeout(this._re)
      this._re = setTimeout(() => this.connect().then(
        () => log('Tuya %s reconnected', cfg.deviceId),
        e => { log.debug('Tuya %s reconnect failed: %s', cfg.deviceId, e.message); this.retry((Number(cfg.retrySeconds) || 30) * 1000) }), delay)
    }
    this.dev.on('disconnected', () => { this.connected = false; this.retry((Number(cfg.retrySeconds) || 10) * 1000) })
    this.fixedIp = !!cfg.host // blank host = find the device on the LAN by its id
    this.hasIp = this.fixedIp
    this.id = cfg.deviceId
  }

  async connect () {
    if (this.connected) return
    if (!this._connecting) {
      this._connecting = (async () => {
        if (!this.hasIp) {
          await this.dev.find({ timeout: 15 })
          this.hasIp = true
          if (this.dev.device.ip !== this._lastIp) this.log('Tuya %s found at %s', this.id, this.dev.device.ip)
          this._lastIp = this.dev.device.ip
        }
        try {
          await this.dev.connect()
        } catch (e) {
          // Address may have changed (DHCP): look it up again next time.
          if (!this.fixedIp) { this.hasIp = false; this.dev.device.ip = undefined }
          throw e
        }
        this.connected = true
      })().finally(() => { this._connecting = null })
    }
    return this._connecting
  }

  close () {
    this._closed = true
    clearTimeout(this._re)
    try { this.dev.removeAllListeners('disconnected'); this.dev.disconnect() } catch {}
  }
}

export class TuyaDriver extends BaseDriver {
  describe () {
    return 'Tuya ' + (this.cfg.cid ? 'gateway ' + this.cfg.deviceId + ' sub-device ' + this.cfg.cid : this.cfg.deviceId) + ' dp ' + (this.cfg.dp || 1) + (this.cfg.invert === true ? ' (reversed)' : '')
  }

  async init () {
    if (!this.cfg.deviceId || !this.cfg.localKey) {
      throw new Error('Tuya needs "deviceId" and "localKey"' + (this.cfg.cid ? ' of the Zigbee gateway' : ''))
    }
    const TuyAPI = await optionalImport('tuyapi')
    this.dp = String(this.cfg.dp || 1)
    this.cid = this.cfg.cid || null
    this._waiters = new Set()
    this.deviceState = undefined
    this.invert = this.cfg.invert === true
    // Reversed valve: assume "closed" is wanted until told otherwise, so a
    // valve found open at startup (e.g. after a HOOBS restart) gets closed.
    this.desired = this.invert ? false : undefined
    if (this.invert) this.log('%s | Reversed valve: device "on" = water OFF; will hold it closed', this.zoneName)
    if (!links.has(this.cfg.deviceId)) links.set(this.cfg.deviceId, new TuyaLink(TuyAPI, this.cfg, this.log))
    this.link = links.get(this.cfg.deviceId)
    this._onData = d => this._onDps(d)
    this.link.listeners.add(this._onData)
    // Every (re)connect: ask the valve for its state (a reversed valve that
    // opened while we were offline is then closed again by _holdClosed).
    this._onConnect = () => setTimeout(() => this._query(), 500)
    this.link.onConnect.add(this._onConnect)
    try {
      await this.link.connect()
      this.log('%s | Linked to Tuya %s', this.zoneName, this.cid ? 'gateway ' + this.cfg.deviceId + ', Zigbee sub-device ' + this.cid : 'device ' + this.cfg.deviceId)
      this._query()
    } catch (e) {
      this.log.warn('%s | Tuya not reachable yet (%s), retrying every 30 s', this.zoneName, e.message)
      this.link.retry((Number(this.cfg.retrySeconds) || 15) * 1000)
    }
    // Battery Zigbee valves only report on change; poll the gateway now and then.
    if (this.cid) this._poll = setInterval(() => this._query(), 5 * 60000)
  }

  _query () {
    if (!this.link.connected) return
    this.link.dev.get(this.cid ? { cid: this.cid, schema: true } : { schema: true })
      .then(d => this._onDps(d)).catch(() => {})
  }

  _onDps (d) {
    if (!d || typeof d !== 'object') return
    const body = d.data && d.data.dps ? d.data : d // 3.4/3.5 wrap the payload in `data`
    // Sub-device reports from a gateway always carry the node's cid; anything
    // else is the gateway itself or another device on it.
    if (this.cid && body.cid !== this.cid) return
    if (body.dps && this.dp in body.dps) {
      // deviceState = is WATER FLOWING, per the valve (flipped when reversed)
      this.deviceState = this.invert ? !body.dps[this.dp] : !!body.dps[this.dp]
      for (const w of this._waiters) w(this.deviceState)
      this._emitState(this.deviceState)
      if (this.invert) this._holdClosed()
    }
  }

  // Reversed valves: the device's "run" is what keeps water OFF, and that run
  // ends on its own timer (or a button press) - which opens the water. If the
  // plugin wants it closed and it reports open, close it again straight away.
  _holdClosed () {
    if (this.desired !== false || this.deviceState !== true || this._closing) return
    if (Date.now() - (this._lastReclose || 0) < 20000) return
    this._lastReclose = Date.now()
    this.log.warn('%s | Reversed valve opened by itself (run timer ended or button) - closing it again', this.zoneName)
    this._closing = true
    this.setOn(false, 0, true).catch(e => this.log.error('%s | Could not re-close valve: %s', this.zoneName, e.message))
      .finally(() => { this._closing = false })
  }

  // Resolve true once the valve reports `want`, false after `ms`.
  _waitFor (want, ms) {
    if (this.deviceState === want) return Promise.resolve(true)
    return new Promise(resolve => {
      const done = ok => { clearTimeout(t); this._waiters.delete(fn); resolve(ok) }
      const fn = s => { if (s === want) done(true) }
      const t = setTimeout(() => done(false), ms)
      this._waiters.add(fn)
    })
  }

  // Trust only what the valve confirms. Sleepy Zigbee valves apply commands
  // late and can mis-order a burst of them; an unconfirmed "on" used to leave
  // HomeKit showing Running over a closed valve (and the next "off" opened it).
  async setOn (on, seconds, internal) {
    if (!internal) this.desired = on
    await this.link.connect()
    const send = data => {
      const opts = { multiple: true, data }
      if (this.cid) { opts.cid = this.cid; opts.shouldWaitForResponse = false }
      return this.link.dev.set(opts)
    }
    if (this.deviceState === on) { this._emitState(on); return } // already there: send nothing
    const raw = this.invert ? !on : on // value for the device's switch DP
    // Run length on the device (QT-06Z: DP 104, minutes) - it also CAPS every
    // device "run", so set it before starting, separately, never mid-run.
    //  normal:   run = water on  -> planned time + 1 min (hardware failsafe)
    //  reversed: run = water OFF -> as long as possible (re-closed when it ends);
    //            no hardware failsafe exists for the open state.
    const devRunning = this.deviceState === undefined ? undefined : (this.invert ? !this.deviceState : this.deviceState)
    if (raw && this.cfg.countdownDp && devRunning !== true) {
      const scale = Number(this.cfg.countdownScale || 1)
      const value = this.invert
        ? Number(this.cfg.invertHoldMinutes || 60) * 60 / scale
        : (seconds > 0 ? Math.ceil((Math.ceil(seconds) + 60) / scale) : 0)
      if (value > 0) {
        await send({ [String(this.cfg.countdownDp)]: Math.ceil(value) })
        if (this.cid) await new Promise(resolve => setTimeout(resolve, 1500))
      }
    }
    const wait = this.cid ? Number(this.cfg.confirmSeconds || 15) * 1000 : 5000
    await send({ [this.dp]: raw })
    if (await this._waitFor(on, wait)) return
    this._query() // maybe the report was missed
    if (await this._waitFor(on, Math.min(5000, wait))) return
    this.log.warn('%s | Valve did not confirm %s, sending again', this.zoneName, on ? 'ON' : 'OFF')
    await send({ [this.dp]: raw })
    if (await this._waitFor(on, wait)) return
    // Show HomeKit the truth rather than what we asked for.
    if (this.deviceState !== undefined) this._forceState(this.deviceState)
    throw new Error('valve did not confirm ' + (on ? 'ON' : 'OFF') + ' (it reports ' + (this.deviceState === undefined ? 'nothing' : this.deviceState ? 'ON' : 'OFF') + ')')
  }

  async close () {
    this.desired = undefined
    clearInterval(this._poll)
    if (!this.link) return
    this.link.listeners.delete(this._onData)
    this.link.onConnect.delete(this._onConnect)
    if (this.link.listeners.size === 0) { this.link.close(); links.delete(this.cfg.deviceId) }
  }
}
