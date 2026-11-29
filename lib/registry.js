/* eslint-env node */
// Zones -> Devices -> Gateways.
//
//   "gateways": [{ "name": "Tuya Zigbee Gateway", "type": "tuya",
//                  "deviceId": "...", "localKey": "...", "host": "", "tuyaVersion": "3.3" }]
//   "devices":  [{ "name": "Orchard Valve", "gateway": "Tuya Zigbee Gateway",
//                  "cid": "...", "dp": 2, "countdownDp": 104, "countdownScale": 60, "invert": true }]
//   "zones":    [{ "zoneName": "Orchard", "deviceName": "Orchard Valve", ... }]
//
// A gateway is set up once; every valve paired to it just names it. Valves on
// the same Tuya gateway share its single local connection. A zone may still
// carry an inline "device" block (older configs) - "deviceName" wins.

const GATEWAY_TYPES = {
  // gateway.type -> how a device behind it is driven + which gateway fields it inherits
  tuya: { type: 'zigbee', protocol: 'tuya', fields: ['deviceId', 'localKey', 'host', 'tuyaVersion', 'tuyaPort'] },
  zigbee2mqtt: { type: 'zigbee', protocol: 'zigbee2mqtt', globals: g => ({ mqttUrl: g.mqttUrl, mqttUser: g.mqttUser, mqttPass: g.mqttPass, z2mBaseTopic: g.z2mBaseTopic }) },
  deconz: { type: 'zigbee', protocol: 'deconz', globals: g => ({ deconzHost: g.deconzHost, deconzApiKey: g.deconzApiKey }) },
  mqtt: { type: 'wifi', protocol: 'mqtt', globals: g => ({ mqttUrl: g.mqttUrl, mqttUser: g.mqttUser, mqttPass: g.mqttPass }) }
}

const norm = s => String(s || '').trim().toLowerCase()

// Returns { device, globals, label } for a zone, or { device: undefined } for
// a HomeKit-only (virtual) zone. `warn` receives human-readable problems.
export function resolveZoneDevice (zone, config, baseGlobals, warn) {
  const devices = Array.isArray(config.devices) ? config.devices : []
  const gateways = Array.isArray(config.gateways) ? config.gateways : []
  const wanted = norm(zone.deviceName)

  if (!wanted) return { device: zone.device, globals: baseGlobals, label: zone.device ? 'inline' : null }

  let d = devices.find(x => norm(x.name) === wanted)
  if (!d) {
    // A device renamed in the form ("Orchard Valve" -> "Orchard Valve QT-06Z")
    // must not silently drop a zone to HomeKit-only - for a reversed valve that
    // means nobody holds it closed. Accept one unambiguous partial match.
    const close = devices.filter(x => norm(x.name).includes(wanted) || (norm(x.name) && wanted.includes(norm(x.name))))
    if (close.length === 1) {
      d = close[0]
      warn('Zone "' + zone.zoneName + '" asks for device "' + zone.deviceName + '" - using "' + d.name + '" (closest match). Set the zone\'s Device to "' + d.name + '" to silence this.')
    }
  }
  if (!d) {
    warn('Zone "' + zone.zoneName + '" uses device "' + zone.deviceName + '" which is not in Devices. Known: ' +
      (devices.map(x => '"' + x.name + '"').join(', ') || '(none)') + '. Running as a HomeKit-only zone.')
    return { device: undefined, globals: baseGlobals, label: null }
  }

  const device = { ...d }
  delete device.name
  delete device.gateway
  let globals = baseGlobals

  if (d.gateway) {
    const g = gateways.find(x => norm(x.name) === norm(d.gateway))
    if (!g) {
      warn('Device "' + d.name + '" uses gateway "' + d.gateway + '" which is not in Gateways. Known: ' +
        (gateways.map(x => '"' + x.name + '"').join(', ') || '(none)') + '.')
      return { device: undefined, globals: baseGlobals, label: null }
    }
    const kind = GATEWAY_TYPES[g.type || 'tuya']
    if (!kind) {
      warn('Gateway "' + g.name + '" has unknown type "' + g.type + '".')
      return { device: undefined, globals: baseGlobals, label: null }
    }
    device.type = device.type || kind.type
    device.protocol = device.protocol || kind.protocol
    for (const f of kind.fields || []) if (g[f] !== undefined && g[f] !== '') device[f] = g[f]
    if (kind.globals) {
      const extra = Object.fromEntries(Object.entries(kind.globals(g)).filter(([, v]) => v !== undefined && v !== ''))
      globals = { ...baseGlobals, ...extra }
    }
  }
  return { device, globals, label: d.name + (d.gateway ? ' via ' + d.gateway : '') }
}

// Same device named by two zones would make them fight over one valve.
export function duplicateDeviceUse (zones) {
  const seen = new Map()
  const dups = []
  for (const z of zones) {
    const k = norm(z.deviceName)
    if (!k) continue
    if (seen.has(k)) dups.push([seen.get(k), z.zoneName, z.deviceName])
    else seen.set(k, z.zoneName)
  }
  return dups
}
