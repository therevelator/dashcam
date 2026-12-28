// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// node --experimental-transform-types tools/storage/check_storage.mts
// storage.ts și protect.ts adevărate, pe un disc simulat: telefon + card, spațiu care se termină
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

const G = 1024 ** 3
const S = (globalThis.S = { disk: new Map(), set: {}, vols: [], free: { int: 0, sd: 0 }, tracks: [], gallery: 0 })

const FS = `
const S = globalThis.S
const j = (xs) => xs.map((x) => (typeof x === 'string' ? x : x.uri)).join('/').replace(/([^:/])\\/+/g, '$1/')
const v = (u) => (u.includes('/sd/') ? 'sd' : 'int')
class E { constructor(...x) { this.uri = j(x) } get name() { return this.uri.split('/').pop() } }
export class File extends E {
  get exists() { return S.disk.has(this.uri) }
  get size() { return S.disk.get(this.uri)?.size ?? 0 }
  get modificationTime() { return S.disk.get(this.uri)?.t ?? 0 }
  textSync() { return S.disk.get(this.uri).text }
  writeSync(text) { S.disk.set(this.uri, { size: 0, t: 0, text }) }
  moveSync(d) { S.disk.set(d.uri, S.disk.get(this.uri)); S.disk.delete(this.uri) }
  delete() { S.free[v(this.uri)] += this.size; S.disk.delete(this.uri) }
  rename(n) { const u = this.uri.replace(/[^/]+$/, n); S.disk.set(u, S.disk.get(this.uri)); S.disk.delete(this.uri); this.uri = u }
  async move(d) { if (v(d.uri) !== v(this.uri)) throw new Error('EXDEV'); const u = j([d, this.name]); S.disk.set(u, S.disk.get(this.uri)); S.disk.delete(this.uri); this.uri = u }
  async copy(d) {
    const to = j([d, this.name])
    if (S.free[v(to)] < this.size) { S.disk.set(to, { size: S.free[v(to)], t: 0 }); S.free[v(to)] = 0; throw new Error('ENOSPC') }
    S.free[v(to)] -= this.size
    S.disk.set(to, { ...S.disk.get(this.uri) })
  }
}
export class Directory extends E { get exists() { return true } create() {} list() { return [...S.disk.keys()].filter((k) => k.startsWith(this.uri + '/')).map((k) => new File(k)) } }
export const Paths = { document: { uri: 'file:///doc' }, get availableDiskSpace() { return S.free.int } }`
const M = {
  'expo-file-system': FS,
  'expo-media-library': "export const Album = {}, requestPermissionsAsync = 0; export const Asset = { create: async () => void globalThis.S.gallery++ }; export const getPermissionsAsync = async () => ({ granted: true })",
  'react-native': "export const Platform = { OS: 'android' }",
  '../../modules/dashcam-storage/src': 'export const getVolumes = () => globalThis.S.vols.map((v) => ({ ...v, freeBytes: globalThis.S.free.sd }))',
  './settings': 'export const getSettings = () => globalThis.S.set',
  './integrity': 'export const whenHashed = async () => {}',
  './track': `export const trackPathFor = (p) => p.replace(/\\.(mp4|mov)$/, '.json')
export const startFromName = (n) => { const m = /(\\d{4})(\\d\\d)(\\d\\d)_(\\d\\d)(\\d\\d)(\\d\\d)/.exec(n); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null }
export const writeTrack = (p, a, b) => void globalThis.S.tracks.push([p, a, b])`,
  '../i18n': 'export const t = (x) => x',
}
registerHooks({
  resolve(id, c, next) {
    if (M[id] && c.parentURL?.includes('/src/')) return { url: 'data:text/javascript,' + encodeURIComponent(M[id]), shortCircuit: true }
    if (id.startsWith('.') && c.parentURL && !/\.\w+$/.test(id)) {
      const u = new URL(id + '.ts', c.parentURL).href
      if (existsSync(fileURLToPath(u))) return { url: u, format: 'module-typescript', shortCircuit: true }
    }
    return next(id, c)
  },
})
const st = await import('../../src/lib/storage.ts')
const pr = await import('../../src/lib/protect.ts')

const card = { primary: false, writable: true, path: '/sd/loop', savedPath: '/sd/saved', impactPath: '/sd/impact' }
const name = (prefix: string, h: number) => `${prefix}202612${String(10 + Math.floor(h / 24)).padStart(2, '0')}_${String(h % 24).padStart(2, '0')}0000.mp4`
function fresh(o: { sd?: boolean; int: number; card?: number }) {
  S.disk.clear()
  pr.dropOldProtected(Infinity)
  S.tracks.length = 0
  S.set = { storageLocation: o.sd ? 'sd' : 'internal', minFreeGb: 2, parking: { maxGb: 5 }, copyToGallery: false }
  S.vols = o.sd ? [card] : []
  S.free = { int: o.int * G, sd: (o.card ?? 0) * G }
}
const add = (dir: string, n: number, prefix: string, gb = 1, from = 0) => {
  for (let i = 0; i < n; i++) S.disk.set(`file:///${dir}/${name(prefix, i + from)}`, { size: gb * G, t: Date.now() + (i + from) * 3600_000 })
}
const count = (p: string) => [...S.disk.keys()].filter((k) => k.includes(p) && k.endsWith('.mp4')).length
const loop = 'doc/loop'

