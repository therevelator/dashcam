// Test: lanțul construit cu codul din app (src/lib/sha256.ts) se verifică cu verify.js, iar o
// modificare de fișier sau de intrare e prinsă. Rulare: node --experimental-strip-types tools/evidence/test.mjs
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { canonicalJson, sha256Hex } from '../../src/lib/sha256.ts'

const require = createRequire(import.meta.url)
const { verify, entryHash } = require('./verify.js')

// SHA-256 din app = cel din Node, și pe text cu diacritice / emoji
for (const s of ['', 'abc', 'șțăîâ ȘȚĂÎÂ 🚗', 'x'.repeat(1000)]) assert.equal(sha256Hex(s), crypto.createHash('sha256').update(s, 'utf8').digest('hex'))
assert.equal(canonicalJson({ b: 1, a: [2, { d: 3, c: null }] }), '{"a":[2,{"c":null,"d":3}],"b":1}')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-'))
const clip = Buffer.from('fake mp4 bytes '.repeat(1000))
fs.writeFileSync(path.join(dir, 'spate.mp4'), clip)
const clipSha = crypto.createHash('sha256').update(clip).digest('hex')

let prev = '0'.repeat(64)
const entries = []
for (let seq = 1; seq <= 2; seq++) {
  const body = { v: 1, seq, file: `LOOP_${seq}.mp4`, sha256: seq === 1 ? clipSha : 'f'.repeat(64), size: clip.length, t_start: 1, t_end: 2, t_logged: 3, prev }
  const hash = sha256Hex(prev + canonicalJson(body)) // exact ca entryHash din src/lib/integrity.ts
  entries.push({ ...body, hash })
  assert.equal(entryHash({ ...body, hash }), hash)
  prev = hash
}
fs.writeFileSync(path.join(dir, 'lant_amprente.jsonl'), entries.map((e) => JSON.stringify(e)).join('\n') + '\n')
const manifest = { schema: 'dashcam.evidence/1.0', integrity: { signed: false }, files: [{ path: 'spate.mp4', sha256: clipSha, size: clip.length, role: 'rear', original: true, chain_seq: 1 }] }
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest))

assert.equal(verify(dir).ok, true, verify(dir).lines.join('\n'))

// clip modificat
fs.writeFileSync(path.join(dir, 'spate.mp4'), Buffer.concat([clip, Buffer.from('x')]))
assert.equal(verify(dir).ok, false)
fs.writeFileSync(path.join(dir, 'spate.mp4'), clip)

// intrare din lanț modificată
const tampered = [{ ...entries[0], t_end: 999 }, entries[1]]
fs.writeFileSync(path.join(dir, 'lant_amprente.jsonl'), tampered.map((e) => JSON.stringify(e)).join('\n') + '\n')
assert.equal(verify(dir).ok, false)

// pachet exportat cu aplicația în engleză: lanțul se numește hash_chain.jsonl și e verificat la fel
fs.rmSync(path.join(dir, 'lant_amprente.jsonl'))
assert.equal(verify(dir).ok, false) // lanț lipsă
fs.writeFileSync(path.join(dir, 'hash_chain.jsonl'), entries.map((e) => JSON.stringify(e)).join('\n') + '\n')
assert.equal(verify(dir).ok, true, verify(dir).lines.join('\n'))
assert.ok(verify(dir).lines.includes('✓ spate.mp4: hash matches'))
fs.writeFileSync(path.join(dir, 'hash_chain.jsonl'), tampered.map((e) => JSON.stringify(e)).join('\n') + '\n')
assert.equal(verify(dir).ok, false)

// pachet semnat, cu o cheie ca a telefonului
fs.writeFileSync(path.join(dir, 'hash_chain.jsonl'), '')
const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
const der = publicKey.export({ type: 'spki', format: 'der' })
const kid = crypto.createHash('sha256').update(der).digest('hex').slice(0, 16)
const sign = (s, k = privateKey) => crypto.sign('sha256', Buffer.from(s, 'utf8'), k)
const pack = (man, chain, sig) => {
  const text = JSON.stringify(man, null, 2)
  fs.writeFileSync(path.join(dir, 'manifest.json'), text)
  fs.writeFileSync(path.join(dir, 'manifest.sig'), sig ?? sign(text))
  fs.writeFileSync(path.join(dir, 'hash_chain.jsonl'), chain.map((e) => JSON.stringify(e)).join('\n') + '\n')
  return verify(dir)
}
const signedEntries = entries.map((e) => ({ ...e, sig: sign(e.hash).toString('base64'), kid }))
const signedManifest = { ...manifest, integrity: { signed: true, key_id: kid, public_key: der.toString('base64') }, files: [{ ...manifest.files[0], signed: true }] }
let r = pack(signedManifest, signedEntries)
assert.equal(r.ok, true, r.lines.join('\n'))
assert.ok(r.lines.includes('✓ chain #1: signed by the phone'))
// lanț rescris cu amprente corecte, dar fără cheia telefonului
const other = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
assert.equal(pack(signedManifest, signedEntries.map((e) => ({ ...e, sig: sign(e.hash, other).toString('base64') }))).ok, false)
assert.equal(pack(signedManifest, entries).ok, false) // semnăturile scoase
assert.equal(pack(signedManifest, signedEntries, sign('altceva')).ok, false) // manifest schimbat
fs.rmSync(path.join(dir, 'manifest.sig'))
assert.equal(verify(dir).ok, false)

console.log('integrity: toate testele au trecut')
