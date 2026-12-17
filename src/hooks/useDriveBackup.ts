import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { runDriveBackup } from '../lib/driveBackup'
import { driveConnected } from '../lib/gdrive'
import { getSettings } from '../lib/settings'

const EVERY_MS = 2 * 60_000

/**
 * Backup-ul automat pe Google Drive: cât e aplicația deschisă, o verificare la 2 minute. Urcă doar
 * pe Wi-Fi și NU în timpul mersului (înregistrare la condus): acasă / în parcare, cu telefonul pe
 * rețeaua de acasă. Se oprește singur la plecare sau când dispare Wi-Fi-ul.
 */
export function useDriveBackup(o: { recording: boolean; parking: boolean }) {
  const ref = useRef(o)
  ref.current = o
  useEffect(() => {
    const driving = () => ref.current.recording && !ref.current.parking
    const tick = () => {
      const d = getSettings().drive
      if (!d.autoBackup || !driveConnected(d) || driving() || AppState.currentState !== 'active') return
      void runDriveBackup({ stop: () => driving() || AppState.currentState !== 'active' })
    }
    const first = setTimeout(tick, 20_000)
    const id = setInterval(tick, EVERY_MS)
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') setTimeout(tick, 5000)
    })
    return () => {
      clearTimeout(first)
      clearInterval(id)
      sub.remove()
    }
  }, [])
}
