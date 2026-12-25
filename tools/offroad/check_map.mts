// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Harta offroad: stilul e valid pentru MapLibre, iar calculele de zonă și zoom sunt corecte.
// node --experimental-strip-types tools/offroad/check_map.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { boxOf, inRomania, tileCount, zoomFor } from '../../src/lib/map/geo.ts'
import { Glide, horizonAt, pitchFor } from '../../src/lib/map/glide.ts'
import { mapStyle } from '../../src/lib/map/style.ts'

const sprite = JSON.parse(readFileSync(new URL('../../src/lib/map/sprite.json', import.meta.url), 'utf8'))
for (const schema of ['own', 'omt'] as const)
  for (const theme of ['day', 'night', 'hud'] as const) {
    const style = mapStyle({ schema, theme, url: 'pmtiles://file:///x.pmtiles', assets: 'file:///x' })
    assert.deepEqual(validateStyleMin(style).map((e) => e.message), [], `${schema} ${theme}`)
    const shaded = mapStyle({ schema, theme, url: 'pmtiles://file:///x.pmtiles', assets: 'file:///x', relief: { tiles: ['https://x/{z}/{x}/{y}.png'], size: 256, maxzoom: 13 }, raised: true })
    assert.deepEqual(validateStyleMin(shaded).map((e) => e.message), [], `relief ${schema} ${theme}`)
    // umbrele stau sub drumuri
    assert.ok(shaded.layers.findIndex((l) => l.id === 'relief') < shaded.layers.findIndex((l) => l.id === 'path'))
    const ids = style.layers.map((l) => l.id)
    assert.equal(new Set(ids).size, ids.length, 'straturi cu același nume')
    // forestierele trec peste celelalte drumuri
    assert.ok(ids.indexOf('track') > ids.indexOf('road-motorway'))
  }
for (const icon of ['water', 'hut', 'camp', 'view', 'fuel', 'hospital', 'ford', 'gate', 'cave', 'peak', 'pass', 'me', 'dot', 'way']) assert.ok(sprite[icon], icon)

const at = (lat: number, lon: number) => inRomania({ lat, lon })
for (const [n, lat, lon] of [['București', 44.43, 26.1], ['Timișoara', 45.75, 21.23], ['Oradea', 47.05, 21.92], ['Satu Mare', 47.79, 22.88], ['Suceava', 47.65, 26.25], ['Iași', 47.16, 27.58], ['Constanța', 44.17, 28.63], ['Sulina', 45.15, 29.65], ['Mangalia', 43.82, 28.58], ['Orșova', 44.72, 22.4], ['Giurgiu', 43.9, 25.97], ['Calafat', 43.99, 22.93], ['Jimbolia', 45.79, 20.72], ['Galați', 45.44, 28.05], ['Sighetu Marmației', 47.93, 23.89], ['Moldoveanu', 45.6, 24.74]] as const)
  assert.ok(at(lat, lon), `${n} e în România`)
for (const [n, lat, lon] of [['Budapesta', 47.5, 19.04], ['Belgrad', 44.8, 20.46], ['Sofia', 42.7, 23.32], ['Chișinău', 47.01, 28.86], ['Varna', 43.2, 27.9], ['Seghedin', 46.25, 20.1], ['Debrețin', 47.53, 21.63], ['Pleven', 43.41, 24.61]] as const)
  assert.ok(!at(lat, lon), `${n} nu e în România`)

// la zoom 14, 512 puncte = o placă: 40 075 km / 2^14 la ecuator
assert.ok(Math.abs(zoomFor(0, 40_075_016.686 / 2 ** 14, 512) - 14) < 1e-9)
assert.ok(zoomFor(45, 100, 140) > zoomFor(45, 2500, 140))
assert.equal(tileCount([25, 45, 25.0001, 45.0001], 6, 14), 9)
// cam 70 × 70 km încap într-o descărcare OpenFreeMap (3000 de plăci), 200 × 200 nu
assert.ok(tileCount([25, 45, 25.89, 45.63], 6, 14) <= 3000)
assert.ok(tileCount([25, 45, 27.5, 46.8], 6, 14) > 3000)
assert.deepEqual(boxOf([{ lat: 1, lon: 2 }, { lat: 3, lon: -4 }]), [-4, 1, 2, 3])
assert.equal(boxOf([]), null)
console.log('harta offroad: OK')

// Mersul fluent: 20 m/s spre nord, o poziție pe secundă (cu întârzieri de până la 0,15 s), camera mutată liniar.
{
  const g = new Glide()
  const M = 1 / 111_195
  let cam = 45
  let from = 45, to = 45, t0 = 0, span = 1
  let again = Infinity
  const drive = (t: number) => {
    from = cam; t0 = t; span = g.span(t); to = g.at(t + span)!.lat
    again = g.live(t) ? t + span * 0.8 : Infinity
  }
  const speeds: number[] = []
  let k = 0
  let due = 0
  for (let t = 0; t < 20_000; t += 20) {
    const old = cam
    cam = from + (to - from) * Math.min(1, (t - t0) / span)
    if (t >= due) { g.fix({ lat: 45 + (20 * due * M) / 1000, lon: 25 }, t); drive(t); k++; due = k * 1000 + (k % 3) * 60 }
    else if (t >= again) drive(t)
    if (t > 5000) speeds.push((cam - old) / M / 0.02)
  }
  assert.ok(Math.min(...speeds) > 15 && Math.max(...speeds) < 25, `harta sacadează: ${Math.min(...speeds)}–${Math.max(...speeds)} m/s`)
  assert.ok(Math.abs(cam - 45) / M - 400 < 12, 'harta rămâne lângă mașină')
}
{
  const g = new Glide()
  g.fix({ lat: 45, lon: 25 }, 0)
  assert.ok(!g.moving && g.span(0) === 300)
  g.fix({ lat: 45.00002, lon: 25 }, 1000); g.fix({ lat: 45.00004, lon: 25 }, 2000)
  // 2 m/s, apoi nicio poziție nouă: a oprit la ultima
  assert.ok(g.at(3000)!.lat > 45.00004); assert.equal(g.at(9000)!.lat, 45.00004); assert.ok(!g.live(9000))
  // tremurul de pe loc și un salt de semnal nu pornesc harta
  g.fix({ lat: 45.000042, lon: 25 }, 9500); assert.ok(!g.moving)
  g.fix({ lat: 45.1, lon: 25 }, 10_500); assert.ok(!g.moving)
}
for (const car of [0.55, 0.62, 0.74]) {
  const y = horizonAt(car, pitchFor(car, 0.24))
  assert.ok(y > 0.12 && y < 0.3, `orizontul la ${y}`)
}
assert.ok(horizonAt(0.7, 60) < 0, 'la 60° orizontul nu se vede')
