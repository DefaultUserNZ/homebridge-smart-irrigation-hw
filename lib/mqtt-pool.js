/* eslint-env node */
// One MQTT connection per broker URL, shared by every zone that uses it.
import { optionalImport } from './devices/base.js'

const pool = new Map()

export async function getMqtt (url, opts, log) {
  const key = url + '|' + (opts.username || '')
  if (pool.has(key)) return pool.get(key)
  const p = (async () => {
    const mqtt = await optionalImport('mqtt')
    const client = mqtt.connect(url, {
      username: opts.username || undefined,
      password: opts.password || undefined,
      reconnectPeriod: 5000,
      connectTimeout: 10000,
      clientId: 'smart-irrigation-' + Math.random().toString(16).slice(2, 10)
    })
    const handlers = new Map() // topic -> Set(fn)
    client.on('message', (topic, payload) => {
      for (const [pattern, fns] of handlers) {
        if (topicMatch(pattern, topic)) for (const fn of fns) fn(topic, payload)
      }
    })
    client.on('connect', () => {
      log.debug('MQTT connected to %s', url)
      for (const t of handlers.keys()) client.subscribe(t)
    })
    let warned = false // one warning per outage, not one every reconnect
    client.on('connect', () => { warned = false })
    client.on('error', e => {
      const msg = e.message || e.code || 'connection refused'
      if (!warned) log.warn('MQTT %s error: %s (retrying quietly)', url, msg)
      else log.debug('MQTT %s error: %s', url, msg)
      warned = true
    })
    client.on('offline', () => log.debug('MQTT %s offline, retrying', url))
    const api = {
      client,
      subscribe (topic, fn) {
        if (!handlers.has(topic)) { handlers.set(topic, new Set()); if (client.connected) client.subscribe(topic) }
        handlers.get(topic).add(fn)
      },
      publish (topic, message, retain = false) {
        return new Promise((resolve, reject) => {
          if (!client.connected) return reject(new Error('MQTT broker ' + url + ' not connected'))
          client.publish(topic, typeof message === 'string' ? message : JSON.stringify(message), { qos: 1, retain }, err => err ? reject(err) : resolve())
        })
      },
      waitConnected (ms = 10000) {
        if (client.connected) return Promise.resolve()
        return new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('MQTT broker ' + url + ' unreachable')), ms)
          client.once('connect', () => { clearTimeout(t); resolve() })
        })
      }
    }
    return api
  })()
  pool.set(key, p)
  return p
}

export async function closeAllMqtt () {
  for (const p of pool.values()) {
    try { (await p).client.end(true) } catch {}
  }
  pool.clear()
}

function topicMatch (pattern, topic) {
  if (pattern === topic) return true
  const p = pattern.split('/'); const t = topic.split('/')
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '#') return true
    if (p[i] !== '+' && p[i] !== t[i]) return false
  }
  return p.length === t.length
}
