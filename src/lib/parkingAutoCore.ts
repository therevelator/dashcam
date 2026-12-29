/** Când pleacă mașina, când stă și când pornește singură filmarea. Fără React Native: rulează și în Node (tools/parking). */

/** GPS-ul „tremură” cu mașina oprită: sub atât nu e mers, iar între praguri trebuie să țină câteva secunde */
const JITTER_KMH = 3
const SURE_KMH = 7
const HOLD_MS = 3_000

/** De când stă mașina pe loc. */
export class StillClock {
  private since: number | null = null
  private crawl: number | null = null
  private moving = true

  reset() {
    this.since = null
    this.crawl = null
    this.moving = true
  }

  /** o viteză (km/h; null = fără semnal); întoarce de când stă, sau null dacă merge ori nu se știe */
  feed(kmh: number | null, now: number): number | null {
    // fără semnal rămâne ce se știa: într-un tunel mașina merge, într-o parcare acoperită stă
    if (kmh == null) return this.since
    if (kmh >= JITTER_KMH) {
      this.crawl ??= now
      if (kmh >= SURE_KMH || now - this.crawl >= HOLD_MS) {
        this.moving = true
        this.since = null
      }
      return this.since
    }
    this.crawl = null
    if (this.moving) {
      this.moving = false
      this.since = now
    }
    return this.since
  }
}

const metres = (a: Spot, b: Spot) => {
  const y = (b.lat - a.lat) * 111_320
  const x = (b.lon - a.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180)
  return Math.hypot(x, y)
}
export interface Spot {
  lat: number
  lon: number
}

/** Telefonul nu spune mereu viteza: atunci se vede din poziție dacă mașina s-a mișcat. */
export class SpeedGuess {
  private at: Spot | null = null

  /** km/h, sau null când nu se știe */
  feed(kmh: number | null, here: Spot, accuracy: number | null | undefined): number | null {
    if (kmh != null) {
      this.at = here
      return kmh
    }
    if (this.at && metres(this.at, here) < Math.max(25, accuracy ?? 0)) return 0
    const known = !!this.at
    this.at = here
    return known ? LEAVE_KMH : null
  }
}

/** peste viteza asta, ținută câteva secunde, mașina a plecat din parcare */
export const LEAVE_KMH = 10
export const LEAVE_HOLD_MS = 3_000
/** Parcare apăsat chiar când oprești: GPS-ul mai arată mers câteva secunde și asta nu e o plecare */
export const LEAVE_HOLD_ENTRY_MS = 10_000
/** mai imprecis de atât, viteza GPS din parcare nu e de crezut */
const LEAVE_ACCURACY_M = 30
/** la atâția metri de locul unde a stat (și de două ori peste eroarea GPS), ținut atât, a plecat orice ar zice viteza */
const LEAVE_FAR_M = 150
const LEAVE_FAR_HOLD_MS = 10_000

/** A plecat mașina din parcare? */
export class LeaveWatch {
  private since: number | null = null
  /** a stat măcar o clipă de la intrarea în Parcare */
  private settled = false
  private spot: Spot | null = null
  private farSince: number | null = null

  reset() {
    this.since = null
    this.settled = false
    this.spot = null
    this.farSince = null
  }

  feed(kmh: number | null, accuracy: number | null | undefined, now: number, here?: Spot): boolean {
    if (this.far(kmh, accuracy, now, here)) return true
    if (kmh == null || kmh < LEAVE_KMH || (accuracy != null && accuracy > LEAVE_ACCURACY_M)) {
      this.since = null
      this.settled = true
      return false
    }
    this.since ??= now
    return now - this.since >= (this.settled ? LEAVE_HOLD_MS : LEAVE_HOLD_ENTRY_MS)
  }

