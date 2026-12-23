import { useEffect, useRef, useState } from 'react'
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native'
import type { EdgeInsets } from 'react-native-safe-area-context'
import type { RecognizedSign, SignDiag, SignStats } from '../hooks/useSignRecognizer'
import { SIGNS } from '../lib/signs'
import { GENERIC_ICONS, SIGN_ICONS } from '../lib/signIcons'
import { t as tr, useLang } from '../i18n'

export interface SignStatus {
  /** ok = rulează, warn = pornit dar nu rulează (model lipsă, dual, cald), error = a picat */
  tone: 'ok' | 'warn' | 'error'
  text: string
}

interface Props {
  /** ultimul semn recunoscut (rămâne până apare altul) */
  sign: RecognizedSign | null
  /** limita de viteză curentă (rămâne până apare alta) */
  limit: RecognizedSign | null
  /** viteza e peste limita recunoscută */
  over?: boolean
  portrait: boolean
  insets: EdgeInsets
  /** indicatorul de stare; null = funcția e oprită din Setări (nu arătăm nimic) */
  status: SignStatus | null
  /** apăsarea pe indicator pornește / oprește modul diagnostic */
  onToggleDiag?: () => void
  diagOn?: boolean
  /** distanța de sus; lipsă = locul obișnuit */
  topOffset?: number
  /** mărirea pe tabletă */
  k?: number
  /** true = varianta mică e desenată lângă viteză (de HUD); false = viteza e ascunsă, o punem sus */
  chipsInHud?: boolean
}

/** cât stă semnul mare pe ecran după ce apare, apoi rămâne mic lângă viteză */
export const BIG_MS = 4_000

/** true cât semnul e „proaspăt” (în primele BIG_MS); se re-randează singur când expiră */
export function useFresh(sign: RecognizedSign | null) {
  const left = sign ? BIG_MS - (Date.now() - sign.since) : 0
  const [, tick] = useState(0)
  useEffect(() => {
    if (left <= 0) return
    const t = setTimeout(() => tick((n) => n + 1), left + 20)
    return () => clearTimeout(t)
  }, [sign?.since, left > 0]) // eslint-disable-line react-hooks/exhaustive-deps
  return left > 0
}

/** Pictograma unui semn, cu animație scurtă când apare un semn nou: crește mare, apoi se așază. */
function PopIcon({ classId, size, halo, pop = true }: { classId: number; size: number; halo?: boolean; pop?: boolean }) {
  const scale = useRef(new Animated.Value(1)).current
  const glow = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!pop) return
    scale.setValue(1.9)
    glow.setValue(1)
    Animated.parallel([
      Animated.spring(scale, {
        toValue: 1,
        friction: 5,
        tension: 90,
        useNativeDriver: true,
      }),
      Animated.timing(glow, {
        toValue: 0,
        duration: 1400,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start()
  }, [classId, scale, glow, pop])

  // peste limită: semnul pulsează
  const pulse = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!halo) {
      pulse.setValue(0)
      return
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 450,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 450,
          useNativeDriver: true,
        }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [halo, pulse])

  const own = SIGN_ICONS[classId]
  const info = SIGNS[classId]
  // clasele din Mapillary nu au desen propriu: forma după tip + textul semnului
  const src = own ?? GENERIC_ICONS[info?.kind ?? 'info']
  const genericText = own ? null : info?.limit ? String(info.limit) : (info?.label ? tr(info.label) : '')
  if (!src) return null
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View
        style={[
          styles.glow,
          {
            width: size * 1.5,
            height: size * 1.5,
            borderRadius: size,
            left: -size * 0.25,
            top: -size * 0.25,
          },
          {
            opacity: glow,
            transform: [
              {
                scale: glow.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1.3, 0.8],
                }),
              },
            ],
          },
        ]}
      />
      {halo && (
        <Animated.View
          style={[
            styles.halo,
            {
              width: size * 1.25,
              height: size * 1.25,
              borderRadius: size,
              left: -size * 0.125,
              top: -size * 0.125,
            },
            { opacity: pulse },
          ]}
        />
      )}
      <Animated.View style={[styles.iconShadow, { transform: [{ scale }] }]}>
        <Image source={src} style={{ width: size, height: size }} resizeMode="contain" />
        {genericText ? (
          <View
            style={[StyleSheet.absoluteFill, styles.genericWrap, info?.kind === 'warn' && { paddingTop: size * 0.28 }]}
          >
            <Text
              style={[
                styles.genericText,
                { fontSize: info?.limit ? size * 0.32 : size * 0.12 },
                info?.kind === 'info' && { color: '#fff' },
              ]}
              numberOfLines={info?.limit ? 1 : 3}
              adjustsFontSizeToFit
            >
              {genericText}
            </Text>
          </View>
        ) : null}
      </Animated.View>
    </View>
  )
}

