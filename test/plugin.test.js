/* eslint-env node */
// End-to-end: load the plugin with real HAP services, point zones at mock
// Shelly / Tasmota / Sonoff / HTTP devices and an in-process MQTT broker
// acting as Zigbee2MQTT, and check that HomeKit valve changes reach the
// "hardware" and that hardware changes reach HomeKit.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import * as hap from 'hap-nodejs'
import Aedes from 'aedes'
import { format } from 'node:util'
import mqtt from 'mqtt'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const calls = []

// ---- mock WiFi devices on one HTTP server ---------------------------------
let shellyOn = false
const srv = http.createServer((req, res) => {
  let body = ''
  req.on('data', c => { body += c })
  req.on('end', () => {
    calls.push({ url: req.url, method: req.method, body })
    const u = new URL(req.url, 'http://x')
    res.setHeader('Content-Type', 'application/json')
    if (u.pathname === '/shelly') return res.end(JSON.stringify({ type: 'SHSW-1', gen: undefined }))
    if (u.pathname === '/relay/0') {
      if (u.searchParams.get('turn')) shellyOn = u.searchParams.get('turn') === 'on'
      return res.end(JSON.stringify({ ison: shellyOn }))
    }
    if (u.pathname === '/cm') {
      const c = u.searchParams.get('cmnd')
      return res.end(JSON.stringify({ POWER2: / on$/i.test(c) ? 'ON' : 'OFF' }))
    }
    if (u.pathname.startsWith('/zeroconf/')) return res.end(JSON.stringify({ error: 0, data: {} }))
    if (u.pathname.startsWith('/valve/')) return res.end('ok')
    res.statusCode = 404; res.end('{}')
  })
})
await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve))
const HP = '127.0.0.1:' + srv.address().port

// ---- in-process MQTT broker + fake Zigbee2MQTT -----------------------------
const aedes = await Aedes.createBroker ? await Aedes.createBroker() : new Aedes()
const broker = net.createServer(aedes.handle)
await new Promise(resolve => broker.listen(0, '127.0.0.1', resolve))
const MQ = 'mqtt://127.0.0.1:' + broker.address().port
const z2m = mqtt.connect(MQ)
await new Promise(resolve => z2m.on('connect', resolve))
z2m.publish('zigbee2mqtt/bridge/devices', JSON.stringify([
  { type: 'Coordinator', friendly_name: 'Coordinator' },
  { type: 'EndDevice', friendly_name: 'Garden Valve', ieee_address: '0x01', definition: { vendor: 'SONOFF', model: 'SWV', exposes: [{ type: 'switch', features: [{ name: 'state', property: 'state', access: 7 }] }] } }
]), { retain: true })
const z2mSets = []
z2m.subscribe('zigbee2mqtt/Garden Valve/set')
z2m.on('message', (t, p) => {
  if (t.endsWith('/set')) {
    const m = JSON.parse(p.toString()); z2mSets.push(m)
    z2m.publish('zigbee2mqtt/Garden Valve', JSON.stringify({ state: m.state, linkquality: 100 }))
  }
})

// ---- load the plugin --------------------------------------------------------
const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'si-'))
let Ctor
const logs = []
const mk = (lvl) => (...a) => logs.push(lvl + ' ' + format(...a))
const log = Object.assign(mk('info'), { debug: mk('debug'), warn: mk('warn'), error: mk('error'), info: mk('info') })
const shutdownCbs = []
const api = { hap, user: { storagePath: () => storage }, registerAccessory: (a, b, c) => { Ctor = c || b }, on: (e, cb) => e === 'shutdown' && shutdownCbs.push(cb) }
const plugin = (await import('../index.js')).default
plugin(api)

const zone = (name, device) => ({ zoneName: name, enabled: true, adaptive: false, defDuration: 1, maxDuration: 2, wateringWeekdays: [], wateringMonths: [], device })
const config = {
  name: 'Irrigation', keyAPI: 'test', latitude: 1, longitude: 1, mqttUrl: MQ, exposeControls: false,
  zones: [
    zone('Virtual', undefined),
    zone('Zigbee', { type: 'zigbee', protocol: 'zigbee2mqtt', deviceId: 'Garden Valve', useDeviceTimer: true }),
    zone('Shelly', { type: 'wifi', protocol: 'shelly', host: HP, channel: 0 }),
    zone('Tasmota', { type: 'wifi', protocol: 'tasmota', host: HP, channel: 2 }),
    zone('Sonoff', { type: 'wifi', protocol: 'sonoff-diy', host: HP.split(':')[0], port: Number(HP.split(':')[1]), channel: 1 }),
    zone('Http', { type: 'wifi', protocol: 'http', onUrl: 'http://' + HP + '/valve/on?t={seconds}', offUrl: 'http://' + HP + '/valve/off' }),
    zone('Broken', { type: 'wifi', protocol: 'shelly', host: '127.0.0.1:1' })
  ]
}
const acc = new Ctor(log, config, api)
const services = acc.getServices()
const valve = i => services.find(s => s.UUID === hap.Service.Valve.UUID && s.subtype === i)
const C = hap.Characteristic
await wait(800)

after(async () => {
  shutdownCbs.forEach(cb => cb())
  await wait(2200)
  z2m.end(true); broker.close(); aedes.close(); srv.close()
  setTimeout(() => process.exit(0), 100).unref()
})

test('exposes one HAP valve per zone', () => {
  for (let i = 1; i <= 7; i++) assert.ok(valve(i), 'valve ' + i)
})