  /** GPS slab sau fără viteză: plecarea se vede din cât de departe e mașina de locul ei */
  private far(kmh: number | null, accuracy: number | null | undefined, now: number, here?: Spot): boolean {
    if (!here || accuracy == null) return false
    if (!this.spot) {
      // locul se ia abia după ce mașina chiar a oprit
      if ((kmh ?? 0) < JITTER_KMH && accuracy <= LEAVE_FAR_M) this.spot = here
      return false
    }
    if (metres(this.spot, here) < Math.max(LEAVE_FAR_M, 2 * accuracy)) {
      this.farSince = null
      return false
    }
    this.farSince ??= now
    return now - this.farSince >= LEAVE_FAR_HOLD_MS
  }
}

// ---- filmarea care pornește singură ----

/** atât după o oprire, plecarea continuă filmarea (Auto-resume); mai târziu e un drum nou (Auto-record) */
export const RESUME_MS = 30 * 60_000
/** sub viteza asta, ținută atât, mașina s-a oprit */
const STILL_KMH = 3
const STILL_MS = 5_000
/** mai imprecis de atât, viteza GPS nu e de crezut */
const ACCURACY_M = 50
/** după o pornire cerută, atât nu mai cerem alta: camera are nevoie de timp */
const AGAIN_MS = 20_000

export interface DriveTick {
  now: number
  /** km/h; null = nu se știe */
  kmh: number | null
  accuracy?: number | null
  /** telefonul e în priză; null = nu se știe */
  plugged: boolean | null
  /** se filmează sau s-a cerut filmarea */
  recording: boolean
  autoRecord: boolean
  autoResume: boolean
}

export class AutoDrive {
  /** ultima oprire; `rested` = de atunci mașina a stat sau curentul s-a întrerupt, deci urmează o plecare */
  private stop: { at: number; rested: boolean } | null = null
  private still: number | null = null
  private moving: number | null = null
  private plugged: boolean | null = null
  private askedAt = -Infinity
  private blocked = false
  /** abia oprită: cât se închide clipul încă „se filmează”, dar nu e o pornire nouă */
  private closing = false

  /** oprită cu totul (Finish din Offroad, „Oprește” a doua oară): nu pornește nimic până nu pornești tu */
  block() {
    this.blocked = true
    this.closing = true
  }

  /** `byUser`: oprită din mers cu degetul, nu repornește până nu stă mașina o dată */
  stopped(now: number, byUser: boolean) {
    this.stop = { at: now, rested: !byUser }
    this.closing = true
    this.still = this.moving = null
    this.askedAt = -Infinity
  }

  feed(t: DriveTick): 'record' | 'resume' | null {
    const flip = t.plugged != null && this.plugged != null && t.plugged !== this.plugged
    if (t.plugged != null) this.plugged = t.plugged
    if (t.recording) {
      if (this.closing) return null
      this.blocked = false
      this.stop = null
      this.still = this.moving = null
      return null
    }
    this.closing = false
    const kmh = t.accuracy != null && t.accuracy > ACCURACY_M ? null : t.kmh
    this.still = kmh != null && kmh < STILL_KMH ? this.still ?? t.now : null
    this.moving = kmh != null && kmh >= LEAVE_KMH ? this.moving ?? t.now : null
    if (this.stop && (flip || (this.still != null && t.now - this.still >= STILL_MS))) this.stop.rested = true
    if (this.moving == null || t.now - this.moving < LEAVE_HOLD_MS || t.now - this.askedAt < AGAIN_MS) return null
    if (this.blocked || (this.stop && !this.stop.rested)) return null
    const resume = !!this.stop && t.now - this.stop.at <= RESUME_MS
    if (!(resume ? t.autoResume : t.autoRecord)) return null
    this.askedAt = t.now
    return resume ? 'resume' : 'record'
  }
}

/** Baterie prea mică pentru filmat. `level` 0…1, negativ = nu se știe (atunci nu oprim nimic). */
export const batteryTooLow = (level: number, plugged: boolean, minPct: number) => !plugged && level >= 0 && Math.round(level * 100) <= minPct
