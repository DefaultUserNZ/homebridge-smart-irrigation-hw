"""Summarise tinytuya's devices.json for Smart Irrigation config.

    python3 tools/tuya-summary.py /path/to/devices.json [snapshot.json]

Prints each Zigbee gateway and sub-device with the values a zone needs
(gateway id / IP / version, sub-device cid, switch + countdown DPs).
Local keys are NOT printed - copy the gateway's "key" from devices.json
straight into the HOOBS form.
"""
import json
import sys

devs = json.load(open(sys.argv[1]))
ips = {}
if len(sys.argv) > 2:  # optional tinytuya snapshot.json with scanned IPs
    for d in json.load(open(sys.argv[2])).get('devices', []):
        ips[d.get('id')] = (d.get('ip'), d.get('ver') or d.get('version'))

by_id = {d['id']: d for d in devs}
subs = [d for d in devs if d.get('node_id') or d.get('sub')]

for s in subs:
    gw = by_id.get(s.get('parent'), {})
    ip, ver = ips.get(gw.get('id'), (gw.get('ip'), gw.get('version')))
    print('=' * 70)
    print('Sub-device :', s.get('name'), '|', s.get('product_name') or s.get('model') or '', '| category', s.get('category'))
    print('  cid      :', s.get('node_id') or s.get('cid') or '(missing - re-run wizard)')
    print('Gateway    :', gw.get('name', '(parent not in list)'))
    print('  deviceId :', gw.get('id'))
    print('  host     :', ip or '(unknown - run: python3 -m tinytuya scan)')
    print('  version  :', ver or '3.3')
    print('  localKey :', '(in devices.json, %d chars - not shown)' % len(gw.get('key', '')))
    print('  Data points:')
    for dp, m in sorted((s.get('mapping') or {}).items(), key=lambda kv: (0, int(kv[0])) if str(kv[0]).isdigit() else (1, str(kv[0]))):
        code = m.get('code', '')
        hint = ''
        if m.get('type') == 'Boolean' and ('switch' in code or 'valve' in code or code == 'water_control'):
            hint = '  <- likely "Tuya switch DP"'
        elif 'countdown' in code or 'irrigation_time' in code or code.endswith('_time'):
            unit = (m.get('values') or {}).get('unit', '') if isinstance(m.get('values'), dict) else ''
            hint = '  <- likely "countdown DP" (unit: %s)' % (unit or '?')
        print('    %-4s %-28s %-8s %s%s' % (dp, code, m.get('type', ''), json.dumps(m.get('values', ''))[:60], hint))
if not subs:
    print('No Zigbee sub-devices found. Devices in file:', ', '.join(d.get('name', d['id']) for d in devs))
