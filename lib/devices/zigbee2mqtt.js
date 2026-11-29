/* eslint-env node */
// Zigbee valve / relay paired to Zigbee2MQTT (e.g. Sonoff SWV, GiEX/Tuya
// TS0601 water valves, Aqara/Sonoff relays wired to a solenoid).
import { BaseDriver } from './base.js'
import { getMqtt } from '../mqtt-pool.js'

const knownBridges = new Map() // broker -> Promise(devices[])

export class Zigbee2MqttDriver extends BaseDriver {
  constructor (...a) {
    super(...a)
    this.base = (this.global.z2mBaseTopic || 'zigbee2mqtt').replace(/\/$/, '')
    this.id = this.cfg.deviceId
    this.prop = this.cfg.stateProperty || 'state'
    this.onValue = this.cfg.onValue ?? 'ON'
    this.offValue = this.cfg.offValue ?? 'OFF'
    this.available = null
  }

  describe () { return 'Zigbee2MQTT "' + this.id + '" (' + this.prop + ')' }

  async init () {
    if (!this.id) throw new Error('Zigbee2MQTT device needs "deviceId" (friendly name or IEEE address)')
    const url = this.global.mqttUrl || 'mqtt://localhost:1883'
    this.mq = await getMqtt(url, { username: this.global.mqttUser, password: this.global.mqttPass }, this.log)
    this.topic = this.base + '/' + this.id

    this.mq.subscribe(this.topic, (t, payload) => {
      try {
        const msg = JSON.parse(payload.toString())
        if (this.prop in msg) this._emitState(msg[this.prop] === this.onValue || msg[this.prop] === true)
      } catch {}
    })
    this.mq.subscribe(this.topic + '/availability', (t, payload) => {
      let s = payload.toString()
      try { s = JSON.parse(s).state } catch {}
      const ok = s === 'online'
      if (this.available !== ok) this.log[ok ? 'debug' : 'warn']('%s | Zigbee device %s is %s', this.zoneName, this.id, s)
      this.available = ok
    })

    await this.mq.waitConnected().catch(e => this.log.warn('%s | %s (will keep retrying)', this.zoneName, e.message))
    this._checkExists(url)
    this.mq.publish(this.topic + '/get', { [this.prop]: '' }).catch(() => {})
  }

  // Look the device up in the bridge's retained device list so a typo in
  // the config is reported along with the names that *are* available.
  _checkExists (url) {
    if (!knownBridges.has(url)) {
      knownBridges.set(url, new Promise(resolve => {
        const t = setTimeout(() => resolve(null), 8000)
        this.mq.subscribe(this.base + '/bridge/devices', (topic, payload) => {
          clearTimeout(t)
          try { resolve(JSON.parse(payload.toString())) } catch { resolve(null) }
        })
      }))
    }
    knownBridges.get(url).then(devices => {
      if (!devices) return
      const match = devices.find(d => d.friendly_name === this.id || d.ieee_address === this.id)
      if (!match) {
        const names = devices.filter(d => d.type !== 'Coordinator').map(d => d.friendly_name)
        this.log.warn('%s | Zigbee2MQTT has no device "%s". Available: %s', this.zoneName, this.id, names.join(', ') || '(none)')
      } else {
        this.log('%s | Linked to Zigbee device %s (%s %s)', this.zoneName, match.friendly_name,
          match.definition?.vendor || '', match.definition?.model || '')
      }
    })
  }

  async setOn (on, seconds) {
    const payload = { [this.prop]: on ? this.onValue : this.offValue }
    // on_time makes the device itself switch off - a hardware-side failsafe
    // if HOOBS crashes mid-run. Only some devices support it.
    if (on && this.cfg.useDeviceTimer && seconds > 0) payload.on_time = Math.ceil(seconds) + 60
    await this.mq.publish(this.topic + '/set', payload)
  }
}