/**
 * Semnele recunoscute, mari, sus la mijloc: limita curentă + ultimul alt semn, ca pictograme reale.
 * În modul diagnostic (Setări → Semne), dedesubt și starea: rulează / de ce nu; apăsată, îl oprește.
 */
interface ChipsProps {
  sign: RecognizedSign | null
  limit: RecognizedSign | null
  over?: boolean
  size?: number
  /** limita vine din hartă și e dedusă din tipul drumului: un „~” mic lângă semn */
  estimated?: boolean
}

/** Varianta mică, lângă viteză: limita + ultimul semn, după ce au stat câteva secunde mari. */
export function SignChips({ sign, limit, over, size = 44, estimated }: ChipsProps) {
  const other = sign && !sign.limit ? sign : null
  const freshLimit = useFresh(limit)
  const freshOther = useFresh(other)
  const l = limit && !freshLimit ? limit : null
  const o = other && !freshOther ? other : null
  if (!l && !o) return null
  return (
    <View pointerEvents="none" style={styles.chips}>
      {l ? (
        <View>
          <PopIcon classId={l.classId} size={size} halo={over} pop={false} />
          {estimated ? (
            <View style={[styles.estimated, { top: -size * 0.08, right: -size * 0.08 }]}>
              <Text style={styles.estimatedText}>~</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {o ? <PopIcon classId={o.classId} size={size} pop={false} /> : null}
    </View>
  )
}

/**
 * Semn nou: apare mare, sus la mijloc, câteva secunde (BIG_MS), apoi rămâne mic lângă viteză
 * (SignChips, desenat de HUD). În modul diagnostic, dedesubt și starea: rulează / de ce nu.
 */
export function SignBadge({ sign, limit, over, portrait, insets, status, onToggleDiag, diagOn, chipsInHud, topOffset, k = 1 }: Props) {
  const other = sign && !sign.limit ? sign : null
  const freshLimit = useFresh(limit)
  const freshOther = useFresh(other)
  if (!status) return null
  const bigLimit = limit && freshLimit ? limit : null
  const bigOther = other && freshOther ? other : null
  const size = (portrait ? 112 : 96) * k
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + (topOffset ?? (portrait ? 74 : 10)) * k }]}>
      {(bigLimit || bigOther) && (
        <View pointerEvents="none" style={styles.row}>
          {bigLimit ? <PopIcon classId={bigLimit.classId} size={size} halo={over} /> : null}
          {bigOther ? (
            <View style={styles.col}>
              <PopIcon classId={bigOther.classId} size={size} />
              <Text style={styles.label} numberOfLines={1}>
                {tr(SIGNS[bigOther.classId]?.label ?? bigOther.label)}
              </Text>
            </View>
          ) : null}
        </View>
      )}
      {/* viteza e ascunsă din Setări: varianta mică stă aici, sus */}
      {!chipsInHud && <SignChips sign={sign} limit={limit} over={over} size={40} />}
      {/* starea: mereu când ceva nu merge (pauză, eroare, fără cadre); „rulează” doar în modul diagnostic */}
      {(diagOn || status.tone !== 'ok') && (
        <Pressable onPress={onToggleDiag} hitSlop={10} style={[styles.pill, styles.pillDiag]}>
          <View
            style={[
              styles.dot,
              status.tone === 'ok' ? styles.dotOk : status.tone === 'warn' ? styles.dotWarn : styles.dotErr,
            ]}
          />
          <Text style={styles.pillText} numberOfLines={status.tone === 'error' ? 4 : 1}>
            {status.text}
          </Text>
        </Pressable>
      )}
    </View>
  )
}

interface DiagProps {
  diag: SignDiag | null
  stats: SignStats | null
  insets: EdgeInsets
  portrait: boolean
}

/**
 * Modul diagnostic: cutiile detectorului peste imagine, cu scorul detectorului și ce zice
 * clasificatorul (verde = semn recunoscut, galben = sub prag / „nu e semn”), plus statistici.
 * Preview-ul e „contain”, deci cutiile se pun în dreptunghiul imaginii centrate.
 */
