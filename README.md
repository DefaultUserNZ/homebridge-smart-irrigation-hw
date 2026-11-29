# homebridge-smart-irrigation-connecteddevicehardware

[![npm](https://img.shields.io/npm/v/homebridge-smart-irrigation-connecteddevicehardware)](https://www.npmjs.com/package/homebridge-smart-irrigation-connecteddevicehardware) [![test](https://github.com/DefaultUserNZ/homebridge-smart-irrigation-hw/actions/workflows/test.yml/badge.svg)](https://github.com/DefaultUserNZ/homebridge-smart-irrigation-hw/actions/workflows/test.yml)

**Climate-adaptive irrigation for HomeKit that drives real valves.** Zigbee, WiFi or Bluetooth valves, set up once and assigned to zones, controlled from HOOBS / Homebridge with weather-based (evapotranspiration) scheduling.

> Fork of [homebridge-smart-irrigation](https://github.com/MTry/homebridge-smart-irrigation) 1.7.2 by Mayank Tandon (MIT). The scheduling and ETo maths are unchanged; the original only exposed *virtual* valves that you had to mirror with HomeKit automations. This version switches the hardware itself. It keeps the original `SmartSprinklers` accessory name, so existing configs work unchanged.

## What's new in 2.0

| Area | Change |
|---|---|
| **Real devices** | Zigbee (Tuya Zigbee gateway, Zigbee2MQTT, deCONZ), WiFi (Tuya local, Shelly, Tasmota, Sonoff DIY, MQTT, HTTP), Bluetooth LE (generic GATT) |
| **Gateways → Devices → Zones** | Set a hub up once, add each valve with the gateway it is paired to, and pick the valve by name in each zone. Valves on one Tuya gateway share its single local connection |
| **Confirmed state** | HomeKit shows what the valve *reports*, not what was requested. Unconfirmed commands are re-sent once, then rolled back with an error |
| **Reverse valve state** | Per-device toggle for valves that flow when they report "off". For Tuya valves the plugin also holds the valve closed and re-closes it if it opens by itself |
| **Safety** | Every run auto-closes (including manual Home-app runs); device-side failsafe timers where supported; valves closed on HOOBS shutdown; duplicate taps from several Home hubs reach the valve once |
| **Weather** | OpenWeatherMap One Call 3.0, with automatic fallback to the **free** 5-day forecast when the key has no One Call subscription. API key never written to logs |
| **HomeKit tiles** | The Irrigation tile is the schedule on/off and stays in step with the Master switch; remaining-time overflow fixed |
| **Robustness** | Reconnects to gateways after Wi-Fi drop-outs (including at startup); finds Tuya gateways on the LAN by ID (no static IP needed) |
| **Upstream fixes** | `verbosed` / `exposeControls` could not be turned off; zones 9-16 remaining time; HOOBS configs saved without zone defaults never watered; `recheckTime` saved as a string |

## Configuration

See [`examples/config.example.json`](examples/config.example.json) for a complete example.

```json
"gateways": [
  { "name": "Tuya Zigbee Gateway", "type": "tuya", "deviceId": "<gateway id>", "localKey": "<gateway local key>", "tuyaVersion": "3.3" }
],
"devices": [
  { "name": "Back Garden Valve", "gateway": "Tuya Zigbee Gateway", "cid": "<valve node id>",
    "dp": 2, "countdownDp": 104, "countdownScale": 60, "invert": false },
  { "name": "Front Lawn Shelly", "type": "wifi", "protocol": "shelly", "host": "192.168.1.60", "channel": 0 }
],
"zones": [
  { "zoneName": "Back Garden", "deviceName": "Back Garden Valve", "...": "watering settings as before" },
  { "zoneName": "Front Lawn",  "deviceName": "Front Lawn Shelly" }
]
```

* A zone with no `deviceName` is HomeKit-only (the original behaviour).
* Names are case-insensitive. A renamed device is still found if only one device matches; ambiguous or unknown names are logged with the list of valid names.
* Older configs with an inline `device` block inside a zone still work.

### Gateway types

| `type` | Fields | Devices on it need |
|---|---|---|
| `tuya` (default) | `deviceId`, `localKey`, optional `host`, `tuyaVersion` | `cid` (Zigbee node id), `dp`, optional `countdownDp` / `countdownScale` |
| `zigbee2mqtt` | `mqttUrl`, `mqttUser`, `mqttPass`, `z2mBaseTopic` | `deviceId` = friendly name, optional `stateProperty` (`state_l1` …), `useDeviceTimer` |
| `deconz` | `deconzHost`, `deconzApiKey` | `deviceId` = light id |
| `mqtt` | `mqttUrl`, `mqttUser`, `mqttPass` | `commandTopic`, optional `stateTopic`, `onValue` / `offValue` |

### Stand-alone devices (no gateway)

| `type` / `protocol` | Key fields |
|---|---|
| `wifi` / `tuya` | `deviceId`, `localKey`, `dp`, optional `countdownDp` |
| `wifi` / `shelly` | `host`, `channel` (Gen 1 and Gen 2+ auto-detected) |
| `wifi` / `tasmota` | `host`, `channel` |
| `wifi` / `sonoff-diy` | `host`, optional `channel` for multi-channel units |
| `wifi` / `http` | `onUrl`, `offUrl` (`{seconds}` / `{minutes}` substituted), optional `statusUrl` |
| `bluetooth` / `gatt` | `address`, `serviceUuid`, `characteristicUuid`, `onPayload`, `offPayload` (hex) |

### Getting Tuya ids, keys and data points

```bash
pip install tinytuya && python3 -m tinytuya wizard          # needs a Tuya IoT developer project linked to your app account
python3 tools/tuya-summary.py devices.json snapshot.json   # gateway / cid / DPs, keys hidden
```

Example: the **QT-06Z** Zigbee water valve uses DP `2` (start/stop) and DP `104` (run length, minutes). DP `1` does *not* open it. DP 104 also caps every run, so set `countdownDp: 104, countdownScale: 60`.

### Reverse valve state (`invert`)

Turn on only if water **flows when the device reports off**. HomeKit then shows the real water state and commands are flipped. For Tuya valves, "closed" becomes a long device run (`invertHoldMinutes`, default 60) that the plugin re-closes whenever it ends.

**Warning:** a reversed valve has no hardware failsafe. If HOOBS, the Pi or the gateway is down for longer than the hold time, the valve can stay open. Fixing the valve is always better.

## Tools

```bash
node bin/discover.js zigbee mqtt://broker:1883        # Zigbee2MQTT devices and their switchable state property
node bin/discover.js tuya-scan 20                     # Tuya devices / gateways broadcasting on the LAN
TUYA_KEY=... node bin/discover.js tuya-dps --id <gateway id> --cid <node id>   # watch a valve's DPs live
node bin/discover.js ble 20                           # Bluetooth LE scan
node bin/discover.js ble-inspect <mac>                # GATT services and characteristics
node bin/discover.js test '<device json>' 5           # open a valve for 5 s
```

Tuya gateways accept one local connection at a time, so run the tools while the bridge is stopped.

## Installing

**HOOBS:** Bridges → your bridge → *Add More Plugins* → search **`homebridge-smart-irrigation-connecteddevicehardware`** → install.
**Homebridge UI:** Plugins → search the same name.
**Command line:** `npm install -g homebridge-smart-irrigation-connecteddevicehardware`

### Moving from the original `homebridge-smart-irrigation`

Both plugins register the `SmartSprinklers` accessory, so **don't have both installed in the same bridge**.

1. Copy your current plugin config (HOOBS: plugin → Configuration → *Enter Advanced Mode* → select all → copy) and keep it somewhere safe; uninstalling can remove it.
2. Uninstall `homebridge-smart-irrigation` from the bridge.
3. Install `homebridge-smart-irrigation-connecteddevicehardware` in the **same** bridge and paste your config back. Saved switch states (master / recheck) carry over.
4. Add `gateways` / `devices` and a `deviceName` per zone, or keep inline `device` blocks.

The HOOBS visual editor has trouble with lists of zones, gateways and devices (it can add empty entries), so use **Advanced Mode** for those sections and check each appears once before saving.

### Local builds

```bash
npm pack                                                         # -> homebridge-smart-irrigation-connecteddevicehardware-<version>.tgz
scp homebridge-smart-irrigation-connecteddevicehardware-*.tgz install-on-hoobs.sh hoobs@<hoobs-ip>:~/
ssh hoobs@<hoobs-ip> 'bash ~/install-on-hoobs.sh'               # backs up, builds, swaps in; --rollback restores 1.7.2
```

## Development

```bash
npm install
npm test            # node:test, no hardware needed
```

The tests run the plugin against real HAP services with mock Shelly / Tasmota / Sonoff / HTTP devices, an in-process MQTT broker acting as Zigbee2MQTT, a fake Tuya Zigbee gateway speaking the real encrypted protocol, and a fake OpenWeatherMap.

`config.schema.json` is generated: edit `tools/patch-schema.py` and run `python3 tools/patch-schema.py config.schema.json`.

## Licence

MIT, same as the original. Original work © 2021 Mayank Tandon.

---

# Original documentation (1.7.2)

The scheduling, ETo, notification and solar-radiation settings below are unchanged.



<p align="center"><a href="https://github.com/MTry/homebridge-smart-irrigation"><img src="https://raw.githubusercontent.com/MTry/homebridge-smart-irrigation/master/branding/logo.png" height="160"></a></p>

<span align="center">

# Homebridge Smart Irrigation

<p align="center"><a href="https://openweathermap.org/"><img src="https://raw.githubusercontent.com/MTry/homebridge-smart-irrigation/master/branding/logo_white_cropped.png" height="52"></a> <a href="https://github.com/MTry/homebridge-smart-irrigation"><img src="https://raw.githubusercontent.com/MTry/homebridge-smart-irrigation/master/branding/email.png" height="52"></a> <a href="https://pushover.net"><img src="https://raw.githubusercontent.com/MTry/homebridge-smart-irrigation/master/branding/icon-256.png" height="55"></a> <a href="https://www.pushcut.io/"><img src="https://raw.githubusercontent.com/MTry/homebridge-smart-irrigation/master/branding/SCOM0927-180.png" height="53"></a></p>

[![verified-by-homebridge](https://badgen.net/badge/homebridge/verified/purple)](https://github.com/homebridge/homebridge/wiki/Verified-Plugins)<br>[![npm](https://badgen.net/npm/dt/homebridge-smart-irrigation)](https://www.npmjs.com/package/homebridge-smart-irrigation) [![github](https://badgen.net/github/release/MTry/homebridge-smart-irrigation)](https://www.npmjs.com/package/homebridge-smart-irrigation) [![github](https://badgen.net/npm/license/homebridge-smart-irrigation?color=red)](https://github.com/MTry/homebridge-smart-irrigation)<br>[![JavaScript Style Guide](https://img.shields.io/badge/code_style-standard-brightgreen.svg)](https://standardjs.com) [![github](https://badgen.net/github/last-commit/MTry/homebridge-smart-irrigation)](https://github.com/MTry/homebridge-smart-irrigation)<br>[![Discord](https://img.shields.io/discord/432663330281226270?logo=discord&style=social)](https://discord.com/channels/432663330281226270/832814985343926365) [![Subreddit subscribers](https://img.shields.io/reddit/subreddit-subscribers/homebridge?style=social)
](https://www.reddit.com/r/homebridge/)


</span>

## Description

Turn any electrical irrigation valve into a smart-valve.. or run your pumps on a smart schedule based on your climate!

This [Homebridge](https://github.com/nfarina/homebridge) plugin exposes a multi-zone irrigation sprinkler <b>dummy control system</b> to Apple's [HomeKit](http://www.apple.com/ios/home/).

Although a <i>dummy</i>, it brings smarts of an <b>evapotranspiration</b>[<b>ET<sub>o</sub></b>] based climate/plant adaptive irrigation controller with the use of [OpenWeatherMap API](https://openweathermap.org/api). All parameters can be configured from the Homebridge UI and the plugin offers granular control specific to every zone's individual requirements.

The plugin can optionally email you, and/or send you push notifications through [Pushover](https://pushover.net) and [Pushcut](https://www.pushcut.io/), with the watering schedule it has calculated, or when a watering run is completed, along with the next 7-day weather forecast.

Added option to expose system controls to Homekit allowing a user to enable/disable irrigation, rechecks, push and email notifications from within the Home App. Associated `WaterLevel` Characteristic shows the `%` of watering cycle remaining.

## Why?
Searching for an irrigation or sprinkler control plugin never showed any suitable option for my needs. The one that came closest, and is the ***inspiration and basis*** for this plugin is [Tom Rodrigues's](https://github.com/Tommrodrigues) [homebridge-web-sprinklers](https://github.com/Tommrodrigues/homebridge-web-sprinklers). But like many others, I didn't have the http hardware for it to control, or the inclination to rig it! What I did have access to, were some solenoid valves which I could power from a smart socket that was exposed to Homekit. So I stripped the code to just expose the dummy sprinkler accessories, reworked the irrigation logic - and then, one thing led to another.. in my quest to achieve a more granular control and incorporate more irrigation science to create a *climate adaptive irrigation controller*.

## Basic use case..
1. Configure the plugin to expose the required number sprinkler accessories(zones)
2. Use the Eve app or another Homekit controller app to configure ***ANY*** other smart plug or outlet in your Homekit ecosystem to follow the state of the above exposed sprinklers
3. The smartplug/outlet/valve in their simplest configuration could be just driving the power of any solenoid valve that controls watering to a zone

## Installation

1. Install [Homebridge](https://github.com/nfarina/homebridge#installation-details)
2. Install this plugin: 
    - **Homebridge Config UI X:** Search for ***homebridge-smart-irrigation*** plugin and install
    - **Manually:** Run `sudo npm install -g homebridge-smart-irrigation` from the terminal
3. Sign up at the [OpenWeatherMap website](https://openweathermap.org/api) and retrieve your API key (if you want adaptive control). The free tier allows 1000 API calls a day and this plugin will make no more than a couple on any day!
4. Gather the mean daily Solar Radiation figures for your location in kWh/day. Please read the settings section for more details
5. Configure the settings
6. Use the Eve app or any other Homekit controller app to setup automations for your smartplug or outlet to follow the state of the zones exposed by the plugin

## Operating Principle

One of the primary factors affecting the water demand of plants is <b>evapotranspiration</b>, also denoted as <b>ET<sub>o</sub></b> and expressed in <i>mm</i>. While the subject of irrigation is one of extensive global research and there is no end to the extent of complication one can end up with, this plugin chooses to focus on three - <b>ET<sub>o</sub></b>, <b>local rain</b> and the <b>crop characteristics</b> of each of the zones configured. 

<b>ET<sub>o</sub></b> is calculated using the [<i>Penman-Monteith Evapotranspiration (FAO-56) Method</i>](https://edis.ifas.ufl.edu/pdffiles/ae/ae45900.pdf). Those interested in a deeper understanding of the principles may head to this excellent resource of [FAO](http://www.fao.org/3/X0490E/x0490e00.htm#Contents). The factors used include the following <b><i>(daily)</i></b>:
1. Min/Max Temperatures
2. Mean RH
3. Wind speed
4. Shortwave Solar Radiation <i>[more on this later..]</i>
5. Atmospheric Pressure (barometric)
6. Latitude
7. Elevation
8. Julian day

<b>Rain</b> is derived from [OpenWeatherMap API](https://openweathermap.org/api) along with some of the factors above using the `latitude` and `longitude` configured.

<b>Crop characteristics</b> use some of the understanding gained from the website of [University of California, Division of Agriculture and Natural Resources](https://ucanr.edu/sites/UrbanHort/Water_Use_of_Turfgrass_and_Landscape_Plant_Materials/) and particularly from this document for [calculating drip irrigation schedules](https://ucanr.edu/sites/scmg/files/30917.pdf). Specifically, it utilises the following based on the conditions of the particular zone being irrigated:
1. Crop coefficients [0.1 - 0.9] based on the type of plants [Read here!](https://ucanr.edu/sites/UrbanHort/Water_Use_of_Turfgrass_and_Landscape_Plant_Materials/Plant_Factor_or_Crop_Coefficient__What’s_the_difference/)
2. Planting Density [0.5 - 1.3]
3. Exposure Factor [0.5 - 1.4] based on the zone's microclimate

Additionally, information about the number of drip emitters, their discharge rate, area irrigated and efficiency is considered with the above factors.

## Operating Logic & Scheduling

If `masterDisable` is not checked, the plugin will calculate the total watering durartion and check if watering can be completed today before sunrise or by the time as specified in `sunriseOffset`. If not, it will schedule the irrigation for the next day. Regardless of `masterDisable` it will gather the weather information and also send a notification email if `emailEnable` is set.

Forecasted low and high temperature higher than their respective thresholds must be met for the day being scheduled.

If `adaptive` watering is disabled for a zone, but scheduling remains `enabled`, the zone will be watered for the number of minutes specified by `defDuration` and not factor any other calculations.

The plugin schedules asynchronous zone watering - cycling sequentially through all the scheduled zones needing water one at a time and repeats the process the number of times specified by `cycles`.

Start times will vary daily as a result of changing sunrise times as well as the calculated watering time based on the weather factors.
> `recheckTime` instructs the plugin to reassess the watering times based on the most current forecast available `15`, `30` or `60` minutes prior to the scheduled run - if this is of no use to you set it to `0`. But for many living in tropical regions where climate modeling is far too complex to give accurate forecasting, this can be helpful as the forecasts change frequently or significantly.

1. Gather weather forecast for the next 7-day period
2. Using the above and Solar Radiation data, calculate projected <b>ET<sub>o</sub></b> for the next 7 days
3. If the zone is `enabled` & `adaptive`, calculate the total <b>ET<sub>o</sub></b> until the next watering day
4. If `rainFactoring` is enabled, calculate the total projected rainfall till the zone's next watering day
5. Calculate the net irrigation requirement of a zone based on total <b>ET<sub>o</sub></b> and total rain ***till the zone's next watering schedule***
6. Calculate zone specific time required based on that zone's irrigation infrastructure and crop profile
7. Schedule the watering run and send notification email if `emailEnable`
8. Reassess `recheckTime` minutes before the scheduled run

## Example config block:

```json
{
            "accessory": "SmartSprinklers",
            "name": "Irrigation",
            "exposeControls": true,
            "verbosed": true,
            "masterDisable": false,
            "recheckTime": 15,
            "latitude": 25.009243,
            "longitude": 77.73491,
            "altitude": 390,
            "keyAPI": "yOuR_OWM_key",
            "cycles": 2,
            "sunriseOffset": 0,
            "lowThreshold": 8,
            "highThreshold": 18,
            "emailEnable": true,
            "senderName": "💦 Irrigation Control",
            "senderEmail": "someone@yourmail.com",
            "sendTo": "someone@yourmail.com",
            "smtpHost": "smtp.gmail.com",
            "smtpPort": 587,
            "portSecure": false,
            "userID": "someone@yourmail.com",
            "userPwd": "password",
            "pushEnable": true,
            "userPO": "your---user---key",
            "tokenPO": "your---app---token",
            "devicePO": "iphone",
            "priorityPO": 0,
            "soundPO": "pushover",
            "pcEnable": true,
            "pcKey": "abcdXXXXabcd",
            "pcDevices": "iPad,iPhone",
            "pcWeatherChecked": "Test Checked",
            "pcWeatherCheckedSound": "system",
            "pcWateringStart": "Test Start",
            "pcWateringStartSound": "system",
            "pcWateringEnd": "Test End",
            "pcWateringEndSound": "jobDone",
            "JanRad": 5.4,
            "FebRad": 6.3,
            "MarRad": 7,
            "AprRad": 7.3,
            "MayRad": 7.2,
            "JunRad": 5.7,
            "JulRad": 5,
            "AugRad": 5.1,
            "SepRad": 5.5,
            "OctRad": 5.7,
            "NovRad": 5.2,
            "DecRad": 5,
            "zones": [
                {
                    "zoneName": "Flowerbed",
                    "enabled": true,
                    "adaptive": true,
                    "rainFactoring": true,
                    "defDuration": 30,
                    "maxDuration": 60,
                    "rainThreshold": 2.5,
                    "tweakFactor": 100,
                    "dripLPH": 8,
                    "dripNos": 23,
                    "dripArea": 2.7,
                    "efficiency": 100,
                    "cropCoef": 0.6,
                    "plantDensity": 1.1,
                    "expFactor": 1,
                    "wateringMonths": [
                        "Jan",
                        "Feb",
                        "Mar",
                        "Apr",
                        "May",
                        "Jun",
                        "Jul",
                        "Aug",
                        "Sep",
                        "Oct",
                        "Nov",
                        "Dec"
                    ],
                    "wateringWeekdays": [
                        "Sunday",
                        "Monday",
                        "Tuesday",
                        "Wednesday",
                        "Thursday",
                        "Friday",
                        "Saturday"
                    ]
                },
                {
                    "zoneName": "Pots",
                    "enabled": true,
                    "adaptive": true,
                    "rainFactoring": true,
                    "defDuration": 10,
                    "maxDuration": 30,
                    "rainThreshold": 2.5,
                    "tweakFactor": 100,
                    "dripLPH": 2,
                    "dripNos": 1,
                    "dripArea": 0.05,
                    "efficiency": 100,
                    "cropCoef": 0.6,
                    "plantDensity": 0.5,
                    "expFactor": 0.9,
                    "wateringMonths": [
                        "Jan",
                        "Feb",
                        "Mar",
                        "Apr",
                        "May",
                        "Jun",
                        "Jul",
                        "Aug",
                        "Sep",
                        "Oct",
                        "Nov",
                        "Dec"
                    ],
                    "wateringWeekdays": [
                        "Sunday",
                        "Tuesday",
                        "Thursday",
                        "Friday"
                    ]
                }
            ]
        }
```

## Primary Setup
>**Expose Controls** - `exposeControls` - exposes up to 5 additional *related* `switch` services allowing a user basic control of the system from within the Home App:
> - **Master:** If exposed, this switch allows enabling or disabling irrigation. When disabled it will cancel any scheduled watering cycles - although the system will continue routine weather checks(and notifications if enabled). Re-enabling will trigger recalculation and rescheduling.
> - **Recheck:** This is exposed ***only*** if the `recheckTime` has been set to a non-zero value. When disabled it will cancel any scheduled rechecks - although the system will proceed with the scheduled watering cycles. Re-enabling will trigger recalculation and rescheduling.
> - **Email Notify:** This is exposed ***only*** if `emailEnable` has been set. Enable/disable email notifications.
> - **Pushover Notify:** This is exposed ***only*** if `pushEnable` has been set. Enable/disable Pushover notifications.
> - **Pushcut Notify:** This is exposed ***only*** if `pcEnable` has been set. Enable/disable Pushcut notifications.

>These `switch` settings are persistent across plugin/Homebridge restarts, so you shouldn't have to reset your preferences in the Home App!

| Key | Description | Default |
| --- | --- | --- |
| `name` | Name that appears in the Home app | N/A |
| `exposeControls` | Expose controls to Homekit | `true` |
| `verbosed` | Verbose Calculations and Extended Climate data | `true` |
| `masterDisable` | Disable scheduling all irrigation | `false` |
| `recheckTime` | Reassess - minutes before runtime | `0` |
| `cycles` | Number of cycles per watering run | `2` |
| `sunriseOffset` | Minutes before sunrise that watering should get over by | `0` |
| `lowThreshold` | Skip scheduling when forecasted minimum temperature falls below this | `5` |
| `highThreshold` | Skip scheduling when forecasted maximum temperature stays below this | `10` |
| `keyAPI` | Your OpenWeatherMap API Key | N/A |
| `latitude` | Enter the latitude in decimals including '-' if in the southern hemisphere | N/A |
| `longitude` | Your decimal longitude | N/A |
| `altitude` | Enter the altitude in meters | `0` |

## Email Notifications Setup
Currently this supports basic authentication. If using Gmail, you will need to go to the security settings of your account to enable less secure app access. *It might be best to create a specific ID for this purpose to avoid security risks to your main account!*

| Key | Description | Default |
| --- | --- | --- |
| `emailEnable` | Enable Notifications | `false` |
| `senderName` | Sender Name | N/A |
| `senderEmail` | Sender Email ID | N/A |
| `sendTo` | Receiver Email ID | N/A |
| `smtpHost` | SMTP Host | N/A |
| `smtpPort` | SMTP Port | N/A |
| `portSecure` | Secure Port | `false` |
| `userID` | SMTP Username | N/A |
| `userPwd` | SMTP Password | N/A |

## Pushover Notifications Setup
Push notifications using [Pushover](https://pushover.net/) are supported.

| Key | Description | Default |
| --- | --- | --- |
| `pushEnable` | Enable Push Notifications | `false` |
| `userPO` | Your user key | N/A |
| `tokenPO` | Your application token | N/A |
| `devicePO` | Receiving devices | `all` |
| `priorityPO` | Message Priority | `0` |
| `soundPO` | Notification sound | `pushover` |

## Pushcut Notifications Setup
Push notifications using [Pushcut](https://www.pushcut.io/) are supported. While HomeKit automations and shortcuts can always be triggered based on service or zone states, this opens up a host of possibilities! Do note that this operates in a slightly different manner compared to [Pushover](https://pushover.net/). Notifications are sent for the following events:
 - **Weather Check:** This is the notification defined by you in the Pushcut App which will receive a weather check notification with one of two `input` strings [`Scheduled` / `Not Scheduled`]. **This is a compulsory field if Pushcut is enabled.**
 - **Watering Start:** This is the notification defined by you to receive the watering start notification - if left blank, this notification will be sent to your "Weather Check" notification. The `input` string attached to this notification is the watering duration in minutes.
 - **Watering End:** This is the notification defined by you to receive the watering end notification - if left blank, this notification will be sent to your "Weather Check" notification.

 This also meaans that on completion of a watering run, 2 notifications **Weather Check** & **Watering End** will be sent.

| Key | Description | Default |
| --- | --- | --- |
| `pcEnable` | Enable Pushcut Notifications | `false` |
| `pcKey` | Your API key | N/A |
| `pcDevices` | Device list seperated by comma - **WITHOUT SPACE after comma!** | `all` |
| `pcWeatherChecked` | Your "Weather Checked" notification name | N/A |
| `pcWeatherCheckedSound` | Notification sound | `system` |
| `pcWateringStart` | Your "Watering Start" notification name | N/A |
| `pcWateringStartSound` | Notification sound | `system` |
| `pcWateringEnd` | Your "Watering End" notification name | N/A |
| `pcWateringEndSound` | Notification sound | `jobDone` |

## Monthly data of Mean Daily Solar Radiation [kWh/day]

There are several sources but the one that I used is [Weatherspark](https://weatherspark.com). Search for your location. Scroll to the bottom of the page to the Solar Energy section and note the figures for each month(the months are clickable!) in kWh/day which is the daily mean figure for the month. Feel free to use an alternate source that you trust but keep in mind the unit of measurment - **kWh/day**!

Going forward, it will be great to extract live daily shortwave radiation data/forecast through an API instead of relying on historical averages.. hopefully will get there soon!

| Key | Description | Default |
| --- | --- | --- |
| `xxxRad` | Mean Daily Solar Radiation [kWh/day] for the month `xxx`| `6` |

## Zones setup
This is where multiple zones can be configured - with a limit of `16 zones` at the moment.
> **Crop Coefficient** - [Read here for reference!](https://ucanr.edu/sites/UrbanHort/Water_Use_of_Turfgrass_and_Landscape_Plant_Materials/Plant_Factor_or_Crop_Coefficient__What’s_the_difference/)<br>
This is based on the crop type or species and their water needs. [`0.1 - 0.9`]

> **Planting Density**<br>
> Low—sparse: `0.5 - 0.9`<br>
> Average—moderate coverage: `1`<br>
> High--complete coverage: `1.1 - 1.3`<br>

> **Exposure Factor**<br>
> The microclimate or exposure factor [`0.5 - 1.4`]<br>
Average--open field: `1.0`<br>
Low--moderate wind, part sun: `0.5 - 0.9`<br>
High--stronger winds and greater exposure: `1.1 - 1.4`<br>
*A protected, shady location would use a lower factor.*

| Key | Description | Default |
| --- | --- | --- |
| `zoneName` | Friendly zone name | N/A |
| `enabled` | Zone Enabled | `true` |
| `adaptive` | Climate Adaptive Zone | `true` |
| `rainFactoring` | Factor rain amount in watering & respect the set threshold to skip irrigation for this zone| `true` |
| `defDuration` | Default zone duration in minutes when not adaptive [max `180`] | `20` |
| `maxDuration` | Maximum duration settable in minutes [max `180`]| `30` |
| `rainThreshold` | Rain Threshold[`mm`] above which watering skipped for this zone | `2.5` |
| `tweakFactor` | The *human* factor to *tweak* proposed watering in `%` [`max:200`] | `100` |
| `dripLPH` | Drip emitter discharge rate in LPH (of a single emitter)| `2` |
| `dripNos` | Number of drip emitters used in this zone | `1` |
| `dripArea` | Irrigation area in `m`<sup>`2`</sup>| `1` |
| `efficiency` | Irrigation system efficiency  - usually `90%` for drip | `90` |
| `cropCoef` | Crop Coefficient [`0.1 - 0.9`] | `0.5` |
| `plantDensity` | Plantation Density [`0.5 - 1.3`] | `1` |
| `expFactor` | Exposure Factor [`0.5 - 1.4`] | `1` |
| `wateringWeekdays` | Weekdays to water - *at least 1!* | ALL |
| `wateringMonths` | Watering Months - *uncheck to skip watering in that month* | ALL |

## Notes & Suggestions

- For any of the smart outlets/sockets you intend to use by following the zone states for driving irrigation valves, do setup an additional automation in Homekit to switch them off after a preset time - this can be a kind of failsafe in case the plugin crashes for any reason and leaves the zone turned on indefinately.

- The plugin pairs very well with multi-channel devices such as the 4CHPRO from Sonoff which has dry contacts to relay low voltage AC/DC to control solenoid valves and also has a wide operating voltage range. I use 2 of these mounted in an IP65 outdoor enclosure to run a 8-zone 12VDC configuration. The plugin used to expose the 4CHPRO is [homebridge-ewelink](https://github.com/bwp91/homebridge-ewelink) plugin from [Ben](https://github.com/sponsors/bwp91), who somehow manages to squeeze more than 24 hours in a day giving support, adding features and fixing bugs!

- Maximum run time up to 5 hours with each zone upto 3 hours can be set. `defDuration` & `maxDuration` can be upto `180` minutes.

- If you are using a zone to water a set of pots, each with a single drip emitter, a reasonable way to configure would be to set `dripArea` as the area of a single pot and `dripNos` to `1`. The rest of the zone settings to be configured as per requriement.

- If you are using a zone to water in a protected space, consider disabling `rainFactoring` for that zone - since the plants never receive any rainfall, and the reduction in  <b>ET<sub>o</sub></b> is already factored in calculating the zone timing, you should be good to go!

- Use `tweakFactor` to modulate what the system calculates as the requirement for a zone. Do start with 100%, which means no change and then go lower or higher based on whether you feel the system is overestimating or underestimating the zone's water requirement.

- The `Set Duration` of the service is set at the total watering duration on every calculation. The individual zones are set at the corresponding zone's ***single-cycle time***. When the watering run starts, the `Remaining Duration` of the service counts down to `0` through the runtime while the active zone displays the `Remaining Duration` of that cycle.

## Way forward..

- [ ] Use live daily shortwave solar radiation data/forecast through an API instead of relying on having to feed historical averages.. the only  service I am aware of which has a free option is [Solcast](https://solcast.com/solar-radiation-data/) which offers 10 API calls a day. Any suggestions if its worth doing this?

- [ ] Integrate Telegram notifications

- [ ] Integration of FakeGato

- [ ] Prettier HTML email notifications!

## Support/Contribution

A ⭐️ star would be great!

I dont have a great deal of programming experience so the biggest help and contribution you can make is helping with the code or "Way forward.." items!

If financial contribution is on your agenda, may I humbly redirect you to [Homebridge](https://github.com/nfarina/) which makes this community possible. Also consider supporting several fine developers who offer an incredible amount of their time and effort in supporting the community and creating extraordinary plugins.