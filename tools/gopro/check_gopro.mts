// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică protocolul GoPro fără cameră: octeții comenzilor și citirea stării pe ambele căi.
// node --experimental-strip-types tools/gopro/check_gopro.mts
import { backoffMs, BLE, pairDone, parseBleStatus, parseHttpStatus, toStatus, videoChanges, videoLabel } from '../../src/lib/gopro/protocol.ts'

let bad = 0
const eq = (name: string, got: unknown, exp: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(exp)
  if (!ok) bad++
  console.log(`${ok ? 'ok ' : 'BAD'} ${name}${ok ? '' : `: ${JSON.stringify(got)} != ${JSON.stringify(exp)}`}`)
}

// primul octet al fiecărei cereri e lungimea restului
for (const [k, v] of Object.entries({ on: BLE.shutter(true), off: BLE.shutter(false), mode: BLE.videoMode, tag: BLE.tag, ap: BLE.wifiAp(true), status: BLE.status, pair: pairDone('DashCam') }))
  eq(`lungime ${k}`, v[0], v.length - 1)
eq('shutter pornit', BLE.shutter(true), [3, 1, 1, 1])
eq('Wi-Fi pornit', BLE.wifiAp(true), [3, 0x17, 1, 1])

// starea reală a unui Hero 6 (goprowifihack, HERO6-Commands.md)
const http = '{"status":{"1":1,"2":3,"6":0,"8":0,"10":0,"13":0,"29":"","30":"GP24784461","33":0,"35":6542,"43":0,"44":0,"54":27655117,"70":84},"settings":{"1":0}}'
const idle = { recording: false, battery: 84, sd: null, minutesLeft: 109, mode: 0, looping: false, hot: false }
eq('stare HTTP', toStatus(parseHttpStatus(http)), idle)
eq('HTTP stricat', parseHttpStatus('<html>'), null)

const tlv = (o: Record<number, number[]>) => [0x13, 0, ...Object.entries(o).flatMap(([k, v]) => [Number(k), v.length, ...v])]
const ble = { 1: [1], 6: [0], 10: [0], 30: [...'GP24784461'].map((c) => c.charCodeAt(0)), 33: [0], 35: [0, 0, 0x19, 0x8e], 43: [0], 44: [0], 54: [0, 0, 0, 0, 1, 0xa5, 0xfc, 0xcd], 70: [84] }
eq('stare Bluetooth = stare HTTP', toStatus(parseBleStatus(tlv(ble))), idle)
eq('filmează, buclă, card plin', toStatus(parseBleStatus(tlv({ ...ble, 10: [1], 33: [1], 44: [3] }))), { ...idle, recording: true, sd: 'full', looping: true })
eq('fără baterie', toStatus(parseBleStatus(tlv({ ...ble, 1: [0] }))).battery, null)
eq('card necunoscut (-1)', toStatus(parseBleStatus(tlv({ ...ble, 33: [255] }))).sd, null)
eq('răspuns de eroare', parseBleStatus([0x13, 1]), null)
eq('alt cod', parseBleStatus([0x93, 0, 10, 1, 1]), null)
eq('tăiat la mijloc', toStatus(parseBleStatus([0x13, 0, 10, 1, 1, 35, 4, 0])), { ...idle, recording: true, battery: null, minutesLeft: null, mode: null })
// setările aceluiași Hero 6: 1080p, 30 de cadre
const st = parseHttpStatus('{"status":{},"settings":{"2":9,"3":8,"6":1,"57":0}}', 'settings')
eq('setări: etichetă', videoLabel(st), '1080p 30')
eq('setări: ca pe cameră', videoChanges(st, { res: 'camera', fps: 'camera', loop: 'camera' }), [])
eq('setări: doar ce diferă', videoChanges(st, { res: '1080', fps: 30, loop: 'off' }), [])
eq('setări: 4K 60, buclă 60 min', videoChanges(st, { res: '4k', fps: 60, loop: 60 }), [[2, 1], [3, 5], [6, 3]])
eq('setări: PAL', videoChanges(new Map([...st, [57, 1]]), { res: '2.7k', fps: 30, loop: 'max' }), [[2, 4], [3, 9], [6, 0]])
eq('setări prin Bluetooth', videoLabel(parseBleStatus([0x12, 0, 2, 1, 1, 3, 1, 5], 0x12)), '4K 60')
eq('comanda buclă', BLE.video(3), [5, 3, 1, 0, 1, 3])
eq('pauze', [1, 2, 3, 4, 5, 9].map(backoffMs), [3000, 6000, 12000, 24000, 30000, 30000])
process.exit(bad ? 1 : 0)