export function SignDiagLayer({ diag, stats, insets, portrait }: DiagProps) {
  useLang()
  const [box, setBox] = useState({ w: 0, h: 0 })
  const fresh = diag && Date.now() - diag.at < 1500 ? diag : null
  let iw = box.w
  let ih = box.h
  if (fresh && box.w && box.h) {
    if (box.w / box.h > fresh.aspect) iw = box.h * fresh.aspect
    else ih = box.w / fresh.aspect
  }
  const ox = (box.w - iw) / 2
  const oy = (box.h - ih) / 2
  const stale = stats ? Date.now() - stats.at > 3000 : true
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) =>
        setBox({
          w: e.nativeEvent.layout.width,
          h: e.nativeEvent.layout.height,
        })
      }
    >
      {fresh?.boxes.map((b, i) => (
        <View
          key={i}
          style={[
            styles.dbox,
            { borderColor: b.ok ? '#2ee66b' : '#ffd400' },
            {
              left: ox + b.x1 * iw,
              top: oy + b.y1 * ih,
              width: (b.x2 - b.x1) * iw,
              height: (b.y2 - b.y1) * ih,
            },
          ]}
        >
          <Text style={[styles.dlabel, { backgroundColor: b.ok ? '#2ee66b' : '#ffd400' }]} numberOfLines={1}>
            {b.classId === 43 ? tr('nu e semn') : (SIGNS[b.classId] ? tr(SIGNS[b.classId].label) : `#${b.classId}`)} {Math.round(b.prob * 100)}{tr('% · det')}{' '}{Math.round(b.det * 100)}%
          </Text>
        </View>
      ))}
      <View style={[styles.dpanel, { top: insets.top + (portrait ? 250 : 130), left: insets.left + 10 }]}>
        <Text style={styles.dtext}>{tr('DIAGNOSTIC SEMNE')}</Text>
        <Text style={styles.dtext}>
          {stats && !stale
            ? tr('{0} analize/s · {1} ms', { 0: stats.rate.toFixed(1), 1: Math.round(stats.ms) })
            : tr('nu vin cadre de la cameră')}
        </Text>
        {stats?.frame ? <Text style={styles.dtext}>{tr('cadru')}{' '}{stats.frame}</Text> : null}
        <Text style={styles.dtext}>{tr('detecții acum:')}{' '}{fresh ? fresh.boxes.length : 0}</Text>
        {stats?.lastError ? (
          <Text style={[styles.dtext, { color: '#ff7b7b' }]} numberOfLines={3}>
            {tr('eroare (')}{stats.errors}/s): {stats.lastError}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  estimated: {
    position: 'absolute',
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  estimatedText: { color: '#fff', fontSize: 13, fontWeight: '700', lineHeight: 15 },
  wrap: {
    position: 'absolute',
    alignSelf: 'center',
    alignItems: 'center',
    gap: 8,
  },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  col: { alignItems: 'center', gap: 4 },
  iconShadow: {
    shadowColor: '#000',
    shadowOpacity: 0.6,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 8,
    borderRadius: 999,
  },
  glow: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.55)' },
  halo: { position: 'absolute', backgroundColor: 'rgba(255,30,30,0.75)' },
  genericWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: '22%',
  },
  genericText: { color: '#000', fontWeight: '900', textAlign: 'center' },
  label: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.7)',
    maxWidth: 220,
    overflow: 'hidden',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  pillDiag: { borderWidth: 1, borderColor: '#2ee66b' },
  pillText: { color: '#fff', fontSize: 12, fontWeight: '700', maxWidth: 320, flexShrink: 1 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  dotOk: { backgroundColor: '#2ee66b' },
  dotWarn: { backgroundColor: '#ffb020' },
  dotErr: { backgroundColor: '#ff4040' },
  dbox: { position: 'absolute', borderWidth: 3, borderRadius: 4 },
  dlabel: {
    position: 'absolute',
    top: -20,
    left: -3,
    color: '#000',
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 4,
    minWidth: 140,
  },
  dpanel: {
    position: 'absolute',
    backgroundColor: 'rgba(0,0,0,0.7)',
    padding: 8,
    borderRadius: 8,
    maxWidth: 300,
  },
  dtext: { color: '#9dffb8', fontSize: 11, fontFamily: 'monospace' },
})
