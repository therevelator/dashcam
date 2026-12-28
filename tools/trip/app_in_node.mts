// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Încarcă fișierele aplicației în Node, ca verificările să ruleze codul adevărat al călătoriei:
// importurile fără extensie se găsesc singure, fișierele se țin în memorie, iar modulele telefonului
// (React Native, expo) sunt înlocuite cu unele goale.
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

const FILES = `
const disk = globalThis.__disk ??= new Map()
const join = (xs) => xs.map((x) => (typeof x === 'string' ? x : x.uri)).join('/').replace(/([^:/])\\/+/g, '$1/')
class Entry {
  constructor(...xs) { this.uri = join(xs) }
  get name() { return this.uri.split('/').pop() }
  get parentDirectory() { return new Directory(this.uri.split('/').slice(0, -1).join('/')) }
}
export class File extends Entry {
  get exists() { return disk.has(this.uri) }
  get size() { return (disk.get(this.uri) ?? '').length }
  textSync() { return disk.get(this.uri) }
  async text() { return disk.get(this.uri) }
  create() { disk.set(this.uri, '') }
  writeSync(x, o) { disk.set(this.uri, (o?.append ? disk.get(this.uri) ?? '' : '') + x) }
  write(x) { disk.set(this.uri, x) }
  delete() { disk.delete(this.uri) }
  moveSync(to) { disk.set(to.uri, disk.get(this.uri)); disk.delete(this.uri) }
  move(to) { this.moveSync(to) }
}
export class Directory extends Entry {
  get exists() { return true }
  create() {}
  list() { return [] }
}
export const Paths = { document: { uri: 'file:///doc' }, cache: { uri: 'file:///cache' }, availableDiskSpace: 1e11, totalDiskSpace: 1e11 }
`
const EMPTY = `
const none = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : none), apply: () => none, construct: () => none })
export default none
`
/** numele cerute de fișierul care importă modulul, ca exporturile goale să existe */
function names(parent, id) {
  const src = readFileSync(fileURLToPath(parent), 'utf8')
  const out = new Set()
  for (const m of src.matchAll(/(?:import|export)\s+(?!type\b)([^'"]*?)\s+from\s+['"]([^'"]+)['"]/g))
    if (m[2] === id)
      for (const n of (m[1].match(/\{([^}]*)\}/)?.[1] ?? '').split(',')) {
        const name = n.trim().split(/\s+as\s+/)[0]
        if (name && !name.startsWith('type ')) out.add(name)
      }
  return [...out]
}
// imaginile și fonturile aplicației
globalThis.require = () => 0
globalThis.__DEV__ = false
registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('node:') || !ctx.parentURL?.includes('/src/')) return next(id, ctx)
    if (id.startsWith('.')) {
      const base = new URL(id, ctx.parentURL).href
      for (const u of [`${base}.ts`, `${base}/index.ts`, base])
        if (/\.ts$/.test(u) && !u.includes('/modules/') && existsSync(fileURLToPath(u))) return { url: u, format: 'module-typescript', shortCircuit: true }
    }
    const files = id === 'expo-file-system'
    const body = (files ? FILES : '') + EMPTY + names(ctx.parentURL, id)
      .filter((n) => !files || !['File', 'Directory', 'Paths'].includes(n))
      .map((n) => `export const ${n} = none\n`)
      .join('')
    return { url: `data:text/javascript,${encodeURIComponent(body)}`, shortCircuit: true }
  },
})
