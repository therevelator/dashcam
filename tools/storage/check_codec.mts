// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// node --experimental-strip-types tools/storage/check_codec.mts
import assert from 'node:assert/strict'
import { AUDIO_BPS, gbPerHour, loopChoices, planVideo, videoBitRate, nightBitRate } from '../../src/lib/videoCodec.ts'

const UHD = { width: 2160, height: 3840 }
const QHD = { width: 1440, height: 2560 }
const FHD = { width: 1080, height: 1920 }
const HD = { width: 720, height: 1280 }
const SMALL = [HD, FHD, QHD, UHD]
const enc = (mime, a, b = a) => ({ mime, maxShortSide: a, maxShortSide60: b })
const env = (encoders, more = {}) => ({ ios: false, encoders, ...more })
const plan = (choice, size, fps, e) => {
  const p = planVideo(choice, size, fps, e, SMALL)
  return [p.mime?.slice(6), p.fps, Math.min(p.size.width, p.size.height)]
}
const modern = env([enc('video/hevc', 2160), enc('video/avc', 2160)])
assert.deepEqual(plan('hevc', UHD, 60, modern), ['hevc', 60, 2160])
assert.deepEqual(plan('hevc', { width: 3840, height: 2160 }, 30, modern), ['hevc', 30, 2160], 'orientarea nu contează')
assert.deepEqual(plan('h264', UHD, 30, modern), ['avc', 30, 2160])
assert.deepEqual(plan('av1', UHD, 30, modern), ['hevc', 30, 2160], 'fără AV1 în cip')
// Android 7 fără H.265, H.264 până la 1080p
const old = env([enc('video/avc', 1080, 720)])
assert.deepEqual(plan('hevc', FHD, 30, old), ['avc', 30, 1080])
assert.deepEqual(plan('hevc', FHD, 60, old), ['avc', 30, 1080], '60 de cadre nu merg la 1080p: rămâne rezoluția')
assert.deepEqual(plan('hevc', HD, 60, old), ['avc', 60, 720])
assert.deepEqual(plan('hevc', UHD, 60, old), ['avc', 30, 1080], '4K nu merge: cea mai mare rezoluție din cip')
assert.deepEqual(plan('hevc', UHD, 60, env([enc('video/hevc', 2160, 1080), enc('video/avc', 2160)])), ['avc', 60, 2160], 'H.265 fără 4K60: H.264 la ce s-a cerut')
assert.deepEqual(plan('hevc', UHD, 30, env([])), [undefined, 30, 2160], 'nu știm nimic: alege telefonul')
assert.deepEqual(plan('hevc', UHD, 30, { ...modern, broken: ['video/hevc'] }), ['avc', 30, 2160])
assert.deepEqual(plan('hevc', UHD, 30, { ...modern, broken: ['video/hevc', 'video/avc'] }), [undefined, 30, 2160])
assert.deepEqual(plan('h264', UHD, 30, { ...modern, hdr: true }), [undefined, 30, 2160], 'H.264 nu duce HDR')
assert.deepEqual(plan('av1', UHD, 60, { ios: true, encoders: [] }), ['hevc', 60, 2160])

const mbps = (q, size, fps, mime = 'video/hevc', manual) => Math.round(videoBitRate(q, { mime, fps, size }, manual) / 1e5) / 10
assert.deepEqual(['low', 'medium', 'high'].map((q) => mbps(q, UHD, 30)), [8, 10, 12])
assert.deepEqual(['low', 'medium', 'high'].map((q) => mbps(q, UHD, 60)), [14, 17, 20])
assert.deepEqual(['low', 'medium', 'high'].map((q) => mbps(q, FHD, 30)), [2.8, 3.5, 4.2])
assert.equal(mbps('high', FHD, 60, 'video/avc', 40), 40, 'bitrate-ul pus de mână e luat exact')

assert.equal(nightBitRate(10e6), 15e6)
assert.equal(nightBitRate(12e6, 12), 12e6, 'noaptea, bitrate-ul pus de mână rămâne exact')

assert.deepEqual(loopChoices([4, 128], 256e9, 128), [4, 128], 'telefon de 256 GB: bucla de 256 nu încape')
assert.deepEqual(loopChoices([4, 128], 1000e9, 100), [4, 100, 128, 256, 512])

console.log('4K | fps | codec | treaptă | Mbps | MB / 3 min | GB / oră | GB / 30 zile × 1 h (GB zecimali, cu sunet)')
for (const fps of [30, 60])
  for (const mime of ['video/hevc', 'video/avc'])
    for (const q of ['low', 'medium', 'high']) {
      const b = videoBitRate(q, { mime, fps, size: UHD }) + AUDIO_BPS
      console.log(`4K | ${fps} | ${mime} | ${q} | ${mbps(q, UHD, fps, mime)} | ${Math.round((b * 180) / 8e6)} | ${((b * 3600) / 8e9).toFixed(1)} | ${Math.round((b * 3600 * 30) / 8e9)}`)
    }
for (const size of [FHD, QHD, { width: 4320, height: 7680 }]) console.log(size.width, [30, 60].map((f) => ['low', 'medium', 'high'].map((q) => mbps(q, size, f)).join(' / ')).join(' · '))
assert.ok(gbPerHour(10e6) > 4.1 && gbPerHour(10e6) < 4.3)
console.log('codecul filmării: OK')
