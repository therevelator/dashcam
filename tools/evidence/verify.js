#!/usr/bin/env node
/**
 * Verifică un pachet de probă IronGate Drive (ZIP dezarhivat): amprentele din manifest.json și lanțul de
 * amprente (lant_amprente.jsonl sau hash_chain.jsonl). Mesajele sunt în limba pachetului. Fără dependențe: node verify.js <folder>
 * Ieșire 0 = tot ce se poate verifica e în regulă, 1 = ceva nu se potrivește.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

function canonicalJson(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v)
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`
  return `{${Object.keys(v)
    .filter((k) => v[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`)
    .join(',')}}`
}

function entryHash(e) {
  const { hash, ...body } = e
  return sha256(Buffer.from(body.prev + canonicalJson(body), 'utf8'))
}

function hashFile(p) {
  const h = crypto.createHash('sha256')
  const fd = fs.openSync(p, 'r')
  const buf = Buffer.alloc(1 << 20)
  let n
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n))
  fs.closeSync(fd)
  return h.digest('hex')
}

// numele depind de limba aplicației la export: română / engleză
const CHAIN_FILES = ['lant_amprente.jsonl', 'hash_chain.jsonl']

/** Pachetul e în română? (fișierul cu instrucțiuni sau lanțul au numele românesc) */
const isRo = (dir) => ['VERIFICARE.txt', CHAIN_FILES[0]].some((n) => fs.existsSync(path.join(dir, n)))

function verify(dir) {
  const ro = isRo(dir)
  const tr = (r, e) => (ro ? r : e)
  const report = { ok: true, lines: [] }
  const bad = (m) => {
    report.ok = false
    report.lines.push('✗ ' + m)
  }
  const good = (m) => report.lines.push('✓ ' + m)
  const manifestPath = path.join(dir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) {
    bad(tr('manifest.json lipsește', 'manifest.json is missing'))
    return report
  }
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (m.schema !== 'dashcam.evidence/1.0') bad(tr(`schemă necunoscută: ${m.schema}`, `unknown schema: ${m.schema}`))
  for (const f of m.files || []) {
    const p = path.join(dir, f.path)
    if (!fs.existsSync(p)) {
      bad(tr(`${f.path}: lipsește din pachet`, `${f.path}: missing from the pack`))
      continue
    }
    const h = hashFile(p)
    if (h !== f.sha256) bad(tr(`${f.path}: amprenta diferă (manifest ${f.sha256.slice(0, 12)}…, fișier ${h.slice(0, 12)}…)`, `${f.path}: hash differs (manifest ${f.sha256.slice(0, 12)}…, file ${h.slice(0, 12)}…)`))
    else good(tr(`${f.path}: amprenta se potrivește`, `${f.path}: hash matches`))
  }
  const chainPath = CHAIN_FILES.map((n) => path.join(dir, n)).find((p) => fs.existsSync(p))
  if (chainPath) {
    const entries = fs
      .readFileSync(chainPath, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
    const bySeq = new Map(entries.map((e) => [e.seq, e]))
    for (const e of entries) {
      if (entryHash(e) !== e.hash) bad(tr(`lanț #${e.seq}: intrarea a fost modificată`, `chain #${e.seq}: the entry was changed`))
      else good(tr(`lanț #${e.seq}: intrare intactă (${e.file})`, `chain #${e.seq}: entry intact (${e.file})`))
      const next = bySeq.get(e.seq + 1)
      if (next && next.prev !== e.hash) bad(tr(`lanț #${e.seq} → #${next.seq}: legătura e ruptă`, `chain #${e.seq} → #${next.seq}: broken link`))
      else if (next) good(tr(`lanț #${e.seq} → #${next.seq}: legătură corectă`, `chain #${e.seq} → #${next.seq}: link correct`))
    }
    for (const f of m.files || []) {
      if (!f.original) continue
      const e = bySeq.get(f.chain_seq)
      if (!e) bad(tr(`${f.path}: intrarea #${f.chain_seq} lipsește din extras`, `${f.path}: entry #${f.chain_seq} is missing from the excerpt`))
      else if (e.sha256 !== f.sha256) bad(tr(`${f.path}: amprenta nu e cea din lanț`, `${f.path}: hash is not the one in the chain`))
      else good(tr(`${f.path}: neschimbat de la înregistrare (${new Date(e.t_end).toISOString()})`, `${f.path}: unchanged since recording (${new Date(e.t_end).toISOString()})`))
    }
  } else if ((m.files || []).some((f) => f.original)) bad(tr('manifestul spune „original”, dar lant_amprente.jsonl lipsește', 'the manifest says "original", but hash_chain.jsonl is missing'))
  if (!m.integrity?.signed) report.lines.push(tr('ℹ pachetul nu e semnat: arată că fișierele nu s-au schimbat de la scrierea în lanț, nu că lanțul nu a fost rescris pe telefon', 'ℹ the pack is not signed: it shows the files have not changed since they were logged in the chain, not that the chain was not rewritten on the phone'))
  return report
}

module.exports = { verify, entryHash, canonicalJson }

if (require.main === module) {
  const dir = process.argv[2]
  if (!dir) {
    console.error('Usage: node verify.js <unzipped pack folder>')
    process.exit(2)
  }
  const r = verify(dir)
  for (const l of r.lines) console.log(l)
  const ro = isRo(dir)
  console.log(r.ok ? (ro ? '\nREZULTAT: în regulă' : '\nRESULT: OK') : ro ? '\nREZULTAT: NU se potrivește' : '\nRESULT: does NOT match')
  process.exit(r.ok ? 0 : 1)
}
