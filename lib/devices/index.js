/* eslint-env node */
// Device driver factory.
//
// Every driver implements the same small contract so the irrigation logic
// never needs to know what kind of hardware sits behind a zone:
//
//   await driver.init()                 connect / discover (may be slow, must not throw fatally)
//   await driver.setOn(on, seconds)     open (true) or close (false) the valve; seconds = planned run time
//   driver.onState(cb)                  optional: cb(boolean) when the device reports its real state
//   driver.describe()                   short human label for logs
//   await driver.close()                release sockets / connections

import { VirtualDriver } from './virtual.js'
import { Zigbee2MqttDriver } from './zigbee2mqtt.js'
import { DeconzDriver } from './deconz.js'
import { MqttDriver } from './mqtt.js'
import { ShellyDriver } from './shelly.js'
import { TasmotaDriver } from './tasmota.js'
import { SonoffDiyDriver } from './sonoff-diy.js'
import { TuyaDriver } from './tuya.js'
import { HttpDriver } from './http.js'
import { BleDriver } from './ble.js'

// type -> protocol -> driver class. `protocol` picks the concrete stack
// within a radio family so the config UI can offer "Zigbee / WiFi / Bluetooth"
// first and then the specific integration.
const REGISTRY = {
  virtual: { virtual: VirtualDriver },
  zigbee: { zigbee2mqtt: Zigbee2MqttDriver, deconz: DeconzDriver, tuya: TuyaDriver }, // tuya = Zigbee valve behind a Tuya gateway (needs cid)
  wifi: {
    tuya: TuyaDriver,
    shelly: ShellyDriver,
    tasmota: TasmotaDriver,
    'sonoff-diy': SonoffDiyDriver,
    mqtt: MqttDriver,
    http: HttpDriver
  },
  bluetooth: { gatt: BleDriver }
}

const DEFAULT_PROTOCOL = { virtual: 'virtual', zigbee: 'zigbee2mqtt', wifi: 'tuya', bluetooth: 'gatt' }

export function createDriver (zoneName, deviceCfg, globalCfg, log) {
  const cfg = deviceCfg || {}
  const type = cfg.type || 'virtual'
  const family = REGISTRY[type]
  if (!family) {
    log.warn('%s | Unknown device type "%s" - falling back to virtual valve', zoneName, type)
    return new VirtualDriver(zoneName, {}, globalCfg, log)
  }
  const protocol = cfg.protocol || DEFAULT_PROTOCOL[type]
  const Driver = family[protocol]
  if (!Driver) {
    log.warn('%s | Unknown %s protocol "%s" - falling back to virtual valve', zoneName, type, protocol)
    return new VirtualDriver(zoneName, {}, globalCfg, log)
  }
  const driver = new Driver(zoneName, cfg, globalCfg, log)
  // Tuya handles "invert" itself (it also has to hold reversed valves closed).
  return cfg.invert === true && Driver !== TuyaDriver ? new ReversedDriver(driver) : driver
}

// Flips commands and reported state for a valve that is wired/built reversed
// (device "off" = water flowing). HOOBS + HomeKit then show the real water state.
class ReversedDriver {
  constructor (inner) { this.inner = inner }
  describe () { return this.inner.describe() + ' (reversed)' }
  init () { return this.inner.init() }
  close () { return this.inner.close() }
  onState (cb) { this.inner.onState(on => cb(!on)) }
  setOn (on, seconds) { return this.inner.setOn(!on, on ? 0 : seconds) } // no device timer: it would open the water
}

export const SUPPORTED = Object.fromEntries(Object.entries(REGISTRY).map(([k, v]) => [k, Object.keys(v)]))
