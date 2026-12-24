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
  // semnătura și cheia stau lângă amprentă, nu intră în ea
  const { hash, sig, kid, ...body } = e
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

/** SHA-256 al cheilor publice rădăcină cu care Google atestă cheile din telefoane (android.googleapis.com/attestation/root) */
const GOOGLE_ROOTS = [
  'feb2ea7551ee316ed4bb443c8293b884dbfdea40b603ee3e4f4a897e4580fbae',
  '3ee44512a1af2beb39c889490c60ea3f82e43f5d5a5532f5ab9419f676cd07ec',
  '448683040b314116a2de8d318812da1d14ee2102a661859d8a8750ab1e4234c1',
]
const spki = (key) => key.export({ type: 'spki', format: 'der' })
const keyId = (key) => sha256(spki(key)).slice(0, 16)
const signedBy = (key, text, sig) => {
  try {
    return crypto.verify('sha256', Buffer.from(text, 'utf8'), key, sig)
  } catch {
    return false
  }
}

/** Certificatele de atestare: fiecare semnat de următorul, primul pentru cheia pachetului. null = nu sunt */
function attestation(dir, key) {
  const p = path.join(dir, 'attestation.pem')
  if (!fs.existsSync(p)) return null
  try {
    const certs = (fs.readFileSync(p, 'utf8').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || []).map((c) => new crypto.X509Certificate(c))
    const linked = certs.length > 1 && certs.every((c, i) => c.verify((certs[i + 1] || c).publicKey))
    return { linked: linked && spki(certs[0].publicKey).equals(spki(key)), google: GOOGLE_ROOTS.includes(sha256(spki(certs[certs.length - 1].publicKey))) }
  } catch {
    return { linked: false, google: false }
  }
}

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
  const manifestText = fs.readFileSync(manifestPath, 'utf8')
  const m = JSON.parse(manifestText)
  let key = null
  if (m.integrity?.signed) {
    try {
      key = crypto.createPublicKey({ key: Buffer.from(m.integrity.public_key, 'base64'), type: 'spki', format: 'der' })
    } catch {}
    const sigPath = path.join(dir, 'manifest.sig')
    if (!key || keyId(key) !== m.integrity.key_id) bad(tr('cheia publică din manifest nu e validă', 'the public key in the manifest is not valid'))
    else if (!fs.existsSync(sigPath)) bad(tr('manifest.sig lipsește, deși manifestul spune că e semnat', 'manifest.sig is missing, although the manifest says it is signed'))
    else if (!signedBy(key, manifestText, fs.readFileSync(sigPath))) bad(tr('semnătura manifestului nu se potrivește', 'the manifest signature does not match'))
    else good(tr(`manifestul e semnat de telefonul cu cheia ${m.integrity.key_id}`, `the manifest is signed by the phone with key ${m.integrity.key_id}`))
    const at = key && attestation(dir, key)
    if (at && !at.linked) bad(tr('certificatele din attestation.pem nu sunt pentru cheia asta', 'the certificates in attestation.pem are not for this key'))
    else if (at?.google) good(tr('Google confirmă că e o cheie din cipul unui telefon Android', 'Google confirms the key lives in the chip of an Android phone'))
    else if (key) report.lines.push(tr('ℹ cheia nu are confirmarea Google (iPhone sau telefon fără atestare): compară key_id cu alt pachet de pe același telefon', 'ℹ the key has no confirmation from Google (iPhone, or a phone without attestation): compare key_id with another pack from the same phone'))
  } else if (fs.existsSync(path.join(dir, 'manifest.sig'))) bad(tr('există manifest.sig, dar manifestul nu spune că e semnat', 'manifest.sig exists, but the manifest does not say it is signed'))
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
      if (e.sig && key && e.kid === keyId(key)) {
        if (signedBy(key, e.hash, Buffer.from(e.sig, 'base64'))) good(tr(`lanț #${e.seq}: semnat de telefon`, `chain #${e.seq}: signed by the phone`))
        else bad(tr(`lanț #${e.seq}: semnătura nu se potrivește`, `chain #${e.seq}: the signature does not match`))
      } else if (e.sig) bad(tr(`lanț #${e.seq}: semnat cu altă cheie decât pachetul`, `chain #${e.seq}: signed with a different key than the pack`))
      else if (key) report.lines.push(tr(`ℹ lanț #${e.seq}: nesemnat (clip de dinainte de semnare)`, `ℹ chain #${e.seq}: not signed (clip from before signing)`))
      const next = bySeq.get(e.seq + 1)
      if (next && next.prev !== e.hash) bad(tr(`lanț #${e.seq} → #${next.seq}: legătura e ruptă`, `chain #${e.seq} → #${next.seq}: broken link`))
      else if (next) good(tr(`lanț #${e.seq} → #${next.seq}: legătură corectă`, `chain #${e.seq} → #${next.seq}: link correct`))
    }
    for (const f of m.files || []) {
      if (!f.original) continue
      const e = bySeq.get(f.chain_seq)
      if (!e) bad(tr(`${f.path}: intrarea #${f.chain_seq} lipsește din extras`, `${f.path}: entry #${f.chain_seq} is missing from the excerpt`))
      else if (f.signed && !e.sig) bad(tr(`${f.path}: semnătura intrării #${f.chain_seq} a fost scoasă`, `${f.path}: the signature of entry #${f.chain_seq} was removed`))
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
