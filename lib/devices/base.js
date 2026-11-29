/* eslint-env node */
// Shared helpers for drivers.

export class BaseDriver {
  constructor (zoneName, cfg, globalCfg, log) {
    this.zoneName = zoneName
    this.cfg = cfg
    this.global = globalCfg || {}
    this.log = log
    this._stateCbs = []
    this.lastState = null
  }

  describe () { return this.constructor.name }
  async init () {}
  async close () {}
  onState (cb) { this._stateCbs.push(cb) }

  // Re-announce the real state even if unchanged (used after a failed command,
  // when the plugin had already assumed the requested state).
  _forceState (on) {
    this.lastState = null
    this._emitState(on)
  }

  _emitState (on) {
    on = !!on
    if (this.lastState === on) return
    this.lastState = on
    for (const cb of this._stateCbs) {
      try { cb(on) } catch (e) { this.log.warn('%s | state callback error: %s', this.zoneName, e.message) }
    }
  }
}

// fetch with a timeout; Node 18+ has global fetch.
export async function httpRequest (url, { method = 'GET', headers = {}, body, timeoutMs = 8000, auth } = {}) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeoutMs)
  if (auth && auth.user) {
    headers = { ...headers, Authorization: 'Basic ' + Buffer.from(auth.user + ':' + (auth.pass || '')).toString('base64') }
  }
  if (body !== undefined && typeof body !== 'string') {
    body = JSON.stringify(body)
    headers = { 'Content-Type': 'application/json', ...headers }
  }
  try {
    const res = await fetch(url, { method, headers, body, signal: ctl.signal })
    const text = await res.text()
    if (!res.ok) throw new Error('HTTP ' + res.status + ' from ' + redact(url) + (text ? ': ' + text.slice(0, 120) : ''))
    try { return JSON.parse(text) } catch { return text }
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Timed out talking to ' + redact(url))
    throw e
  } finally {
    clearTimeout(t)
  }
}

// keep credentials out of logs
export function redact (url) {
  return String(url).replace(/\/\/[^/@]*@/, '//***@').replace(/(password|pass|key|token|apikey)=[^&]*/gi, '$1=***')
}

export async function withRetry (fn, { tries = 3, delayMs = 1500 } = {}) {
  let lastErr
  for (let i = 0; i < tries; i++) {
    try { return await fn(i) } catch (e) {
      lastErr = e
      if (i < tries - 1) await new Promise(resolve => setTimeout(resolve, delayMs * (i + 1)))
    }
  }
  throw lastErr
}

export async function optionalImport (name, hint) {
  try {
    const mod = await import(name)
    return mod.default || mod
  } catch (e) {
    throw new Error('Optional module "' + name + '" is not installed. ' + (hint || 'Run: npm install ' + name))
  }
}
