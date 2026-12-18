# OBD-II and engine alerts

Status: 🧪 not yet confirmed with a real adapter. Native Kotlin/Swift is compiled only in CI.

## Connection

- **BLE** adapters on Android and iPhone (CoreBluetooth). The serial service is found automatically (FFF0 / FFE0 / 18F0 / E7810A71…, then the first with notify + write). BLE adapters are **not** paired from the phone's Bluetooth settings; pick them in *Settings → OBD*.
- **Bluetooth classic** (SPP, ELM327 clones like "HH OBD Advanced"): Android only, 3 connection methods.
- `obd.transport`: `ble` or `classic` (iPhone always BLE).
- Reconnects on its own (backoff up to 30 s), and right away when the app comes to the front, when recording starts, or when battery voltage rises over 13.2 V (engine started). After a phone restart Android scans 6 s for the saved address.
- The car profile is read from the VIN. Supported PIDs are discovered (0100 / 0120 / … / 01C0); no invented values.

## Values

- About 116 definitions / 106 standard J1979 PIDs, grouped (`src/lib/obd/pids.ts`, `OBD_GROUPS`). A missing sensor (NaN) is not shown. Declared PIDs without a formula are shown as raw hex.
- Polling on demand: without the OBD screen only the checked values (`obd.hudKeys`) plus a slow background set (RPM, coolant, fuel rate, MAF, speed, hybrid battery). With the OBD screen open, everything.
- History: 20 minutes per value in memory; logged in the trip journal every 2 s.

Polling budget, multi-PID requests, timing fields, gateway cars and disconnect handling: 🚧 [sensors-obd-audit.md](sensors-obd-audit.md#5-obd-ii-polling-budget-and-failure-cases-fixes-g4).

## OBD screen

- Gauges with themes **neon / sport / classic / minimal** (`src/components/obd/Gauges.tsx`), charts for every value.
- Check a value to show it in the widgets and the overlay (`obd.hudKeys`, no limit). Pin = widget on the main screen, with ▲▼ ordering.
- Widget style: gauges / bars / numbers; position top / left / right. Widgets size themselves to the free space so they never cover the speed.
- OBD toggle on the main screen.

## In clips and photos

- Each clip's track stores OBD values per second; the overlay at export can include them (chosen per export).
- Trip PDF / CSV include OBD charts with min / average / max when the adapter was connected.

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
