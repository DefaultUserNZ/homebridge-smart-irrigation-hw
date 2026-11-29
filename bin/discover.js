#!/usr/bin/env node
/* eslint-env node */
// Find irrigation-capable devices to put in a zone's "device" config.
//
//   node bin/discover.js zigbee [mqtt://host:1883] [--user u --pass p] [--base zigbee2mqtt]
//   node bin/discover.js ble [seconds]
//   node bin/discover.js ble-inspect <mac-address>
//   node bin/discover.js test '<device json>' [seconds]     # pulse a valve to check wiring
//
// Run it on the HOOBS Pi, from the plugin's folder.
import { getNoble, findPeripheral } from '../lib/devices/ble.js'
import { createDriver } from '../lib/devices/index.js'
import { closeAllMqtt } from '../lib/mqtt-pool.js'

const [cmd, ...rest] = process.argv.slice(2)
const flag = (n, d) => { const i = rest.indexOf('--' + n); return i >= 0 ? rest[i + 1] : d }
const log = Object.assign((...a) => console.log(...a), { debug: () => {}, warn: console.warn, error: console.error })

async function zigbee () {
  const url = rest.find(a => a.startsWith('mqtt')) || 'mqtt://localhost:1883'
  const base = flag('base', 'zigbee2mqtt')
  const mqtt = (await import('mqtt')).default
  const c = mqtt.connect(url, { username: flag('user'), password: flag('pass'), connectTimeout: 8000 })
  c.on('error', e => { console.error('MQTT error:', e.message); process.exit(1) })
  c.on('connect', () => c.subscribe(base + '/bridge/devices'))
  const t = setTimeout(() => { console.error('No device list on ' + base + '/bridge/devices - is Zigbee2MQTT running on this broker?'); process.exit(1) }, 10000)
  c.on('message', (topic, payload) => {
    clearTimeout(t)
    const devices = JSON.parse(payload.toString()).filter(d => d.type !== 'Coordinator')
    console.log('\nZigbee2MQTT devices that can switch (use friendly name as "deviceId"):\n')
    for (const d of devices) {
      const states = []
      const walk = list => (list || []).forEach(e => {
        if (e.features) walk(e.features)
        if (e.property && (e.name === 'state' || /^state(_|$)/.test(e.property)) && e.access & 2) states.push(e.property + ' (' + (e.value_on ?? 'ON') + '/' + (e.value_off ?? 'OFF') + ')')
      })
      walk(d.definition?.exposes)
      const mark = states.length ? '✔' : ' '
      console.log(`${mark} ${d.friendly_name.padEnd(28)} ${(d.definition?.vendor || '') + ' ' + (d.definition?.model || '')}`.padEnd(70) + (states.length ? ' stateProperty: ' + states.join(', ') : ' (no switchable state)'))
    }
    console.log('')
    c.end(); process.exit(0)
  })
}

async function ble () {
  const secs = Number(rest[0] || 15)
  const noble = await getNoble()
  const seen = new Map()
  noble.on('discover', p => {
    const prev = seen.get(p.address || p.id)
    seen.set(p.address || p.id, { name: p.advertisement?.localName || prev?.name || '', rssi: p.rssi, svcs: (p.advertisement?.serviceUuids || []).join(',') })
  })
  console.log('Scanning for Bluetooth LE devices for ' + secs + 's...')
  await noble.startScanningAsync([], true)
  await new Promise(resolve => setTimeout(resolve, secs * 1000))
  await noble.stopScanningAsync()
  const rows = [...seen.entries()].sort((a, b) => b[1].rssi - a[1].rssi)
  for (const [addr, d] of rows) console.log(addr.padEnd(20), String(d.rssi).padStart(4), 'dBm ', d.name.padEnd(24), d.svcs)
  console.log('\nNext: node bin/discover.js ble-inspect <address>')
  process.exit(0)
}

async function bleInspect () {
  const address = rest[0]
  if (!address) throw new Error('usage: ble-inspect <mac-address>')
  const noble = await getNoble()
  const p = await findPeripheral(noble, { address }, 20000)
  await p.connectAsync()
  const { services } = await p.discoverAllServicesAndCharacteristicsAsync()
  console.log('\n' + (p.advertisement?.localName || address) + '\n')
  for (const s of services) {
    console.log('service ' + s.uuid + (s.name ? '  (' + s.name + ')' : ''))
    for (const ch of s.characteristics) {
      let val = ''
      if (ch.properties.includes('read')) { try { val = ' = ' + (await ch.readAsync()).toString('hex') } catch {} }
      console.log('   char ' + ch.uuid.padEnd(34) + ' [' + ch.properties.join(',') + ']' + val)
    }
  }
  console.log('\nUse the service uuid + a "write"/"writeWithoutResponse" characteristic in the zone config.')
  await p.disconnectAsync()
  process.exit(0)
}

