/* eslint-env node */
// Fake Tuya Zigbee gateway (protocol 3.3) speaking tuyapi's own wire format,
// with a QT-06Z-style valve sub-device behind it.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { createRequire } from 'node:module'
import { TuyaDriver } from '../lib/devices/tuya.js'
import { format } from 'node:util'

const require = createRequire(import.meta.url)
const { MessageParser, CommandType } = require('tuyapi/lib/message-parser.js')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

const KEY = '0123456789abcdef'
const GW = 'bf0000000000gateway'
const CID = 'a4c138000valve01'
const parser = new MessageParser({ key: KEY, version: '3.3' })
const received = []
let sock
let ignoreSwitch = 0 // simulate a sleepy valve missing N switch commands
let stuckState = null // simulate a valve that stays in this state
let valveOn = false // the fake valve's real state

const server = net.createServer(s => {
  sock = s
  s.on('data', buf => {
    for (const pkt of parser.parse(buf)) {
      received.push(pkt)
      const reply = (commandByte, data) => s.write(parser.encode({ data, commandByte, sequenceN: pkt.sequenceN, encrypted: true }))
      if (pkt.commandByte === CommandType.HEART_BEAT) s.write(parser.encode({ data: '', commandByte: CommandType.HEART_BEAT, sequenceN: pkt.sequenceN }))
      if (pkt.commandByte === CommandType.DP_QUERY) reply(CommandType.DP_QUERY, { cid: pkt.payload.cid, dps: { 1: stuckState ?? valveOn, 11: 0, 4: 87 } })
      if (pkt.commandByte === CommandType.CONTROL) {
        const dps = pkt.payload.dps
        if ('1' in dps && stuckState !== null) { reply(CommandType.STATUS, { cid: pkt.payload.cid, dps: { 1: stuckState } }); continue }
        if ('1' in dps && ignoreSwitch > 0) { ignoreSwitch--; continue }
        if ('1' in dps) valveOn = dps['1']
        reply(CommandType.STATUS, { cid: pkt.payload.cid, dps, t: 1 })
      }
    }
  })
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const PORT = server.address().port

const logs = []
const log = Object.assign((...a) => logs.push(format(...a)), { debug: () => {}, warn: (...a) => logs.push('W ' + format(...a)), error: (...a) => logs.push('E ' + format(...a)) })

const d = new TuyaDriver('Zone 1', { type: 'wifi', protocol: 'tuya', deviceId: GW, localKey: KEY, host: '127.0.0.1', tuyaPort: PORT, cid: CID, dp: 1, countdownDp: 11, countdownScale: 60, confirmSeconds: 1 }, {}, log)
const states = []
d.onState(s => states.push(s))

after(async () => { await d.close(); server.close(); setTimeout(() => process.exit(0), 50).unref() })

test('connects to the gateway and queries the sub-device by cid', async () => {
  await d.init()
  await wait(500)
  assert.ok(!received.some(p => p.commandByte === CommandType.DP_QUERY && !p.payload.cid), 'no gateway-level query')
  const q = received.find(p => p.commandByte === CommandType.DP_QUERY)
  assert.ok(q, 'sent DP_QUERY')
  assert.equal(q.payload.cid, CID)
  assert.deepEqual(states, [false])
})

test('ON sends run length (minutes) first, then the start DP, both with cid', async () => {
  await d.setOn(true, 20 * 60)
  await wait(300)
  const [dur, start] = received.filter(p => p.commandByte === CommandType.CONTROL).slice(-2)
  assert.equal(dur.payload.cid, CID)
  assert.deepEqual(dur.payload.dps, { 11: 21 }) // 20 min + 60 s failsafe, rounded up
  assert.equal(start.payload.cid, CID)
  assert.deepEqual(start.payload.dps, { 1: true })
  assert.equal(states.at(-1), true)
})

test('reports from other sub-devices on the gateway are ignored; own reports flow back', async () => {
  const push = data => sock.write(parser.encode({ data, commandByte: CommandType.STATUS, sequenceN: 0, encrypted: true }))
  push({ cid: 'someotherdevice', dps: { 1: false } })
  await wait(200)
  assert.equal(states.at(-1), true)
  push({ cid: CID, dps: { 1: false } }) // valve finished on its own countdown
  valveOn = false
  await wait(200)
  assert.equal(states.at(-1), false)
})

test('OFF when the valve already reports OFF sends nothing', async () => {
  const n = received.filter(p => p.commandByte === CommandType.CONTROL).length
  await d.setOn(false, 0)
  assert.equal(received.filter(p => p.commandByte === CommandType.CONTROL).length, n)
})

test('a missed command is re-sent until the valve confirms', async () => {
  ignoreSwitch = 1
  await d.setOn(true, 60)
  const sw = received.filter(p => p.commandByte === CommandType.CONTROL && '1' in p.payload.dps)
  assert.deepEqual(sw.slice(-2).map(p => p.payload.dps['1']), [true, true])
  assert.equal(d.deviceState, true)
  assert.ok(logs.some(l => l.includes('did not confirm ON, sending again')))
})

test('a valve that refuses: error thrown and HomeKit told the real state', async () => {
  stuckState = true // e.g. someone holds it open from the Tuya app
  states.length = 0
  await assert.rejects(d.setOn(false, 0), /did not confirm OFF \(it reports ON\)/)
  assert.equal(states.at(-1), true)
  stuckState = null
})

test('OFF sends just the switch DP', async () => {
  await d.setOn(false, 0)
  await wait(300)
  const c = received.filter(p => p.commandByte === CommandType.CONTROL).at(-1)
  assert.deepEqual(c.payload.dps, { 1: false })
  assert.ok(logs.some(l => l.includes('Zigbee sub-device ' + CID)))
})

test('Zigbee -> Tuya gateway selects the Tuya driver', async () => {
  const { createDriver } = await import('../lib/devices/index.js')
  assert.ok(createDriver('z', { type: 'zigbee', protocol: 'tuya', cid: 'x' }, {}, log) instanceof TuyaDriver)
})

test('reversed valve: closed at startup, opens with OFF, re-closed when its own timer ends', async () => {
  valveOn = false // device idle = reversed valve OPEN (water flowing)
  const r = new TuyaDriver('Zone R', { deviceId: GW, localKey: KEY, host: '127.0.0.1', tuyaPort: PORT, cid: CID, dp: 1, countdownDp: 11, countdownScale: 60, invert: true, confirmSeconds: 1 }, {}, log)
  const rs = []
  r.onState(s => rs.push(s))
  const n0 = received.length
  await r.init()
  await wait(2500)
  const sent = received.slice(n0).filter(p => p.commandByte === CommandType.CONTROL).map(p => p.payload.dps)
  assert.deepEqual(sent, [{ 11: 60 }, { 1: true }], 'held closed with a 60-min device run')
  assert.equal(r.deviceState, false) // water off
  assert.ok(logs.some(l => l.includes('Reversed valve opened by itself')))

  // open the water from HomeKit -> device switch false, no countdown
  const n1 = received.length
  await r.setOn(true, 600)
  assert.deepEqual(received.slice(n1).filter(p => p.commandByte === CommandType.CONTROL).map(p => p.payload.dps), [{ 1: false }])
  assert.equal(r.deviceState, true)

  // close again
  await r.setOn(false, 0)
  assert.equal(r.deviceState, false)

  // device's run timer ends -> reports switch false (= water ON) -> plugin re-closes
  r._lastReclose = 0
  const n2 = received.length
  sock.write(parser.encode({ data: { cid: CID, dps: { 1: false } }, commandByte: CommandType.STATUS, sequenceN: 0, encrypted: true }))
  valveOn = false
  await wait(2500)
  assert.ok(received.slice(n2).some(p => p.commandByte === CommandType.CONTROL && p.payload.dps['1'] === true), 're-closed')
  assert.equal(r.deviceState, false)
  await r.close()
})

test('two valves on one gateway share a single TCP connection and stay separate', async () => {
  const { createDriver } = await import('../lib/devices/index.js')
  const { resolveZoneDevice } = await import('../lib/registry.js')
  const cfg = {
    gateways: [{ name: 'GW', type: 'tuya', deviceId: 'gw-shared', localKey: KEY, host: '127.0.0.1', tuyaPort: PORT }],
    devices: [{ name: 'A', gateway: 'GW', cid: 'cidA', dp: 1, confirmSeconds: 1 }, { name: 'B', gateway: 'GW', cid: 'cidB', dp: 1, confirmSeconds: 1 }]
  }
  let conns = 0
  server.on('connection', () => conns++)
  valveOn = false
  const a = createDriver('A', resolveZoneDevice({ zoneName: 'A', deviceName: 'A' }, cfg, {}, () => {}).device, {}, log)
  const b = createDriver('B', resolveZoneDevice({ zoneName: 'B', deviceName: 'B' }, cfg, {}, () => {}).device, {}, log)
  await a.init(); await b.init()
  await wait(500)
  assert.equal(conns, 1, 'one connection to the gateway')
  await a.setOn(true, 0)
  const last = received.filter(p => p.commandByte === CommandType.CONTROL).at(-1)
  assert.equal(last.payload.cid, 'cidA')
  assert.equal(a.deviceState, true)
  assert.notEqual(b.deviceState, true) // B's state untouched by A's report
  await a.close(); await b.close()
})

test('gateway offline at startup: keeps retrying, and on reconnect re-closes a reversed valve', async () => {
  // a second fake gateway that is NOT listening yet
  const probe = net.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r))
  const port2 = probe.address().port; await new Promise(r => probe.close(r))
  const got = []
  let open = true // reversed valve: device switch false = water flowing
  const gw2 = net.createServer(s => s.on('data', buf => {
    for (const pkt of parser.parse(buf)) {
      got.push(pkt)
      const reply = (cb, data) => s.write(parser.encode({ data, commandByte: cb, sequenceN: pkt.sequenceN, encrypted: true }))
      if (pkt.commandByte === CommandType.DP_QUERY) reply(CommandType.DP_QUERY, { cid: 'cidR', dps: { 1: !open } })
      if (pkt.commandByte === CommandType.CONTROL) {
        if ('1' in pkt.payload.dps) open = !pkt.payload.dps['1']
        reply(CommandType.STATUS, { cid: 'cidR', dps: pkt.payload.dps })
      }
    }
  }))
  const r = new TuyaDriver('Orchard', { deviceId: 'gw-offline', localKey: KEY, host: '127.0.0.1', tuyaPort: port2, cid: 'cidR', dp: 1, countdownDp: 11, countdownScale: 60, invert: true, confirmSeconds: 1, retrySeconds: 0.3 }, {}, log)
  await r.init() // fails: nothing listening
  assert.ok(logs.some(l => l.includes('not reachable yet') && l.includes('retrying')))
  await wait(500)
  await new Promise(res => gw2.listen(port2, '127.0.0.1', res)) // gateway comes back
  await wait(3500)
  assert.ok(got.some(p => p.commandByte === CommandType.CONTROL && p.payload.dps['1'] === true), 'reversed valve closed after reconnect')
  assert.equal(open, false)
  assert.equal(r.deviceState, false)
  await r.close(); gw2.close()
})
