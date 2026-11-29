/* eslint-env node */
// Full scheduler run on the free-forecast fallback (One Call returns 401).
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { format } from 'node:util'
import * as hap from 'hap-nodejs'

const hits = []
const now = Math.floor(Date.now() / 1000)
const srv = http.createServer((req, res) => {
  hits.push(req.url.replace(/appid=[^&]+/, 'appid=***'))
  res.setHeader('Content-Type', 'application/json')
  if (req.url.includes('/onecall')) { res.statusCode = 401; return res.end('{"cod":401,"message":"Invalid API key"}') }
  const list = []
  for (let i = 0; i < 40; i++) list.push({ dt: now + i * 10800, main: { temp_min: 14, temp_max: 24, humidity: 55, pressure: 1012 }, wind: { speed: 3 }, clouds: { all: 20 }, weather: [{ description: 'clear sky' }] })
  // sunrise tomorrow morning so a schedule is possible
  res.end(JSON.stringify({ city: { timezone: 46800, sunrise: now + 12 * 3600 }, list }))
})
await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve))
process.env.SI_OWM_BASE = 'http://127.0.0.1:' + srv.address().port + '/data/'

const logs = []
const mk = l => (...a) => logs.push(l + ' ' + format(...a))
const log = Object.assign(mk('info'), { debug: () => {}, warn: mk('warn'), error: mk('error'), info: mk('info') })
let Ctor
const api = { hap, user: { storagePath: () => fs.mkdtempSync(path.join(os.tmpdir(), 'si-')) }, registerAccessory: (a, b, c) => { Ctor = c || b }, on: () => {} }
;(await import('../index.js')).default(api)

after(() => { srv.close(); setTimeout(() => process.exit(0), 50).unref() })

test('One Call 401 -> free forecast -> schedule calculated, key not logged', async () => {
  const acc = new Ctor(log, { keyAPI: 'SECRETKEY123', latitude: -33.87, longitude: 151.21, altitude: 50, exposeControls: false, lowThreshold: 5, highThreshold: 10,
    zones: [{ zoneName: 'Garden', defDuration: 20, maxDuration: 30, wateringWeekdays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] }] }, api)
  acc.getServices()
  await new Promise(resolve => setTimeout(resolve, 1500))
  const all = logs.join('\n')
  assert.ok(hits.some(h => h.includes('/onecall')) && hits.some(h => h.includes('/2.5/forecast')), JSON.stringify(hits))
  assert.ok(/free 5-day forecast/.test(all))
  assert.ok(/Watering starts|No schedule set/.test(all), all)
  assert.ok(!/Error getting weather/.test(all), all)
  assert.ok(!all.includes('SECRETKEY123'))
  const m = all.match(/Garden \| ([\d:]+) minutes/)
  console.log('   scheduled run for Garden:', m ? m[1] + ' min' : '(none)', '|', (all.match(/Watering starts: .*/) || [''])[0])
})
