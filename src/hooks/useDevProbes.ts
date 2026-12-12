import { useEffect } from 'react'
import { getThermal } from '../../modules/dashcam-storage/src'
import { DEV_TOOLS } from '../lib/device'
import { devSet, hookConsole } from '../lib/devMetrics'
import { currentFreeBytes } from '../lib/storage'

declare const HermesInternal: { getInstrumentedStats?: () => Record<string, number> } | undefined

/**
 * Developer mode (doar build-ul de test): FPS-ul interfeței (JS), blocajele firului JS, memoria
 * Hermes, starea termică și viteza de scriere pe stocare (din scăderea spațiului liber). În APK-ul
 * public nu pornește nimic.
 */
export function useDevProbes(enabled: boolean) {
  useEffect(() => {
    if (!DEV_TOOLS) return
    hookConsole()
  }, [])
  useEffect(() => {
    if (!DEV_TOOLS || !enabled) return
    let frames = 0
    let raf = 0
    const loop = () => {
      frames++
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    // blocajele firului JS: cât întârzie un timer de 100 ms
    let worstLag = 0
    let expected = Date.now() + 100
    const lagId = setInterval(() => {
      const now = Date.now()
      worstLag = Math.max(worstLag, now - expected)
      expected = now + 100
    }, 100)
    let lastFree = currentFreeBytes()
    let lastAt = Date.now()
    let writeAvg = 0
    const id = setInterval(() => {
      const now = Date.now()
      const dt = (now - lastAt) / 1000
      devSet('UI: FPS (JS)', Math.round(frames / dt))
      devSet('UI: blocaj max fir JS', `${worstLag} ms`)
      frames = 0
      worstLag = 0
      try {
        const st = typeof HermesInternal !== 'undefined' ? HermesInternal?.getInstrumentedStats?.() : undefined
        if (st?.js_heapSize) devSet('Memorie: heap JS', `${(st.js_heapSize / 1048576).toFixed(0)} MB (alocat ${((st.js_allocatedBytes ?? 0) / 1048576).toFixed(0)} MB)`)
      } catch {}
      const th = getThermal()
      devSet(
        'Termic',
        `${th.batteryTempC != null ? `${th.batteryTempC.toFixed(1)} °C baterie` : '—'} · stare ${th.status ?? '—'}${
          th.headroom != null ? ` · headroom ${th.headroom.toFixed(2)}` : ''
        }`,
      )
      const free = currentFreeBytes()
      const written = lastFree - free
      // ștergerile din buclă eliberează spațiu: atunci nu știm, păstrăm media
      if (written >= 0) writeAvg = writeAvg ? writeAvg * 0.6 + (written / dt) * 0.4 : written / dt
      devSet('Stocare: scriere', `${(writeAvg / 1048576).toFixed(1)} MB/s · liber ${(free / 1073741824).toFixed(1)} GB`)
      lastFree = free
      lastAt = now
    }, 2000)
    return () => {
      cancelAnimationFrame(raf)
      clearInterval(lagId)
      clearInterval(id)
    }
  }, [enabled])
}
