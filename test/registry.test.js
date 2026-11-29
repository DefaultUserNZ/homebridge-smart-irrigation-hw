/* eslint-env node */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveZoneDevice, duplicateDeviceUse } from '../lib/registry.js'

const config = {
  gateways: [
    { name: 'Tuya Zigbee Gateway', type: 'tuya', deviceId: 'gw1', localKey: 'k1', tuyaVersion: '3.3' },
    { name: 'Z2M', type: 'zigbee2mqtt', mqttUrl: 'mqtt://10.0.0.5:1883' }
  ],
  devices: [
    { name: 'Orchard Valve', gateway: 'Tuya Zigbee Gateway', cid: 'aaa', dp: 2, countdownDp: 104, countdownScale: 60, invert: true },
    { name: 'Front Valve', gateway: 'tuya zigbee gateway', cid: 'bbb', dp: 2, countdownDp: 104, countdownScale: 60 },
    { name: 'Hedge', gateway: 'Z2M', deviceId: 'Hedge Valve' },
    { name: 'Garage Shelly', type: 'wifi', protocol: 'shelly', host: '1.2.3.4' }
  ]
}
const warns = []
const w = m => warns.push(m)

test('device on a Tuya gateway inherits the gateway connection', () => {
  const r = resolveZoneDevice({ zoneName: 'Orchard', deviceName: 'Orchard Valve' }, config, {}, w)
  assert.deepEqual(r.device, { type: 'zigbee', protocol: 'tuya', deviceId: 'gw1', localKey: 'k1', tuyaVersion: '3.3', cid: 'aaa', dp: 2, countdownDp: 104, countdownScale: 60, invert: true })
  assert.equal(r.label, 'Orchard Valve via Tuya Zigbee Gateway')
})

test('second valve on the same gateway: same connection details, own cid; names are case-insensitive', () => {
  const a = resolveZoneDevice({ zoneName: 'Orchard', deviceName: 'Orchard Valve' }, config, {}, w).device
  const b = resolveZoneDevice({ zoneName: 'Front', deviceName: 'front valve' }, config, {}, w).device
  assert.equal(a.deviceId, b.deviceId)
  assert.notEqual(a.cid, b.cid)
})

test('Zigbee2MQTT gateway supplies the broker; device keeps its friendly name', () => {
  const r = resolveZoneDevice({ zoneName: 'Hedge', deviceName: 'Hedge' }, config, { mqttUrl: 'mqtt://default' }, w)
  assert.equal(r.device.protocol, 'zigbee2mqtt')
  assert.equal(r.device.deviceId, 'Hedge Valve')
  assert.equal(r.globals.mqttUrl, 'mqtt://10.0.0.5:1883')
})

test('stand-alone device and HomeKit-only zone', () => {
  assert.equal(resolveZoneDevice({ zoneName: 'G', deviceName: 'Garage Shelly' }, config, {}, w).device.protocol, 'shelly')
  assert.equal(resolveZoneDevice({ zoneName: 'Front' }, config, {}, w).device, undefined)
})

test('unknown device / gateway names warn and fall back to HomeKit-only', () => {
  warns.length = 0
  assert.equal(resolveZoneDevice({ zoneName: 'X', deviceName: 'Nope' }, config, {}, w).device, undefined)
  assert.match(warns[0], /not in Devices\. Known: "Orchard Valve", "Front Valve"/)
  const bad = { ...config, devices: [{ name: 'V', gateway: 'Missing GW', cid: 'c' }] }
  assert.equal(resolveZoneDevice({ zoneName: 'X', deviceName: 'V' }, bad, {}, w).device, undefined)
  assert.match(warns[1], /gateway "Missing GW" which is not in Gateways/)
})

test('inline device blocks (older configs) still work', () => {
  const r = resolveZoneDevice({ zoneName: 'Old', device: { type: 'wifi', protocol: 'shelly', host: 'h' } }, config, {}, w)
  assert.equal(r.device.protocol, 'shelly')
})

test('two zones naming one device are flagged', () => {
  assert.deepEqual(duplicateDeviceUse([{ zoneName: 'A', deviceName: 'V' }, { zoneName: 'B', deviceName: 'v' }, { zoneName: 'C' }]), [['A', 'B', 'v']])
})

test('a renamed device is still found when the match is unambiguous; ambiguous names are not guessed', () => {
  const ws = []
  const c = { gateways: config.gateways, devices: [{ name: 'Orchard Valve QT-06Z', gateway: 'Tuya Zigbee Gateway', cid: 'aaa', dp: 2 }] }
  const r = resolveZoneDevice({ zoneName: 'Orchard', deviceName: 'Orchard Valve' }, c, {}, m => ws.push(m))
  assert.equal(r.device.cid, 'aaa')
  assert.match(ws[0], /using "Orchard Valve QT-06Z" \(closest match\)/)
  const two = { gateways: config.gateways, devices: [{ name: 'Valve A', gateway: 'Tuya Zigbee Gateway', cid: '1' }, { name: 'Valve B', gateway: 'Tuya Zigbee Gateway', cid: '2' }] }
  assert.equal(resolveZoneDevice({ zoneName: 'X', deviceName: 'Valve' }, two, {}, () => {}).device, undefined)
})
