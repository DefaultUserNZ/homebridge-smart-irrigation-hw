# Adds device selection to config.schema.json (idempotent).
import json, sys
p = sys.argv[1]
s = json.load(open(p))
props = s['schema']['properties']

props.update({
  "owmVersion": {"title": "OpenWeatherMap One Call version", "type": "string", "default": "3.0",
                 "oneOf": [{"title": "3.0 (current)", "enum": ["3.0"]}, {"title": "2.5 (retired by OWM)", "enum": ["2.5"]}]},
  "mqttUrl": {"title": "MQTT broker URL", "type": "string", "placeholder": "mqtt://192.168.1.20:1883",
              "description": "Used by Zigbee2MQTT and generic MQTT devices"},
  "mqttUser": {"title": "MQTT username", "type": "string"},
  "mqttPass": {"title": "MQTT password", "type": "string"},
  "z2mBaseTopic": {"title": "Zigbee2MQTT base topic", "type": "string", "default": "zigbee2mqtt"},
  "deconzHost": {"title": "deCONZ / Phoscon host:port", "type": "string", "placeholder": "192.168.1.50:80"},
  "deconzApiKey": {"title": "deCONZ API key", "type": "string"}
})

def c(expr):
    # config-ui-x style condition; arrayIndices gives the current zone index
    return {"functionBody": "const d = (model.zones[arrayIndices] || {}).device || {}; return " + expr + ";"}

