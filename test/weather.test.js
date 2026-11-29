/* eslint-env node */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aggregate, redact } from '../lib/weather.js'

test('free 5-day forecast is aggregated into 8 One Call-style days', () => {
  const base = 1795800000
  const list = []
  for (let i = 0; i < 40; i++) {
    list.push({ dt: base + i * 10800, main: { temp_min: 10 + (i % 8), temp_max: 12 + (i % 8), humidity: 70, pressure: 1015 }, wind: { speed: 4 }, clouds: { all: 40 }, weather: [{ description: 'light rain' }], rain: i % 8 === 3 ? { '3h': 1.5 } : undefined })
  }
  const d = aggregate({ city: { timezone: 46800, sunrise: base }, list })
  assert.equal(d.length, 8)
  for (const day of d) {
    for (const k of ['sunrise', 'humidity', 'pressure', 'wind_speed', 'clouds', 'rain']) assert.equal(typeof day[k], 'number', k)
    assert.ok(day.temp.min <= day.temp.max)
    assert.equal(day.weather[0].description.length > 0, true)
  }
  assert.equal(d[1].sunrise - d[0].sunrise, 86400)
  assert.ok(d.some(x => x.rain > 0))
})

test('API key never appears in error text', () => {
  assert.equal(redact('GET https://x/onecall?lat=1&appid=abc123def&units=metric'), 'GET https://x/onecall?lat=1&appid=***&units=metric')
})