test('zigbee2mqtt: HomeKit ON publishes state + on_time, device state flows back', async () => {
  valve(2).setCharacteristic(C.SetDuration, 30)
  valve(2).setCharacteristic(C.Active, 1)
  await wait(400)
  assert.deepEqual(z2mSets.at(-1), { state: 'ON', on_time: 90 })
  assert.equal(valve(2).getCharacteristic(C.InUse).value, 1)
  // someone presses the button on the valve
  z2m.publish('zigbee2mqtt/Garden Valve', JSON.stringify({ state: 'OFF' }))
  await wait(300)
  assert.equal(valve(2).getCharacteristic(C.Active).value, 0)
  assert.equal(valve(2).getCharacteristic(C.InUse).value, 0)
  assert.ok(logs.some(l => l.includes('Linked to Zigbee device Garden Valve')))
})

test('shelly gen1: relay call with failsafe timer', async () => {
  valve(3).setCharacteristic(C.SetDuration, 60)
  valve(3).setCharacteristic(C.Active, 1)
  await wait(300)
  assert.ok(calls.some(c => c.url === '/relay/0?turn=on&timer=120'), JSON.stringify(calls.map(c => c.url)))
  valve(3).setCharacteristic(C.Active, 0)
  await wait(300)
  assert.ok(calls.some(c => c.url === '/relay/0?turn=off'))
})

test('tasmota, sonoff multi-channel and http', async () => {
  valve(4).setCharacteristic(C.Active, 1)
  valve(5).setCharacteristic(C.Active, 1)
  valve(6).setCharacteristic(C.SetDuration, 45)
  valve(6).setCharacteristic(C.Active, 1)
  await wait(400)
  assert.ok(calls.some(c => c.url === '/cm?cmnd=Power2%20On'))
  const s = calls.find(c => c.url === '/zeroconf/switches')
  assert.deepEqual(JSON.parse(s.body).data.switches, [{ switch: 'on', outlet: 1 }])
  assert.ok(calls.some(c => c.url === '/valve/on?t=45'))
  assert.equal(services.find(x => x.UUID === hap.Service.IrrigationSystem.UUID).getCharacteristic(C.InUse).value, 1)
})

test('manual run auto-closes after SetDuration', async () => {
  valve(1).setCharacteristic(C.SetDuration, 1)
  valve(1).setCharacteristic(C.Active, 1)
  await wait(200)
  assert.equal(valve(1).getCharacteristic(C.InUse).value, 1)
  await wait(1200)
  assert.equal(valve(1).getCharacteristic(C.Active).value, 0)
  assert.equal(valve(1).getCharacteristic(C.InUse).value, 0)
})

test('unreachable device: tile rolls back and error is logged', async () => {
  valve(7).setCharacteristic(C.Active, 1)
  await wait(6000)
  assert.equal(valve(7).getCharacteristic(C.Active).value, 0)
  assert.ok(logs.some(l => l.startsWith('error') && l.includes('Broken') && l.includes('failed to turn ON')))
})

test('shutdown closes open valves', async () => {
  const before = calls.length
  shutdownCbs.forEach(cb => cb()); shutdownCbs.length = 0
  await wait(500)
  const after = calls.slice(before).map(c => c.url)
  assert.ok(after.includes('/cm?cmnd=Power2%20Off'), JSON.stringify(after))
  assert.ok(after.includes('/valve/off'))
})

test('zones saved by HOOBS without defaults still work (real Pi config shape)', () => {
  const a = new Ctor(log, { keyAPI: 'x', recheckTime: '15', zones: [{ defDuration: 20, maxDuration: 30, wateringWeekdays: ['Monday'] }] }, api)
  assert.equal(a.zones[0].zoneName, 'Zone 1')
  assert.equal(a.zones[0].enabled, true)
  assert.equal(a.zones[0].wateringMonths.length, 12)
  assert.deepEqual(a.zones[0].wateringWeekdays, ['Monday'])
  assert.equal(a.recheckTime, 15)
})

test('Irrigation tile on/off is the master enable; remaining time stays within HAP limits', async () => {
  const sys = services.find(x => x.UUID === hap.Service.IrrigationSystem.UUID)
  sys.setCharacteristic(C.Active, 0)
  await wait(100)
  assert.equal(acc.masterDisable, true)
  sys.setCharacteristic(C.Active, 1)
  await wait(100)
  assert.equal(acc.masterDisable, false)
  // remaining time reflects running zones only and never exceeds 18000
  valve(1).setCharacteristic(C.SetDuration, 120)
  valve(1).setCharacteristic(C.Active, 1)
  await wait(100)
  const r = await new Promise(resolve => acc.serviceRemainingTime((e, v) => resolve(v)))
  assert.ok(r > 100 && r <= 120, String(r))
  valve(1).setCharacteristic(C.Active, 0)
})

test('duplicate taps from several Home hubs reach the device once', async () => {
  const before = calls.filter(c => c.url.startsWith('/valve/on')).length
  valve(6).setCharacteristic(C.Active, 0); await wait(50)
  acc.lastSet[6] = 0
  for (let i = 0; i < 4; i++) valve(6).setCharacteristic(C.Active, 1)
  await wait(300)
  assert.equal(calls.filter(c => c.url.startsWith('/valve/on')).length - before, 1)
})

test('reverse toggle on a non-Tuya device flips commands and displayed state', async () => {
  const { createDriver } = await import('../lib/devices/index.js')
  const d = createDriver('R', { type: 'wifi', protocol: 'http', invert: true, onUrl: 'http://' + HP + '/valve/on', offUrl: 'http://' + HP + '/valve/off' }, {}, log)
  assert.match(d.describe(), /\(reversed\)/)
  const seen = []
  d.onState(s => seen.push(s))
  await d.init()
  const n = calls.length
  await d.setOn(true, 60) // HomeKit: water on -> device OFF
  assert.equal(calls.slice(n).at(-1).url, '/valve/off')
  assert.equal(seen.at(-1), true) // displayed as flowing
})
