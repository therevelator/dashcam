# OBD-II and engine alerts

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

Status: 🧪 not yet confirmed with a real adapter. Native Kotlin/Swift is compiled only in CI.

## Connection

- **BLE** adapters on Android and iPhone (CoreBluetooth). The serial service is found automatically (FFF0 / FFE0 / 18F0 / E7810A71…, then the first with notify + write). BLE adapters are **not** paired from the phone's Bluetooth settings; pick them in *Settings → OBD-II*.
- **Bluetooth classic** (SPP, ELM327 clones like "HH OBD Advanced"): Android only, 3 connection methods.
- `obd.transport`: `ble` or `classic` (iPhone always BLE).
- Reconnects on its own (backoff up to 30 s), and right away when the app comes to the front, when recording starts, or when battery voltage rises over 13.2 V (engine started). After a phone restart Android scans 6 s for the saved address.
- The car profile is read from the VIN, which journals and exports show only as its last 4 characters. Supported PIDs are discovered (0100 / 0120 / … / 01C0); no invented values.

## Values

- About 116 definitions / 106 standard J1979 PIDs, grouped (`src/lib/obd/pids.ts`, `OBD_GROUPS`). A missing sensor (NaN) is not shown. Declared PIDs without a formula are shown as raw hex.
- History: 20 minutes per value in memory; logged in the trip journal every 2 s.

## Polling budget

`src/lib/obd/budget.ts` (pure TS, checked by `node --experimental-strip-types tools/obd/check_obd.mts`).

- **Tiers** while a value is visible (widget, OBD screen, Live page): **A** fast values (RPM, speed, throttle, pedal, load, timing…) every 300 ms; **B** other engine values every 2 s; **C** temperatures, voltages, fuel level, counters every 10 s. Not visible: RPM and speed every 1 s (engine detection), coolant / oil / fuel rate / MAF / hybrid battery every 5 s, the rest every 20 s during a trip (trip report), otherwise not at all.
- **Multi-PID requests on CAN** (protocols 6–9): up to 6 PIDs in one request (`01 0C 0D 11 …`), only PIDs with a known fixed length; tier A goes together. A PID missing from grouped answers 3 times is asked alone; 3 empty grouped answers in a row → groups of 3, then one at a time, remembered per car (`noMultiPid`).
- **Adaptive**: round trip per request is averaged (EWMA). If the schedule needs more than 85 % of what the adapter can do, or the adapter returns more than 5 errors a minute, tiers B/C, background and trip reads are stretched ×2 / ×4 / ×8; back down when it's calm. Tier A is never stretched. Every change goes to the journal.
- More than 10 garbage answers a minute (`?`, `BUFFER FULL`, `STOPPED`, broken frames) → warm reset of the adapter.
- **Safety whitelist**: only AT commands and the read modes 01 / 03 / 07 / 09 / 0A, plus 04 (clear codes, only when the user asks). UDS write / routine / reset services can't be sent.
- The OBD screen shows the link quality under the status: ms per request, values per request, and whether slow values are stretched.

## Timestamps and quality

- Every value keeps the wall time (`at`, for charts) and a **separate OBD sample time on the monotonic clock** (`atMono`, ns): the midpoint between request and response, so it can be aligned with GPS / sensors and doesn't jump with clock changes.
- Raw response log (`src/lib/obd/obdLog.ts`, last ~40 000 rows in memory): one row per value with `t_req_mono_ns`, `t_resp_mono_ns`, `latency_ms` (half the round trip), PID, raw hex, decoded value (speed in m/s), and `q`. Format as in [schema.md](schema.md) `raw/obd.csv`: empty field = missing, never `NaN`. The evidence ZIP of a clip includes `obd.csv` when the rows for its interval are still in memory.
- **Quality** (`obdQuality`): `ok` while younger than 2× the period it's read at (min 1.5 s), then `stale`: shown dimmed in widgets and tagged *STALE* on the OBD screen.
- **Source** (`obdSource`): `ecu` (read from the car, standard formula), `adapter` (battery voltage measured by the adapter on pin 16, tagged *ADAPTER*), `calc` (l/100 km = fuel rate ÷ speed, both read from the car). Nothing is estimated: without PID 5E there is no fuel consumption (the MAF estimate was removed). The adapter voltage appears only while the car itself answers; an adapter alone in the socket shows no values, only the low-battery alert keeps watching it.
- `obdManifest()` gives the trip manifest block (transport, adapter, protocol, gateway, tier rates, latency, multi-PID, disconnects).

## Disconnects and CAN gateways

- **Link lost while driving** (GATT error, adapter pulled): the last values stay for 2 s, dimmed, then disappear (never frozen on screen). Journal entry "link lost while driving" with the reason, and "link back after N s" on reconnect; count and total downtime in the manifest. Reconnect backoff as above.
- **Security gateway (SGW)**: newer VW / Stellantis / FCA and many EVs answer only a few Mode 01 PIDs. If after 30 s of reading at most 20 % of the declared PIDs (and at least 5 declared) ever answered, the car is marked `gateway` (saved in the car profile, one notification): PIDs that don't answer are dropped after 2 tries instead of 5, the loop slows down (300 ms between cycles) and with the ignition off the ECU is retried every 60 s instead of 10 s. The OBD screen explains it.

## OBD screen

- Gauges with themes **neon / sport / classic / minimal** (`src/components/obd/Gauges.tsx`), charts for every value.
- Check a value to show it in the widgets and the overlay (`obd.hudKeys`). Pin = widget on the main screen, with ▲▼ ordering.
- On the camera screen: one switch (`obd.showInHud`), how many values (`obd.deckCount`, 4 / 6 / 8, the only limit in every theme) and the style (gauges / bars / numbers), all in *Settings → OBD-II → On the camera screen*. The switch is also in *Quick access*.

## In clips and photos

- Each clip's track stores OBD values per second; the overlay at export can include them (chosen per export).
- Trip PDF / CSV include OBD charts with min / average / max when the car answered; otherwise the section is missing.

## Engine problem alerts

`src/lib/obd/engineHealth.ts`. A pill at the top centre shows the problem with a recommendation even while driving:

| Severity | Examples | Recommendation |
|---|---|---|
| **Stop now** | P0217 overheating, P0524 oil pressure, P0298, P0218, P0234 overboost, P0AA6 HV insulation, confirmed misfires P0300–P0312 | stop safely |
| **Service** | unknown codes, pending misfires | you can continue, go to service |
| **Minor** | EVAP P0440–457, O2 sensors P0130–167, P0128, fuel level P0460–464 | you can continue |

Live thresholds (engine running):

- Coolant ≥ 112 °C for 10 s = stop; ≥ 106 °C for 30 s = service.
- Oil ≥ 135 °C = stop; ≥ 125 °C = service.
- Voltage < 12.4 V with RPM > 400 for 60 s = alternator not charging; > 15.3 V = overcharging.
- Oil pressure is not a standard PID; only the codes P0520–P0524.

Behaviour:

- MIL (PID 01) read every 30 s; codes (03 / 07) re-read on change, otherwise every 5 min.
- Serious problem: **5 loud beeps** once (Android: native alarm tones at max alarm volume, restored after; iPhone: `assets/alarm.wav`), the screen wakes up. It beeps again only if the problem goes away and comes back.
- `criticalBeepsOverMute` (default on): serious beeps play even when *Alerts* is muted.
- History of codes on the OBD screen (*Engine status*), up to 100 entries.