T, P = "d.type", "d.protocol"
dev = {
  "type": {"title": "Irrigation device type", "type": "string", "default": "virtual",
           "oneOf": [{"title": "Virtual (HomeKit state only - original behaviour)", "enum": ["virtual"]},
                     {"title": "Zigbee", "enum": ["zigbee"]},
                     {"title": "WiFi", "enum": ["wifi"]},
                     {"title": "Bluetooth LE", "enum": ["bluetooth"]}]},
  "protocol": {"title": "Integration", "type": "string",
               "oneOf": [{"title": "Zigbee2MQTT", "enum": ["zigbee2mqtt"]},
                         {"title": "deCONZ / Phoscon", "enum": ["deconz"]},
                         {"title": "Tuya Zigbee gateway", "enum": ["tuya"]},
                         {"title": "Tuya / Smart Life (local, incl. Zigbee via Tuya gateway)", "enum": ["tuya"]},
                         {"title": "Shelly", "enum": ["shelly"]},
                         {"title": "Tasmota", "enum": ["tasmota"]},
                         {"title": "Sonoff DIY / LAN mode", "enum": ["sonoff-diy"]},
                         {"title": "Generic MQTT", "enum": ["mqtt"]},
                         {"title": "Generic HTTP", "enum": ["http"]},
                         {"title": "BLE GATT write", "enum": ["gatt"]}]},
  "deviceId": {"title": "Device ID", "type": "string",
               "description": "Zigbee2MQTT friendly name / IEEE address, deCONZ light id, Tuya device id, or Sonoff deviceid"},
  "stateProperty": {"title": "State property", "type": "string", "placeholder": "state",
                    "description": "e.g. state, state_l1, state_l2 for multi-gang relays"},
  "onValue": {"title": "ON value", "type": "string", "placeholder": "ON"},
  "offValue": {"title": "OFF value", "type": "string", "placeholder": "OFF"},
  "useDeviceTimer": {"title": "Send on_time to the device (hardware auto-off failsafe)", "type": "boolean", "default": False},
  "host": {"title": "Device IP / hostname", "type": "string", "description": "Tuya: leave blank to find the device on the LAN by its ID (survives DHCP address changes)"},
  "port": {"title": "Port", "type": "integer", "placeholder": 8081},
  "channel": {"title": "Relay / outlet number", "type": "integer",
              "description": "Shelly: 0-based. Tasmota: 1-based. Sonoff multi-channel: outlet 0-3 (blank for single)"},
  "generation": {"title": "Shelly generation (if auto-detect fails)", "type": "integer", "placeholder": 1},
  "username": {"title": "Device username", "type": "string"},
  "password": {"title": "Device password", "type": "string"},
  "localKey": {"title": "Tuya local key", "type": "string", "description": "For a Zigbee valve on a Tuya gateway: the GATEWAY's local key"},
  "cid": {"title": "Zigbee sub-device node id (cid)", "type": "string", "description": "Only for Zigbee valves paired to a Tuya Zigbee gateway (e.g. QT-06Z). Device ID / IP / key are then the gateway's."},
  "invert": {"title": "Reverse valve state", "type": "boolean", "default": False, "description": "Turn on if water FLOWS when the device reports OFF. Flips what HOOBS/HomeKit show and what is sent, so the tile matches the water. Tuya: the plugin also holds the valve closed and re-closes it if it opens by itself. WARNING: no hardware failsafe when reversed - if HOOBS is down the valve can open when its own run timer ends."},
  "invertHoldMinutes": {"title": "Reversed valve: device run length to hold it closed (minutes)", "type": "integer", "default": 60},
  "countdownScale": {"title": "Countdown unit", "type": "integer", "default": 1, "oneOf": [{"title": "seconds", "enum": [1]}, {"title": "minutes", "enum": [60]}]},
  "dp": {"title": "Tuya switch DP", "type": "integer", "placeholder": 1},
  "countdownDp": {"title": "Tuya countdown DP (hardware failsafe, optional)", "type": "integer"},
  "tuyaVersion": {"title": "Tuya protocol version", "type": "string", "placeholder": "3.3",
                  "oneOf": [{"title": "3.1", "enum": ["3.1"]}, {"title": "3.3", "enum": ["3.3"]}, {"title": "3.4", "enum": ["3.4"]}, {"title": "3.5", "enum": ["3.5"]}]},
  "commandTopic": {"title": "Command topic", "type": "string"},
  "stateTopic": {"title": "State topic (optional)", "type": "string"},
  "stateJsonKey": {"title": "State JSON key (optional)", "type": "string"},
  "onUrl": {"title": "ON URL", "type": "string", "description": "{seconds} and {minutes} are replaced with the run time"},
  "offUrl": {"title": "OFF URL", "type": "string"},
  "method": {"title": "HTTP method", "type": "string", "default": "GET",
             "oneOf": [{"title": "GET", "enum": ["GET"]}, {"title": "POST", "enum": ["POST"]}, {"title": "PUT", "enum": ["PUT"]}]},
  "onBody": {"title": "ON body (optional)", "type": "string"},
  "offBody": {"title": "OFF body (optional)", "type": "string"},
  "statusUrl": {"title": "Status URL (optional)", "type": "string"},
  "statusJsonPath": {"title": "Status JSON path", "type": "string", "placeholder": "relay.on"},
  "statusOnValue": {"title": "Status value meaning ON", "type": "string", "placeholder": "true"},
  "address": {"title": "Bluetooth MAC address", "type": "string", "placeholder": "a4:c1:38:xx:xx:xx"},
  "name": {"title": "Bluetooth advertised name (if no MAC)", "type": "string"},
  "serviceUuid": {"title": "GATT service UUID", "type": "string"},
  "characteristicUuid": {"title": "GATT write characteristic UUID", "type": "string"},
  "onPayload": {"title": "ON payload (hex)", "type": "string", "description": "Tokens: {s8} {s16be} {s16le} {s32be} {m8} {m16be} {m16le}"},
  "offPayload": {"title": "OFF payload (hex)", "type": "string"},
  "writeWithoutResponse": {"title": "Write without response", "type": "boolean", "default": False},
  "keepConnected": {"title": "Keep BLE connection open", "type": "boolean", "default": False},
  "notifyUuid": {"title": "Notify characteristic UUID (optional, for state)", "type": "string"},
  "stateOnPayload": {"title": "Notify payload prefix meaning ON (hex)", "type": "string"},
  "stateOffPayload": {"title": "Notify payload prefix meaning OFF (hex)", "type": "string"}
}
zone = s['schema']['properties']['zones']['items']['properties']
zone['device'] = {"title": "Irrigation device", "type": "object", "properties": dev}

