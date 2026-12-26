/** Când trece singură aplicația între Condus și Parcare. Fără React Native: rulează și în Node (tools/parking). */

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

/** peste viteza asta, ținută câteva secunde, mașina a plecat din parcare */
export const LEAVE_KMH = 10
export const LEAVE_HOLD_MS = 3_000
/** Parcare apăsat chiar când oprești: GPS-ul mai arată mers câteva secunde și asta nu e o plecare */
export const LEAVE_HOLD_ENTRY_MS = 10_000
/** mai imprecis de atât, viteza GPS din parcare nu e de crezut */
const LEAVE_ACCURACY_M = 30

/** A plecat mașina din parcare? */
export class LeaveWatch {
  private since: number | null = null
  /** a stat măcar o clipă de la intrarea în Parcare */
  private settled = false

  reset() {
    this.since = null
    this.settled = false
  }

  feed(kmh: number | null, accuracy: number | null | undefined, now: number): boolean {
    if (kmh == null || kmh < LEAVE_KMH || (accuracy != null && accuracy > LEAVE_ACCURACY_M)) {
      this.since = null
      this.settled = true
      return false
    }
    this.since ??= now
    return now - this.since >= (this.settled ? LEAVE_HOLD_MS : LEAVE_HOLD_ENTRY_MS)
  }
}