async function test () {
  const cfg = JSON.parse(rest[0] || '{}')
  const secs = Number(rest[1] || 5)
  const globals = { mqttUrl: flag('mqtt'), mqttUser: flag('user'), mqttPass: flag('pass'), deconzHost: flag('deconz-host'), deconzApiKey: flag('deconz-key') }
  const d = createDriver('test', cfg, globals, log)
  d.onState(on => console.log('device reports', on ? 'ON' : 'OFF'))
  await d.init()
  console.log('Opening ' + d.describe() + ' for ' + secs + 's...')
  await d.setOn(true, secs)
  await new Promise(resolve => setTimeout(resolve, secs * 1000))
  await d.setOn(false, 0)
  console.log('Closed.')
  await d.close(); await closeAllMqtt()
  process.exit(0)
}

// Listen for the UDP broadcasts every Tuya WiFi device / Zigbee gateway
// sends, to get its id, IP and protocol version. No keys needed.
async function tuyaScan () {
  const secs = Number(rest[0] || 20)
  const { createRequire } = await import('node:module')
  const require = createRequire(import.meta.url)
  const { MessageParser } = require('tuyapi/lib/message-parser.js')
  const { UDP_KEY } = require('tuyapi/lib/config.js')
  const dgram = await import('node:dgram')
  const seen = new Map()
  const handle = port => msg => {
    let p
    for (const version of ['3.3', '3.1', '3.4', '3.5']) {
      try { p = new MessageParser({ key: UDP_KEY, version }).parse(msg)[0]?.payload; if (p && typeof p === 'object') break } catch {}
    }
    if (p && p.gwId && !seen.has(p.gwId)) {
      seen.set(p.gwId, p)
      console.log(`${p.gwId.padEnd(24)} ${String(p.ip).padEnd(16)} v${p.version}  productKey ${p.productKey || '?'}  (udp ${port})`)
    }
  }
  const socks = [6666, 6667, 7000].map(port => {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    s.on('message', handle(port)); s.on('error', () => {})
    s.bind(port)
    return s
  })
  console.log('Listening ' + secs + 's for Tuya devices / gateways on the LAN...\n')
  await new Promise(resolve => setTimeout(resolve, secs * 1000))
  socks.forEach(s => s.close())
  if (!seen.size) console.log('None heard. (Battery Zigbee sub-devices never broadcast - look for their gateway.)')
  process.exit(0)
}

// Connect to a Tuya device (or Zigbee gateway + sub-device cid) and print
// its data points, then watch live changes - toggle the valve in the Tuya
// app while this runs to see which DP is the on/off switch.
//   TUYA_KEY=<local key> node bin/discover.js tuya-dps --id <gateway id> --ip <ip> [--cid <node id>] [--version 3.3] [--secs 60]
async function tuyaDps () {
  const TuyAPI = (await import('tuyapi')).default
  const id = flag('id'); const key = process.env.TUYA_KEY || flag('key'); const cid = flag('cid')
  if (!id || !key) throw new Error('need --id and TUYA_KEY=<local key> (gateway key for Zigbee sub-devices)')
  const dev = new TuyAPI({ id, key, ip: flag('ip'), version: flag('version', '3.3'), issueRefreshOnConnect: true })
  dev.on('error', e => console.error('tuya error:', e.message))
  const show = (what, d) => {
    const body = d?.data || d || {}
    if (cid && body.cid && body.cid !== cid) return
    if (body.dps) console.log(new Date().toLocaleTimeString(), what, (body.cid ? 'cid ' + body.cid + ' ' : '') + JSON.stringify(body.dps))
  }
  dev.on('data', d => show('data   ', d))
  dev.on('dp-refresh', d => show('refresh', d))
  if (!flag('ip')) await dev.find({ timeout: 15 })
  await dev.connect()
  console.log('Connected to', id, cid ? '(sub-device ' + cid + ')' : '')
  // gateways sometimes never answer a query; don't let that block the watch
  const timeout = new Promise((resolve, reject) => setTimeout(() => reject(new Error('no reply in 8s')), 8000))
  try { show('status ', await Promise.race([dev.get(cid ? { cid, schema: true } : { schema: true }), timeout])) } catch (e) { console.log('status query not answered (' + e.message + ') - watching for changes instead') }
  const secs = Number(flag('secs', 60))
  console.log('Watching ' + secs + 's - open/close the valve in the Tuya app now.\n')
  await new Promise(resolve => setTimeout(resolve, secs * 1000))
  dev.disconnect()
  process.exit(0)
}

const cmds = { zigbee, ble, 'ble-inspect': bleInspect, test, 'tuya-scan': tuyaScan, 'tuya-dps': tuyaDps }
if (!cmds[cmd]) {
  console.log('usage: discover.js zigbee [mqtt://host:1883] | ble [secs] | ble-inspect <mac> | tuya-scan [secs] | tuya-dps --id <id> [--cid <cid>] | test \'<device json>\' [secs]')
  process.exit(cmd ? 1 : 0)
}
cmds[cmd]().catch(e => { console.error('Error:', e.message); process.exit(1) })
