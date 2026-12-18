import { requireOptionalNativeModule, type EventSubscription } from 'expo'

export interface BondedDevice {
  name: string
  address: string
  /** 1 = Bluetooth clasic, 2 = doar BLE, 3 = dual, 0 = necunoscut */
  type: number
}

interface ObdNative {
  isSupported(): boolean
  isEnabled(): boolean
  hasPermission(): boolean
  bondedDevices(): BondedDevice[]
  connect(address: string): Promise<string>
  /** BLE (GATT): caută adaptoare în jur, `ms` milisecunde */
  scanBle?(ms: number): Promise<{ name: string; address: string; rssi: number }[]>
  /** BLE: conectare după adresă (Android) / identificator (iOS); întoarce numele */
  connectBle?(address: string): Promise<string>
  send(cmd: string, timeoutMs: number): Promise<string>
  isConnected(): boolean
  disconnect(): Promise<void>
  addListener(name: 'onObdDisconnected', listener: (e: { reason: string }) => void): EventSubscription
}

/** Legătura cu adaptorul ELM327: Bluetooth clasic (Android) sau BLE (Android + iOS). */
export const obdNative = requireOptionalNativeModule<ObdNative>('DashcamObd')

export const obdAvailable = () => {
  try {
    return !!obdNative?.isSupported()
  } catch {
    return false
  }
}
