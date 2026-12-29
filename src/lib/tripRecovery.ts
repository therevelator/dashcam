import { File, Paths } from 'expo-file-system'
import { t as tr } from '../i18n'
import { journalEnd, journalRestore, journalSnapshot } from './journal'
import { cutRun, exitText } from './lastRun'
import { scoreJournal } from './score'
import { restoreSamples, samplesSince, type TrackSample } from './track'
import { endTrip, setTripScore, tripActive, tripRestore, tripSnapshot } from './trip'

/**
 * Drumul în curs stă în memorie. Dacă aplicația e închisă din lista de aplicații, telefonul rămâne fără
 * baterie sau sistemul o oprește, se pierdea cu totul. La 30 s îl scriem pe disc: cifrele și evenimentele
 * se rescriu, traseul se adaugă la coadă. La următoarea pornire doar îl salvăm în Călătorii; nu repornește nimic.
 */
const files = (offroad: boolean) => {
  const name = offroad ? 'offroad-open' : 'trip-open'
  return { head: new File(Paths.document, `${name}.json`), route: new File(Paths.document, `${name}-route.jsonl`) }
}

interface Saved {
  trip: NonNullable<ReturnType<typeof tripSnapshot>>
  journal: ReturnType<typeof journalSnapshot>
}

/** drumul scris acum și ultima probă ajunsă pe disc */
let writing = 0
let lastT = 0

export function saveOpenTrip() {
  const trip = tripSnapshot()
  if (!trip) return
  // drumul normal ținut deoparte cât e Offroad își păstrează copia lui
  const { head, route } = files(!!trip.offroad)
  try {
    if (writing !== trip.start) {
      writing = trip.start
      lastT = trip.start - 1
      if (route.exists) route.delete()
      route.create()
    }
    const fresh = samplesSince(lastT)
    if (fresh.length) {
      route.writeSync(fresh.map((s) => JSON.stringify(s)).join('\n') + '\n', { append: true })
      lastT = fresh[fresh.length - 1].t
    }
    // întâi într-un fișier separat: oprirea în timpul scrierii nu strică varianta bună
    const tmp = new File(Paths.document, 'trip-open.tmp')
    tmp.writeSync(JSON.stringify({ trip, journal: journalSnapshot() } satisfies Saved))
    tmp.moveSync(head, { overwrite: true })
  } catch (e) {
    console.warn('Copia drumului nu s-a scris', e)
  }
}

/** Drumul s-a încheiat normal: copia nu mai e de folos. */
export function dropOpenTrip(offroad = false) {
  writing = 0
  for (const f of Object.values(files(offroad)))
    try {
      if (f.exists) f.delete()
    } catch {}
}

/** La pornire, înaintea primului ecran: drumul rămas deschis se încheie la ultima lui probă. */
export function recoverOpenTrip() {
  recover(false)
  recover(true)
}

function recover(offroad: boolean) {
  const { head, route } = files(offroad)
  if (!head.exists || tripActive()) return
  try {
    const { trip, journal } = JSON.parse(head.textSync()) as Saved
    const samples = (route.exists ? route.textSync() : '').split('\n').flatMap((l): TrackSample[] => {
      if (!l) return []
      try {
        const s = JSON.parse(l) as TrackSample
        // altitudinea necunoscută e NaN, care în JSON devine null
        return [{ ...s, alt: s.alt ?? NaN }]
      } catch {
        // ultimul rând poate fi tăiat
        return []
      }
    })
    const end = trip.pausedAt ?? samples[samples.length - 1]?.t ?? trip.lastT ?? trip.start
    restoreSamples(samples)
    tripRestore(trip)
    if (journal) journalRestore(journal)
    const s = endTrip(end)
    const j = journalEnd(s, tr('aplicația s-a închis în timpul drumului: {why}', { why: exitText(cutRun()?.cause ?? 'unknown') }), end)
    if (s && j && !s.offroad) setTripScore(s, scoreJournal(j).total)
  } catch (e) {
    console.warn('Drumul rămas deschis nu s-a putut citi', e)
  }
  dropOpenTrip(offroad)
}
