/**
 * Răspunsurile ELM327 (și ale clonelor), fără nimic nativ: se poate testa în Node.
 *
 * Un răspuns arată, după caz:
 *   „41 0C 1A F8”                        (antetele oprite, spații pornite)
 *   „410C1AF8”                           (ATS0)
 *   „SEARCHING...\r41 00 BE 3E B8 11”    (prima cerere, cât caută protocolul)
 *   „41 00 BE 3E B8 11\r41 00 80 00 00 01” (două ECU-uri răspund)
 *   „014\r0: 49 02 01 57 50 30\r1: …”    (CAN, mai multe cadre)
 *   „NO DATA”, „UNABLE TO CONNECT”, „BUS INIT: ...ERROR”, „?”, „STOPPED”, …
 */

export type ElmKind = 'ok' | 'nodata' | 'noecu' | 'retry' | 'unsupported' | 'timeout'

export interface ElmReply {
  kind: ElmKind
  lines: string[]
  raw: string
}

const NOECU = /UNABLE TO CONNECT|BUS INIT|BUS ERROR|CAN ERROR|ERR9\d|LV RESET/i
const RETRY = /STOPPED|BUFFER FULL|BUS BUSY|DATA ERROR|RX ERROR|FB ERROR|<DATA|ACT ALERT|^ERROR$/i

export function parseReply(raw: string, cmd = ''): ElmReply {
  let timeout = false
  let text = raw
  if (text.startsWith('TIMEOUT|')) {
    timeout = true
    text = text.slice(8)
  }
  const lines = text
    .replace(/SEARCHING\.{0,3}/gi, '\n')
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => l && l.replace(/\s/g, '').toUpperCase() !== cmd.replace(/\s/g, '').toUpperCase())
  const joined = lines.join('\n')
  let kind: ElmKind = 'ok'
  if (lines.some((l) => l === '?')) kind = 'unsupported'
  else if (/NO DATA/i.test(joined)) kind = 'nodata'
  else if (NOECU.test(joined)) kind = 'noecu'
  else if (lines.some((l) => RETRY.test(l))) kind = 'retry'
  else if (timeout) kind = 'timeout'
  else if (!lines.length) kind = 'nodata'
  return { kind, lines, raw }
}

/** Octeții fiecărei linii de date (cadrele CAN „0:”, „1:” sunt lipite într-un singur mesaj). */
export function messages(lines: string[]): number[][] {
  const out: number[][] = []
  let multi: number[] | null = null
  for (const l of lines) {
    const frame = /^([0-9A-F])\s*:\s*(.*)$/i.exec(l)
    if (frame) {
      if (frame[1] === '0' || !multi) {
        multi = []
        out.push(multi)
      }
      multi.push(...hexBytes(frame[2]))
      continue
    }
    // numărul de octeți dinaintea cadrelor CAN („014”)
    if (/^[0-9A-F]{3}$/i.test(l)) continue
    const b = hexBytes(l)
    if (b.length) out.push(b)
  }
  return out
}

function hexBytes(s: string): number[] {
  const compact = s.replace(/\s/g, '')
  // linie cu text (ex. „ELM327 v1.5”, „OK”), nu date
  if (!compact || /[^0-9A-Fa-f]/.test(compact) || compact.length % 2) return []
  const b: number[] = []
  for (let i = 0; i < compact.length; i += 2) b.push(parseInt(compact.slice(i, i + 2), 16))
  return b
}

/** Datele răspunsului la `01 PID` (după „41 PID”), de la primul ECU care l-a dat. */
export function mode01Data(lines: string[], pid: number): number[] | null {
  for (const m of messages(lines)) {
    for (let i = 0; i + 1 < m.length; i++) {
      if (m[i] === 0x41 && m[i + 1] === pid) return m.slice(i + 2)
    }
  }
  return null
}

/** Bitmask-ul de PID-uri suportate (0100, 0120, …), reunit de la toate ECU-urile. */
export function supportedFromBitmask(lines: string[], base: number): number[] {
  const out = new Set<number>()
  for (const m of messages(lines)) {
    for (let i = 0; i + 5 < m.length; i++) {
      if (m[i] !== 0x41 || m[i + 1] !== base) continue
      const d = m.slice(i + 2, i + 6)
      if (d.length < 4) continue
      for (let byte = 0; byte < 4; byte++)
        for (let bit = 0; bit < 8; bit++) if (d[byte] & (0x80 >> bit)) out.add(base + byte * 8 + bit + 1)
      break
    }
  }
  return [...out].sort((a, b) => a - b)
}

