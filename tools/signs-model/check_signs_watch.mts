// @ts-nocheck (Node-only verification script)
import assert from 'node:assert/strict'
import { FRAMES_CHECK_MS, FramesWatch } from '../../src/lib/signsWatch.ts'

/** verificări din 2 în 2 secunde între două momente; întoarce prima hotărâre și când a venit */
const run = (w, from, to, { running = true, ok = () => 0, err = 0 } = {}) => {
  for (let t = from; t <= to; t += FRAMES_CHECK_MS) {
    const why = w.step(t, running, ok(t), err)
    if (why) return { why, after: t - from }
  }
  return null
}
const good = { ok: (t) => t - 300 }

// cadrele se citesc: rămâne pe ele
assert.equal(run(new FramesWatch(0), 0, 600_000, good), null)
// camera nu dă niciun cadru: trece după 10 s
assert.deepEqual(run(new FramesWatch(0), 0, 60_000), { why: 'silent', after: 10_000 })
// cadre necitibile: după 6 s
assert.deepEqual(run(new FramesWatch(0), 0, 60_000, { err: 1 }), { why: 'failing', after: 8000 })

// aplicația stă 5 minute în fundal cu timerele oprite, apoi revine (cazul din jurnal): nu trece
let w = new FramesWatch(0)
run(w, 0, 60_000, good)
const back = 360_000
assert.equal(w.step(back, true, 59_700, 0), null)
// camera repornește în 4 s, apoi totul merge
assert.equal(run(w, back + 2000, back + 4000, { ok: () => 59_700 }), null)
assert.equal(run(w, back + 6000, back + 60_000, good), null)
// la fel dacă ultima analiză dinainte de fundal era o eroare
w = new FramesWatch(0)
run(w, 0, 60_000, good)
assert.equal(w.step(back, true, 59_000, 59_500), null)
// revenire scurtă, sub pragul de „a dormit”: o anunță aplicația
w = new FramesWatch(0)
run(w, 0, 4000)
w.restart(8000)
assert.equal(run(w, 8000, 16_000), null)
// după revenire camera chiar tace: trece tot după 10 s
w = new FramesWatch(0)
run(w, 0, 60_000, good)
assert.deepEqual(run(w, back, back + 60_000, { ok: () => 59_700 }), { why: 'silent', after: 10_000 })
// în fundal cu timerele pornite sau cu semnele în pauză nu se numără
w = new FramesWatch(0)
assert.equal(run(w, 0, 120_000, { running: false }), null)
assert.equal(run(w, 122_000, 128_000), null)

console.log('OK: trecerea semnelor de pe cadre pe ecran')
