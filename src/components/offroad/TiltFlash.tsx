import { useEffect, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, StyleSheet } from 'react-native'
import { currentCarTilt } from '../../lib/offroad'
import { offroadTilt, useSettings } from '../../lib/settings'

/** o clipire pe secundă: sub 3 pe secundă, limita pentru cine are epilepsie fotosensibilă */
const HALF_MS = 500

/** Ecranul roșu transparent care pulsează cât mașina e înclinată peste unghiul ales. Stă peste orice ecran, dar lasă atingerile să treacă. */
export function TiltFlash() {
  const o = useSettings().offroad
  const on = o.enabled && offroadTilt(o) && o.tiltAlerts
  const [danger, setDanger] = useState(false)
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => setDanger(currentCarTilt()?.level === 2), 150)
    return () => {
      clearInterval(id)
      setDanger(false)
    }
  }, [on])
  return on && danger ? <Pulse /> : null
}

function Pulse() {
  const [t] = useState(() => new Animated.Value(1))
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null
    let live = true
    const start = (still: boolean) => {
      // „reducere mișcare” din telefon: roșu, dar fără clipire
      if (!live || still) return
      const go = (toValue: number) => Animated.timing(t, { toValue, duration: HALF_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false })
      loop = Animated.loop(Animated.sequence([go(0.15), go(1)]))
      loop.start()
    }
    AccessibilityInfo.isReduceMotionEnabled().then(start, () => start(false))
    return () => {
      live = false
      loop?.stop()
    }
  }, [t])
  return <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, st.red, { opacity: t }]} />
}

const st = StyleSheet.create({
  // marginea mai tare decât mijlocul: se vede din colțul ochiului, iar imaginea rămâne vizibilă
  red: { backgroundColor: 'rgba(255,20,20,0.36)', borderWidth: 14, borderColor: 'rgba(255,20,20,0.6)' },
})