/**
 * Codurile de eroare din mod 03 (memorate) / 07 (în așteptare) / 0A (permanente).
 * Pe CAN după octetul de răspuns vine numărul de coduri; pe protocoalele vechi (K-line) vin
 * direct câte 3 perechi pe linie, completate cu 00 00.
 */
export function parseDtcs(lines: string[], respByte: number, isCan: boolean, decode: (a: number, b: number) => string): string[] {
  const out = new Set<string>()
  for (const m of messages(lines)) {
    const i = m.indexOf(respByte)
    if (i < 0) continue
    let j = i + 1
    let n = Infinity
    if (isCan) {
      n = m[j] ?? 0
      j++
    }
    for (let k = 0; j + 1 < m.length && k < n; j += 2, k++) {
      if (m[j] === 0 && m[j + 1] === 0) continue
      out.add(decode(m[j], m[j + 1]))
    }
  }
  return [...out]
}

/** Seria mașinii nu ajunge în jurnale și exporturi: rămân ultimele 4 caractere, cât să deosebești două mașini. */
export const maskVin = (vin: string) => `…${vin.slice(-4)}`
/** Același lucru pentru textele scrise de versiunile mai vechi. */
export const hideVins = (text: string) => text.replace(/(\bVIN )([A-HJ-NPR-Z0-9]{17})\b/g, (_m, p: string, v: string) => p + maskVin(v))

/** VIN-ul din 0902 (17 caractere; VIN-ul nu conține I, O, Q). null dacă nu e complet. */
export function parseVin(lines: string[]): string | null {
  const bytes = messages(lines).flat()
  const chars = bytes
    .map((b) => String.fromCharCode(b))
    .filter((c) => /[A-HJ-NPR-Z0-9]/.test(c))
    .join('')
  if (chars.length < 17) return null
  const vin = chars.slice(-17)
  return /^0+$/.test(vin) ? null : vin
}

/** „ATRV” -> „12.4V” */
export function parseVoltage(lines: string[]): number | null {
  for (const l of lines) {
    const m = /(\d{1,2}[.,]\d)\s*V/i.exec(l)
    if (m) return parseFloat(m[1].replace(',', '.'))
  }
  return null
}

/** „ATDPN” -> „A6” / „6”: protocolul; 6–9 = CAN (ISO 15765). */
export function protocolInfo(lines: string[]): { num: number | null; isCan: boolean } {
  const l = lines.find((x) => /^A?[0-9A-C]$/i.test(x))
  if (!l) return { num: null, isCan: true }
  const num = parseInt(l.replace(/^A/i, ''), 16)
  return { num, isCan: num >= 6 && num <= 9 }
}

export const PROTOCOL_NAMES: Record<number, string> = {
  1: 'SAE J1850 PWM',
  2: 'SAE J1850 VPW',
  3: 'ISO 9141-2 (K-line)',
  4: 'ISO 14230-4 KWP (5 baud)',
  5: 'ISO 14230-4 KWP (rapid)',
  6: 'CAN 11 bit 500 kbps',
  7: 'CAN 29 bit 500 kbps',
  8: 'CAN 11 bit 250 kbps',
  9: 'CAN 29 bit 250 kbps',
  10: 'SAE J1939 CAN',
}

/**
 * Răspunsul la o cerere cu mai multe PID-uri („01 0C 0D 11”, doar pe CAN, maxim 6 PID-uri):
 * „41 0C 1A F8 0D 2E 11 40” (sau în mai multe cadre ISO-TP, lipite de `messages`). Fiecare PID
 * e urmat de octeții lui, deci trebuie știută lungimea fiecăruia (`lenOf`). Ce nu se poate
 * despărți sigur (PID necerut, octeți lipsă) se oprește acolo: PID-urile rămase nu primesc
 * valoare și se recer separat. Dacă răspund mai multe ECU-uri, fiecare mesaj e citit separat;
 * primul răspuns pentru un PID câștigă (ca la `mode01Data`).
 */
export function mode01Multi(lines: string[], pids: number[], lenOf: (pid: number) => number): Map<number, number[]> {
  const out = new Map<number, number[]>()
  const want = new Set(pids)
  for (const m of messages(lines)) {
    const start = m.indexOf(0x41)
    if (start < 0) continue
    let i = start + 1
    while (i < m.length) {
      const pid = m[i]
      if (!want.has(pid)) break
      const n = lenOf(pid)
      if (n <= 0 || i + 1 + n > m.length) break
      if (!out.has(pid)) out.set(pid, m.slice(i + 1, i + 1 + n))
      i += 1 + n
    }
  }
  return out
}