// ---- curățarea ----
fresh({ sd: true, int: 20, card: 0.5 })
add(loop, 4, 'LOOP_')
add('sd/loop', 4, 'LOOP_', 1, 10)
st.enforceLoopLimit(16 * G)
assert.deepEqual([count('/doc/loop'), count('/sd/loop'), S.free.sd / G], [4, 2, 2.5], 'cardul plin se golește de pe card, nu de pe telefon')

fresh({ sd: true, int: 20, card: 20 })
add(loop, 4, 'LOOP_')
add('sd/loop', 4, 'LOOP_', 1, 10)
st.enforceLoopLimit(5 * G)
assert.deepEqual([count('/doc/loop'), count('/sd/loop')], [1, 4], 'limita totală: cele mai vechi, de oriunde')

fresh({ int: 0.1 })
add('doc/impact', 40, 'IMPACT_')
add(loop, 1, 'LOOP_')
assert.equal(st.keptTooMuch(), 40 * G, 'impacturile au umplut telefonul: se spune')
st.enforceLoopLimit(16 * G)
assert.equal(count('/doc/impact'), 40, 'Impact nu se șterge niciodată singur')
fresh({ int: 50 })
add('doc/impact', 40, 'IMPACT_')
assert.equal(st.keptTooMuch(), null, 'sub jumătate din loc nu se spune nimic')

fresh({ int: 0.5 })
add(loop, 4, 'PARCARE_', 1)
st.enforceParkingLimit()
assert.equal(count('PARCARE_'), 2, 'parcarea face și ea loc')

// ---- clipul de impact ----
fresh({ sd: true, int: 20, card: 0.2 })
add(loop, 1, 'LOOP_')
await st.keepFile(`file:///${loop}/${name('LOOP_', 0)}`, { impact: true, prefix: 'IMPACT' })
assert.deepEqual([count('/doc/impact'), count('/doc/loop'), count('/sd/')], [1, 0, 0], 'card plin: rămâne la Impact pe telefon, fără o copie tăiată pe card')

fresh({ int: 20 })
add(loop, 3, 'LOOP_')
const hit = `/${loop}/${name('LOOP_', 0)}`
pr.protectClip(hit, { impact: true, prefix: 'IMPACT' })
assert.ok([...S.disk].some(([k, f]) => k.endsWith('/protected.json') && f.text.includes('20261210_000000')), 'lista e pe disc din clipa impactului')
st.enforceLoopLimit(0)
assert.deepEqual([count('/doc/loop'), pr.isProtected(hit)], [1, true], 'curățarea nu atinge clipul de păstrat')
pr.protectClip(hit, { impact: false })
assert.equal(pr.protectedClips()[0].impact, true, 'o salvare după impact nu-l scoate din Impact')
st.healTracks(0)
assert.equal(S.tracks.length, 1, 'clipul rămas fără traseu îl primește')
assert.equal(await st.finishProtected(), 1)
assert.deepEqual([count('/doc/impact/IMPACT_'), count('/doc/loop'), pr.protectedClips().length], [1, 0, 0], 'la repornire ajunge în Impact')

// mutarea n-a mers, dar numele s-a schimbat: tot el e
fresh({ int: 20 })
add(loop, 1, 'IMPACT_')
pr.protectClip(`/${loop}/${name('LOOP_', 0)}`, { impact: true, prefix: 'IMPACT' })
st.enforceLoopLimit(0)
assert.equal(count('/doc/loop'), 1, 'redenumit în buclă: tot protejat')
const both = await Promise.all([st.finishProtected(), st.finishProtected()])
assert.deepEqual([both[0] + both[1], count('/doc/impact')], [1, 1], 'două reîncercări deodată mută o dată')

// cardul scos: rămâne pe listă până revine
fresh({ sd: true, int: 20, card: 20 })
pr.protectClip(`/sd/loop/${name('LOOP_', 0)}`, { impact: true, prefix: 'IMPACT' })
assert.equal(await st.finishProtected(), 0)
assert.equal(pr.protectedClips().length, 1, 'clip pe cardul scos: așteaptă')
add('sd/loop', 1, 'LOOP_')
assert.equal(await st.finishProtected(), 1)

console.log('stocare: OK')
