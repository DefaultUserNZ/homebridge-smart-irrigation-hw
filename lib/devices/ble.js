/* eslint-env node */
// Bluetooth LE valve / relay via a GATT characteristic write.
//
// BLE irrigation valves have no common standard, so this driver is generic:
// you supply the service + characteristic UUID and the bytes for on/off.
// Find them with:  node bin/discover.js ble   (then  ble-inspect <address>)
//
// Payload hex strings may contain duration tokens that are filled in with
// the planned run time:  {s8} {s16be} {s16le} {s32be} {m8} {m16be} {m16le}
//
// Needs the Pi's Bluetooth adapter and @abandonware/noble. On Linux node
// must be allowed raw sockets:
//   sudo setcap cap_net_raw+eip $(readlink -f $(which node))
import { BaseDriver, optionalImport, withRetry } from './base.js'

let noblePromise = null
let queue = Promise.resolve() // noble can only do one scan/connect at a time

export function getNoble () {
  if (!noblePromise) {
    noblePromise = (async () => {
      const noble = await optionalImport('@abandonware/noble', 'Run: npm install @abandonware/noble (needs bluetooth, libbluetooth-dev on the Pi)')
      if (noble.state !== 'poweredOn') {
        await new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('Bluetooth adapter not powered on (state: ' + noble.state + ')')), 15000)
          noble.on('stateChange', s => { if (s === 'poweredOn') { clearTimeout(t); resolve() } })
        })
      }
      return noble
    })()
    noblePromise.catch(() => { noblePromise = null })
  }
  return noblePromise
}

export function serial (fn) {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run
}

const norm = u => String(u || '').toLowerCase().replace(/-/g, '')

export function fillPayload (hex, seconds) {
  const s = Math.max(0, Math.ceil(seconds || 0)); const m = Math.ceil(s / 60)
  const b = (n, bytes, le) => {
    const buf = Buffer.alloc(bytes)
    const max = 2 ** (8 * bytes) - 1
    buf['writeUInt' + (bytes === 1 ? '8' : (8 * bytes) + (le ? 'LE' : 'BE'))](Math.min(n, max))
    return buf.toString('hex')
  }
  return String(hex || '').replace(/\s|0x/gi, '')
    .replace(/\{s8\}/g, b(s, 1)).replace(/\{s16be\}/g, b(s, 2)).replace(/\{s16le\}/g, b(s, 2, true))
    .replace(/\{s32be\}/g, b(s, 4)).replace(/\{m8\}/g, b(m, 1)).replace(/\{m16be\}/g, b(m, 2)).replace(/\{m16le\}/g, b(m, 2, true))
}

export async function findPeripheral (noble, { address, name }, timeoutMs = 15000) {
  const want = norm(address).replace(/:/g, '')
  return new Promise((resolve, reject) => {
    const done = (err, p) => {
      clearTimeout(t); noble.removeListener('discover', onDisc)
      noble.stopScanningAsync().catch(() => {})
      err ? reject(err) : resolve(p)
    }
    const onDisc = p => {
      const addr = norm(p.address).replace(/:/g, '')
      if ((want && (addr === want || norm(p.id) === want)) || (name && p.advertisement?.localName === name)) done(null, p)
    }
    const t = setTimeout(() => done(new Error('BLE device ' + (address || name) + ' not found within ' + timeoutMs / 1000 + 's')), timeoutMs)
    noble.on('discover', onDisc)
    noble.startScanningAsync([], true).catch(e => done(e))
  })
}

export class BleDriver extends BaseDriver {
  describe () { return 'BLE ' + (this.cfg.address || this.cfg.name) }

  async init () {
    const c = this.cfg
    if (!c.address && !c.name) throw new Error('Bluetooth device needs "address" (MAC) or advertised "name"')
    if (!c.serviceUuid || !c.characteristicUuid) throw new Error('Bluetooth device needs "serviceUuid" and "characteristicUuid"')
    if (!c.onPayload || !c.offPayload) throw new Error('Bluetooth device needs "onPayload" and "offPayload" (hex)')
    this.noble = await getNoble()
    this.log('%s | Bluetooth ready for %s', this.zoneName, c.address || c.name)
  }

  async _withChar (fn) {
    return serial(async () => {
      const c = this.cfg
      if (!this.peripheral || this.peripheral.state !== 'connected') {
        this.peripheral = this.peripheral || await findPeripheral(this.noble, c)
        await this.peripheral.connectAsync()
        this.peripheral.once('disconnect', () => { this.char = null })
        const { characteristics } = await this.peripheral.discoverSomeServicesAndCharacteristicsAsync(
          [norm(c.serviceUuid)], [norm(c.characteristicUuid), c.notifyUuid ? norm(c.notifyUuid) : null].filter(Boolean))
        this.char = characteristics.find(x => norm(x.uuid) === norm(c.characteristicUuid))
        if (!this.char) throw new Error('Characteristic ' + c.characteristicUuid + ' not found on device')
        const notify = c.notifyUuid && characteristics.find(x => norm(x.uuid) === norm(c.notifyUuid))
        if (notify && c.stateOnPayload) {
          notify.on('data', d => {
            const hex = d.toString('hex')
            if (hex.startsWith(norm(c.stateOnPayload))) this._emitState(true)
            else if (c.stateOffPayload && hex.startsWith(norm(c.stateOffPayload))) this._emitState(false)
          })
          await notify.subscribeAsync()
        }
      }
      try {
        return await fn(this.char)
      } finally {
        if (!c.keepConnected) { await this.peripheral.disconnectAsync().catch(() => {}); this.char = null }
      }
    })
  }

  async setOn (on, seconds) {
    const hex = fillPayload(on ? this.cfg.onPayload : this.cfg.offPayload, seconds)
    await withRetry(() => this._withChar(ch => ch.writeAsync(Buffer.from(hex, 'hex'), !!this.cfg.writeWithoutResponse)), { tries: 3, delayMs: 2000 })
    this._emitState(on)
  }

  async close () {
    try { if (this.peripheral) await this.peripheral.disconnectAsync() } catch {}
  }
}