def f(key, cond=None, **kw):
    d = {"key": "zones[].device." + key, **kw}
    if cond: d["condition"] = c(cond)
    return d

Z2M = T + "==='zigbee' && (" + P + "||'zigbee2mqtt')==='zigbee2mqtt'"
DCZ = T + "==='zigbee' && " + P + "==='deconz'"
W = lambda proto, dflt=False: T + "==='wifi' && " + (("(" + P + "||'tuya')") if dflt else P) + "==='" + proto + "'"
BLE = T + "==='bluetooth'"
TUYA = "((" + T + "==='wifi' && (" + P + "||'tuya')==='tuya') || (" + T + "==='zigbee' && " + P + "==='tuya'))"

device_section = {
  "type": "section", "title": "Irrigation Device", "expandable": True, "expanded": True,
  "items": [
    f("type"),
    {"key": "zones[].device.protocol", "title": "Zigbee integration", "condition": c(T + "==='zigbee'"),
     "titleMap": [{"value": "zigbee2mqtt", "name": "Zigbee2MQTT"}, {"value": "deconz", "name": "deCONZ / Phoscon"}, {"value": "tuya", "name": "Tuya Zigbee gateway (Tuya / Smart Life app, e.g. QT-06Z)"}]},
    {"key": "zones[].device.protocol", "title": "WiFi integration", "condition": c(T + "==='wifi'"),
     "titleMap": [{"value": v, "name": n} for v, n in [("tuya", "Tuya / Smart Life (local, incl. Zigbee via Tuya gateway)"), ("shelly", "Shelly"), ("tasmota", "Tasmota"),
                  ("sonoff-diy", "Sonoff DIY / LAN mode"), ("mqtt", "Generic MQTT"), ("http", "Generic HTTP")]]},
    f("invert", T + " && " + T + "!=='virtual'"),
    f("deviceId", "(" + Z2M + ") || (" + DCZ + ") || " + TUYA + " || (" + W("sonoff-diy") + ")"),
    f("stateProperty", Z2M), f("onValue", "(" + Z2M + ") || (" + W("mqtt") + ")"),
    f("offValue", "(" + Z2M + ") || (" + W("mqtt") + ")"), f("useDeviceTimer", Z2M),
    f("host", "(" + T + "==='wifi' && ['tuya','shelly','tasmota','sonoff-diy'].includes(" + P + "||'tuya')) || " + TUYA),
    f("localKey", TUYA), f("cid", TUYA), f("dp", TUYA), f("countdownDp", TUYA), f("countdownScale", TUYA), f("invertHoldMinutes", "(" + TUYA + ") && d.invert === true"), f("tuyaVersion", TUYA),
    f("channel", T + "==='wifi' && ['shelly','tasmota','sonoff-diy'].includes(" + P + ")"),
    f("port", W("sonoff-diy")), f("generation", W("shelly")),
    f("username", T + "==='wifi' && ['shelly','tasmota'].includes(" + P + ")"),
    f("password", T + "==='wifi' && ['shelly','tasmota'].includes(" + P + ")"),
    f("commandTopic", W("mqtt")), f("stateTopic", W("mqtt")), f("stateJsonKey", W("mqtt")),
    f("onUrl", W("http")), f("offUrl", W("http")), f("method", W("http")), f("onBody", W("http")), f("offBody", W("http")),
    f("statusUrl", W("http")), f("statusJsonPath", W("http")), f("statusOnValue", W("http")),
    {"type": "help", "helpvalue": "<p>Find the values below with <code>node bin/discover.js ble</code> on the HOOBS Pi.</p>", "condition": c(BLE)},
    f("address", BLE), f("name", BLE), f("serviceUuid", BLE), f("characteristicUuid", BLE),
    f("onPayload", BLE), f("offPayload", BLE), f("writeWithoutResponse", BLE), f("keepConnected", BLE),
    f("notifyUuid", BLE), f("stateOnPayload", BLE), f("stateOffPayload", BLE)
  ]
}

