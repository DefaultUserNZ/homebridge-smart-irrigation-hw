/* eslint-env node */
// Generic MQTT relay (ESPHome, Tasmota-over-MQTT, OpenSprinkler bridges,
// anything you already drive through MQTT-Thing).
import { BaseDriver } from './base.js'
import { getMqtt } from '../mqtt-pool.js'

export class MqttDriver extends BaseDriver {
  describe () { return 'MQTT ' + this.cfg.commandTopic }

  async init () {
    if (!this.cfg.commandTopic) throw new Error('MQTT device needs "commandTopic"')
    this.onValue = this.cfg.onValue ?? 'ON'
    this.offValue = this.cfg.offValue ?? 'OFF'
    this.mq = await getMqtt(this.global.mqttUrl || 'mqtt://localhost:1883',
      { username: this.global.mqttUser, password: this.global.mqttPass }, this.log)
    if (this.cfg.stateTopic) {
      this.mq.subscribe(this.cfg.stateTopic, (t, payload) => {
        let v = payload.toString()
        if (this.cfg.stateJsonKey) { try { v = JSON.parse(v)[this.cfg.stateJsonKey] } catch {} }
        this._emitState(String(v) === String(this.onValue) || v === true)
      })
    }
    await this.mq.waitConnected().catch(e => this.log.warn('%s | %s (will keep retrying)', this.zoneName, e.message))
  }

  async setOn (on) {
    await this.mq.publish(this.cfg.commandTopic, String(on ? this.onValue : this.offValue))
  }
}
