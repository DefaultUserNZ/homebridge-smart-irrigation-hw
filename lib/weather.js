/* eslint-env node */
// Daily forecast in OpenWeatherMap One Call shape ({ daily: [...] }, 8 days).
//
// One Call 3.0 needs a separate (free-tier, card required) subscription and
// 2.5 is retired, so a plain free OWM key gets 401. In that case fall back to
// the free 5 day / 3 hour forecast and aggregate it into days. Days 6-8 are
// not covered by that API and repeat day 5 - only used when a zone's next
// watering day is more than 5 days away.
import got from 'got'

const BASE = process.env.SI_OWM_BASE || 'https://api.openweathermap.org/data/' // override for tests
let mode = null // 'onecall' | 'forecast' once known

export const redact = s => String(s).replace(/appid=[^&\s]+/g, 'appid=***')

export async function getForecast ({ lat, lon, key, version = '3.0', log }) {
  if (mode !== 'forecast') {
    try {
      const url = BASE + version + '/onecall?lat=' + lat + '&lon=' + lon + '&exclude=current,minutely,hourly,alerts&units=metric&appid=' + key
      const res = await got.get(url, { responseType: 'json' })
      if (mode !== 'onecall') log('Weather: using One Call ' + version)
      mode = 'onecall'
      return res.body
    } catch (e) {
      const code = e.response && e.response.statusCode
      if (code !== 401 && code !== 404) throw new Error(redact(e.message))
      log.warn('Weather: One Call %s refused (%s) - this key has no One Call subscription. Using the free 5-day forecast instead.', version, code)
      mode = 'forecast'
    }
  }
  const url = BASE + '2.5/forecast?lat=' + lat + '&lon=' + lon + '&units=metric&appid=' + key
  let res
  try { res = await got.get(url, { responseType: 'json' }) } catch (e) { throw new Error(redact(e.message)) }
  return { daily: aggregate(res.body) }
}

export function aggregate (body) {
  const tz = (body.city && body.city.timezone) || 0 // seconds offset from UTC
  const sunrise0 = (body.city && body.city.sunrise) || Math.floor(Date.now() / 1000)
  const byDay = new Map()
  for (const it of body.list || []) {
    const local = new Date((it.dt + tz) * 1000)
    const k = local.getUTCFullYear() + '-' + local.getUTCMonth() + '-' + local.getUTCDate()
    if (!byDay.has(k)) byDay.set(k, [])
    byDay.get(k).push(it)
  }
  const days = [...byDay.values()]
  const mean = (a, f) => a.reduce((s, x) => s + f(x), 0) / a.length
  const out = days.map((items, i) => {
    const desc = items[Math.floor(items.length / 2)].weather?.[0]?.description || ''
    return {
      sunrise: sunrise0 + i * 86400,
      weather: [{ description: desc }],
      temp: { min: Math.min(...items.map(x => x.main.temp_min)), max: Math.max(...items.map(x => x.main.temp_max)) },
      humidity: Math.round(mean(items, x => x.main.humidity)),
      pressure: Math.round(mean(items, x => x.main.pressure)),
      wind_speed: +mean(items, x => x.wind?.speed || 0).toFixed(2),
      clouds: Math.round(mean(items, x => x.clouds?.all || 0)),
      rain: +items.reduce((s, x) => s + ((x.rain && x.rain['3h']) || 0), 0).toFixed(2)
    }
  })
  // The first "day" can be a few hours long late in the evening; keep it
  // anyway (it's today) and pad to the 8 days the scheduler expects.
  while (out.length < 8) {
    const last = out[out.length - 1]
    out.push({ ...last, sunrise: last.sunrise + 86400 })
  }
  return out.slice(0, 8)
}