form = s['form']
form[:] = [x for x in form if not (isinstance(x, dict) and str(x.get('title','')).startswith('Device Connections'))]
zones_idx = next(i for i, x in enumerate(form) if isinstance(x, dict) and x.get('key') == 'zones')
form.insert(zones_idx, {
  "type": "section", "title": "Device Connections (Zigbee / MQTT)", "expandable": True, "expanded": False,
  "items": ["owmVersion", "mqttUrl", "mqttUser", "mqttPass", "z2mBaseTopic", "deconzHost", "deconzApiKey"]})
zitems = form[zones_idx + 1]['items']
zitems[:] = [x for x in zitems if not (isinstance(x, dict) and (x.get('title') == 'Irrigation Device' or str(x.get('title', '')).startswith('Inline device')))]
zitems.insert(0, device_section)

# ---------------- Gateways / Devices registry ----------------
props["gateways"] = {"title": "Gateways", "type": "array", "items": {"type": "object", "properties": {
  "name": {"title": "Gateway name", "type": "string", "required": True, "placeholder": "Tuya Zigbee Gateway"},
  "type": {"title": "Gateway type (blank = Tuya)", "type": "string", "oneOf": [
    {"title": "Tuya Zigbee gateway (Tuya / Smart Life app)", "enum": ["tuya"]},
    {"title": "Zigbee2MQTT", "enum": ["zigbee2mqtt"]},
    {"title": "deCONZ / Phoscon", "enum": ["deconz"]},
    {"title": "MQTT broker", "enum": ["mqtt"]}]},
  "deviceId": {"title": "Gateway device ID (Tuya)", "type": "string"},
  "localKey": {"title": "Gateway local key (Tuya)", "type": "string"},
  "host": {"title": "Gateway IP (optional - blank = find on the LAN)", "type": "string"},
  "tuyaVersion": {"title": "Tuya protocol version", "type": "string", "oneOf": [{"title": v, "enum": [v]} for v in ["3.1", "3.3", "3.4", "3.5"]]},
  "mqttUrl": {"title": "MQTT broker URL", "type": "string", "placeholder": "mqtt://192.168.1.20:1883"},
  "mqttUser": {"title": "MQTT username", "type": "string"},
  "mqttPass": {"title": "MQTT password", "type": "string"},
  "z2mBaseTopic": {"title": "Zigbee2MQTT base topic", "type": "string", "placeholder": "zigbee2mqtt"},
  "deconzHost": {"title": "deCONZ host:port", "type": "string"},
  "deconzApiKey": {"title": "deCONZ API key", "type": "string"}}}}

devprops = {k: {kk: vv for kk, vv in v.items() if kk != "default"} for k, v in dev.items()}
devprops = {"name": {"title": "Device name", "type": "string", "required": True, "placeholder": "Orchard Valve",
                     "description": "Zones pick a device by this name"},
            "gateway": {"title": "Gateway name", "type": "string",
                        "description": "Name of a gateway above. Leave blank for a stand-alone WiFi / Bluetooth device."},
            **devprops}
props["devices"] = {"title": "Devices", "type": "array", "items": {"type": "object", "properties": devprops}}
zone["deviceName"] = {"title": "Device", "type": "string", "placeholder": "Orchard Valve",
                      "description": "Name of a device in the Devices section. Blank = HomeKit-only zone (no hardware yet)."}

def gc(expr):
    return {"functionBody": "const g = (model.gateways || [])[arrayIndices] || {}; const t = g.type || 'tuya'; return " + expr + ";"}
def dc(expr):
    return {"functionBody": "const d = (model.devices || [])[arrayIndices] || {}; const gw = !!(d.gateway && String(d.gateway).trim()); return " + expr + ";"}
G = lambda k, cond=None: ({"key": "gateways[]." + k, "condition": gc(cond)} if cond else "gateways[]." + k)
D = lambda k, cond=None: ({"key": "devices[]." + k, "condition": dc(cond)} if cond else "devices[]." + k)

