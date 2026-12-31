// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// node --experimental-strip-types tools/storage/check_codec.mts
import assert from 'node:assert/strict'
import { gbPerHour, loopChoices, pickCodec, videoBitRate } from '../../src/lib/videoCodec.ts'

const UHD = { width: 2160, height: 3840 }
const FHD = { width: 1080, height: 1920 }
const hevc4k = { mime: 'video/hevc', maxShortSide: 2160 }
const av1 = { mime: 'video/av01', maxShortSide: 2160 }
const avc = { mime: 'video/avc', maxShortSide: 2160 }
const env = (encoders, more = {}) => ({ ios: false, oldAndroid: false, encoders, ...more })

assert.equal(pickCodec('auto', UHD, env([hevc4k, av1, avc])), 'video/hevc', 'Auto = HEVC, nu AV1')
assert.equal(pickCodec('auto', UHD, env([avc])), undefined, 'fără HEVC în cip alege telefonul')
assert.equal(pickCodec('auto', UHD, env([{ ...hevc4k, maxShortSide: 1080 }])), undefined, 'HEVC doar până la 1080p nu se cere la 4K')
assert.equal(pickCodec('auto', { width: 3840, height: 2160 }, env([hevc4k])), 'video/hevc', 'orientarea mărimii nu contează')
assert.equal(pickCodec('auto', UHD, env([hevc4k], { oldAndroid: true })), undefined, 'Android vechi: Auto ca înainte')
assert.equal(pickCodec('hevc', UHD, env([hevc4k], { oldAndroid: true })), 'video/hevc', 'dar se poate cere')
assert.equal(pickCodec('av1', UHD, env([hevc4k, av1])), 'video/av01')
assert.equal(pickCodec('av1', UHD, env([hevc4k])), 'video/hevc', 'fără AV1 în cip coboară pe HEVC')
assert.equal(pickCodec('auto', UHD, env([hevc4k], { broken: ['video/hevc'] })), undefined, 'codecul care nu a pornit nu se mai cere')
assert.equal(pickCodec('h264', UHD, env([hevc4k, avc], { hdr: true })), undefined, 'H.264 nu duce HDR')
assert.equal(pickCodec('auto', UHD, env([], { ios: true })), 'video/hevc')
assert.equal(pickCodec('av1', UHD, env([], { ios: true })), 'video/hevc')

const mbps = (...a) => Math.round((videoBitRate(...a) ?? 0) / 1e6)
assert.deepEqual(['low', 'medium', 'high', 'max'].map((l) => mbps(l, UHD)), [12, 22, 35, 55], 'treptele vechi neschimbate')
assert.deepEqual([mbps('auto', UHD, 'video/hevc'), mbps('auto', UHD, 'video/av01')], [22, 17])
assert.equal(videoBitRate('auto', FHD, 'video/hevc'), undefined, 'Auto la 1080p rămâne al telefonului')
assert.equal(videoBitRate('auto', UHD, 'video/avc'), undefined, 'Auto cu H.264 rămâne al telefonului')
assert.equal(videoBitRate('auto', UHD), undefined)

assert.deepEqual(loopChoices([4, 128], 256e9, 128), [4, 128], 'telefon de 256 GB: bucla de 256 nu încape')
assert.deepEqual(loopChoices([4, 128], 1000e9, 100), [4, 100, 128, 256, 512])

for (const [n, bps] of [['profil telefon 48 Mbps', 48e6], ['HEVC Standard', videoBitRate('medium', UHD)], ['AV1 Standard', videoBitRate('medium', UHD, 'video/av01')], ['HEVC Economic', videoBitRate('low', UHD)], ['AV1 Economic', videoBitRate('low', UHD, 'video/av01')]])
  console.log(`4K ${n}: ${gbPerHour(bps).toFixed(1)} GB/oră; 30 de zile: ${[0.5, 1, 2, 24].map((h) => `${h} h/zi ${Math.round(gbPerHour(bps) * 30 * h)} GB`).join(', ')}`)
console.log('codecul filmării: OK')
