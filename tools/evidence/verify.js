#!/usr/bin/env node
/**
 * Verifică un pachet de probă DashCam (ZIP dezarhivat): amprentele din manifest.json și lanțul de
 * amprente (lant_amprente.jsonl). Fără dependențe: node verify.js <folder>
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

function verify(dir) {
  const report = { ok: true, lines: [] }
  const bad = (m) => {
    report.ok = false
    report.lines.push('✗ ' + m)
  }
  const good = (m) => report.lines.push('✓ ' + m)
  const manifestPath = path.join(dir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) {
    bad('manifest.json lipsește')
    return report
  }
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (m.schema !== 'dashcam.evidence/1.0') bad(`schemă necunoscută: ${m.schema}`)
  for (const f of m.files || []) {
    const p = path.join(dir, f.path)
    if (!fs.existsSync(p)) {
      bad(`${f.path}: lipsește din pachet`)
      continue
    }
    const h = hashFile(p)
    if (h !== f.sha256) bad(`${f.path}: amprenta diferă (manifest ${f.sha256.slice(0, 12)}…, fișier ${h.slice(0, 12)}…)`)
    else good(`${f.path}: amprenta se potrivește`)
  }
  const chainPath = path.join(dir, 'lant_amprente.jsonl')
  if (fs.existsSync(chainPath)) {
    const entries = fs
      .readFileSync(chainPath, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
    const bySeq = new Map(entries.map((e) => [e.seq, e]))
    for (const e of entries) {
      if (entryHash(e) !== e.hash) bad(`lanț #${e.seq}: intrarea a fost modificată`)
      else good(`lanț #${e.seq}: intrare intactă (${e.file})`)
      const next = bySeq.get(e.seq + 1)
      if (next && next.prev !== e.hash) bad(`lanț #${e.seq} → #${next.seq}: legătura e ruptă`)
      else if (next) good(`lanț #${e.seq} → #${next.seq}: legătură corectă`)
    }
    for (const f of m.files || []) {
      if (!f.original) continue
      const e = bySeq.get(f.chain_seq)
      if (!e) bad(`${f.path}: intrarea #${f.chain_seq} lipsește din extras`)
      else if (e.sha256 !== f.sha256) bad(`${f.path}: amprenta nu e cea din lanț`)
      else good(`${f.path}: neschimbat de la înregistrare (${new Date(e.t_end).toISOString()})`)
    }
  } else if ((m.files || []).some((f) => f.original)) bad('manifestul spune „original”, dar lant_amprente.jsonl lipsește')
  if (!m.integrity?.signed) report.lines.push('ℹ pachetul nu e semnat: arată că fișierele nu s-au schimbat de la scrierea în lanț, nu că lanțul nu a fost rescris pe telefon')
  return report
}

module.exports = { verify, entryHash, canonicalJson }

if (require.main === module) {
  const dir = process.argv[2]
  if (!dir) {
    console.error('Folosire: node verify.js <folderul pachetului dezarhivat>')
    process.exit(2)
  }
  const r = verify(dir)
  for (const l of r.lines) console.log(l)
  console.log(r.ok ? '\nREZULTAT: în regulă' : '\nREZULTAT: NU se potrivește')
  process.exit(r.ok ? 0 : 1)
}