gateways_form = {"key": "gateways", "type": "tabarray", "add": "Add gateway", "remove": "Delete",
  "title": "{{ value.name || 'Gateway ' + $index }}",
  "items": [{"type": "section", "title": "{{ value.name || 'Gateway ' + $index }}", "expandable": False, "items": [G("name"), G("type"),
    G("deviceId", "t === 'tuya'"), G("localKey", "t === 'tuya'"), G("host", "t === 'tuya'"), G("tuyaVersion", "t === 'tuya'"),
    G("mqttUrl", "t === 'zigbee2mqtt' || t === 'mqtt'"), G("mqttUser", "t === 'zigbee2mqtt' || t === 'mqtt'"),
    G("mqttPass", "t === 'zigbee2mqtt' || t === 'mqtt'"), G("z2mBaseTopic", "t === 'zigbee2mqtt'"),
    G("deconzHost", "t === 'deconz'"), G("deconzApiKey", "t === 'deconz'")]}]}

devices_form = {"key": "devices", "type": "tabarray", "add": "Add device", "remove": "Delete",
  "title": "{{ value.name || 'Device ' + $index }}",
  "items": [{"type": "section", "title": "{{ value.name || 'Device ' + $index }}", "expandable": False, "items": [D("name"), D("gateway"),
    D("cid", "gw"),
    D("deviceId", "true"),
    D("dp"), D("countdownDp"), D("countdownScale"),
    D("invert"), D("invertHoldMinutes", "d.invert === true"),
    D("stateProperty", "gw || d.protocol === 'zigbee2mqtt'"), D("useDeviceTimer", "gw || d.protocol === 'zigbee2mqtt'"),
    {"type": "section", "title": "Stand-alone device (no gateway)", "expandable": True, "expanded": False,
     "condition": dc("!gw"),
     "items": [D(k) for k in ["type", "protocol", "localKey", "host", "tuyaVersion", "channel", "port", "generation",
                              "username", "password", "onValue", "offValue", "commandTopic", "stateTopic", "stateJsonKey",
                              "onUrl", "offUrl", "method", "onBody", "offBody", "statusUrl", "statusJsonPath", "statusOnValue",
                              "address", "name", "serviceUuid", "characteristicUuid", "onPayload", "offPayload",
                              "writeWithoutResponse", "keepConnected", "notifyUuid", "stateOnPayload", "stateOffPayload"] if k != "name"]}]}]}

form[:] = [x for x in form if not (isinstance(x, dict) and (x.get('key') in ('gateways', 'devices') or x.get('title') in ('Gateways', 'Devices')))]
zi = next(i for i, x in enumerate(form) if isinstance(x, dict) and x.get('key') == 'zones')
form.insert(zi, {"type": "section", "title": "Devices", "expandable": True, "expanded": True, "items": [devices_form]})
form.insert(zi, {"type": "section", "title": "Gateways", "expandable": True, "expanded": True, "items": [gateways_form]})

zitems = form[zi + 2]['items']
zitems[:] = [x for x in zitems if x != "zones[].deviceName" and not (isinstance(x, dict) and x.get('key') == 'zones[].deviceName')]
zitems.insert(0, "zones[].deviceName")
for x in zitems:
    if isinstance(x, dict) and x.get('title') == 'Irrigation Device':
        x['title'] = 'Inline device (older setup - prefer the Devices section)'
        x['expanded'] = False


def _strip_grid(x):
    if isinstance(x, dict):
        x.pop('htmlClass', None)
        for v in x.values(): _strip_grid(v)
    elif isinstance(x, list):
        for v in x: _strip_grid(v)
_strip_grid(form)
s["footerDisplay"] = "Source and docs: https://github.com/DefaultUserNZ/homebridge-smart-irrigation-hw<br>Fork of homebridge-smart-irrigation by Mayank Tandon (MIT)."
json.dump(s, open(p, 'w'), indent=2, ensure_ascii=False)
print('ok', len(dev), 'device fields')
