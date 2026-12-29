/** atât timp fără nicio analiză reușită înseamnă că al treilea output nu dă cadre */
export const FRAMES_SILENT_MS = 10_000
/** cadrele vin, dar nu se pot citi (comutarea camerei dă erori 1–2 s, apoi își revine singură) */
export const FRAMES_FAILING_MS = 6000
export const FRAMES_CHECK_MS = 2000
/** pauză mai lungă între două verificări = telefonul a dormit, nu camera a tăcut */
const SLEPT_MS = 5000

/**
 * Hotărăște când semnele trec de pe cadrele camerei pe imaginea de pe ecran. Numără doar timpul cu
 * aplicația în față: în fundal timerele dorm, iar la întoarcere „ultima analiză” e veche de minute
 * deși camera e bună. Înainte trecea pe ecran la fiecare revenire și repornea camera.
 */
export class FramesWatch {
  private since: number
  private last: number

  constructor(now: number) {
    this.since = this.last = now
  }

  /** aplicația a revenit în față: camera are din nou timpul întreg */
  restart(now: number) {
    this.since = this.last = now
  }

  /** `running` = aplicația e în față și semnele nu sunt în pauză; `errSince` = 0 fără erori */
  step(now: number, running: boolean, lastOkAt: number, errSince: number): 'silent' | 'failing' | null {
    if (!running || now - this.last > SLEPT_MS) this.since = now
    this.last = now
    if (errSince > 0 && now - Math.max(this.since, errSince) >= FRAMES_FAILING_MS) return 'failing'
    return now - Math.max(this.since, lastOkAt) >= FRAMES_SILENT_MS ? 'silent' : null
  }
}
