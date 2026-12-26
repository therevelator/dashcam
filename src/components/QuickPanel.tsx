import { type ComponentProps, useEffect } from 'react'
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import type { EdgeInsets } from 'react-native-safe-area-context'
import { t as tr, useLang } from '../i18n'
import { type AppSettings, applyHudPreset, DECK_OBD_OPTIONS, TOP_BAR_OPTIONS, updateSettings, useSettings } from '../lib/settings'
import { SIGNS_SUPPORTED } from '../lib/device'
import { useObdLinked } from '../lib/obd/obd'
import { notify } from '../lib/events'
import { downloadSignsModel, useSignsModelStatus } from '../lib/signs'
import { setSignsAutoOff, useSignsAutoOff } from '../hooks/useSignsLoad'
import { OFF_VIEWS, setOffView } from './CameraOff'
import { isDeckTheme, UI_THEMES } from './hud'
import { colors } from './ui'
import { Ionicons, Text } from './scaled'
import { useScreenLayout } from '../hooks/useScreenLayout'

type Icon = ComponentProps<typeof Ionicons>['name']

/**
 * Acces rapid peste cameră (butonul cu glisoare): ce se schimbă des din mers, fără să intri în
 * meniu. Totul scrie în setări, deci rămâne salvat; aceleași opțiuni sunt și în Meniu.
 * Portret: panou jos. Landscape: panou pe dreapta. Atingerea în afară îl închide.
 */
export function QuickPanel({
  portrait,
  insets,
  micOn,
  onMic,
  onSave,
  onClose,
  onOpenMenu,
  onOpenDashboard,
  onOpenObd,
  onOpenOffroad,
  cameraOff,
  onMap,
  onNav,
  wayOn,
  onWay,
}: {
  portrait: boolean
  insets: EdgeInsets
  micOn: boolean
  onMic: () => void
  /** păstrează clipul de acum; lipsește cu camera oprită */
  onSave?: () => void
  onClose: () => void
  onOpenMenu: () => void
  onOpenDashboard?: () => void
  onOpenObd?: () => void
  onOpenOffroad?: () => void
  /** camera e oprită: aici se alege ce ia locul imaginii */
  cameraOff?: boolean
  /** harta mare; lipsește în Parcare */
  onMap?: () => void
  /** drumul înapoi e pornit */
  /** căutarea unui loc și navigația */
  onNav?: () => void
  wayOn?: boolean
  onWay?: () => void
}) {
  const { tablet, k } = useScreenLayout()
  // „înapoi” închide panoul, nu aplicația
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => (onClose(), true))
    return () => sub.remove()
  }, [onClose])
  useLang()
  const s = useSettings()
  const set = (fn: (x: AppSettings) => AppSettings) => updateSettings(fn)
  const obd = s.obd.enabled
  const linked = useObdLinked() && obd
  const signsModel = useSignsModelStatus()
  const signsAutoOff = useSignsAutoOff()
  const signsOn = s.signs.enabled && !signsAutoOff && !s.offroad.enabled
  const toggleSigns = () => {
    if (s.offroad.enabled) return notify(tr('În modul Offroad semnele sunt oprite'))
    // oprite de aplicație: apăsarea le repornește, setarea era deja pornită
    setSignsAutoOff(false)
    set((x) => ({ ...x, signs: { ...x.signs, enabled: !signsOn } }))
    if (!signsOn && signsModel.state !== 'ready' && signsModel.state !== 'downloading') void downloadSignsModel()
  }
  // temele cu panouri jos au locuri fixe pentru forța g și OBD
  const deck = isDeckTheme(s.uiTheme) && !s.hudTextOnly

  const tiles: { key: string; icon: Icon; label: string; on: boolean; press: () => void }[] = [
    // acțiuni, nu comutatoare: mereu verzi
    ...(onSave ? [{ key: 'save', icon: 'bookmark' as Icon, label: tr('Salvează clipul'), on: true, press: onSave }] : []),
    ...(obd && onOpenObd ? [{ key: 'obdscreen', icon: 'stats-chart' as Icon, label: tr('Ecranul OBD'), on: true, press: onOpenObd }] : []),
    // i18n-ignore: nume de pictogramă
    { key: 'audio', icon: micOn ? 'mic' : 'mic-off', label: tr('Microfon'), on: micOn, press: onMic },
    {
      key: 'alerts',
      icon: s.alertsMuted ? 'notifications-off' : 'notifications',
      label: tr('Alerte'),
      on: !s.alertsMuted,
      press: () => set((x) => ({ ...x, alertsMuted: !x.alertsMuted })),
    },
    ...(SIGNS_SUPPORTED ? [{ key: 'signs', icon: 'eye-outline' as Icon, label: tr('Semne'), on: signsOn, press: toggleSigns }] : []),
    ...(obd
      ? [
          {
            key: 'obd',
            icon: 'hardware-chip-outline' as Icon,
            label: tr('Widgeturi OBD'),
            on: s.obd.showInHud,
            press: () => set((x) => ({ ...x, obd: { ...x.obd, showInHud: !x.obd.showInHud } })),
          },
        ]
      : []),
    ...(s.gopro.address
      ? [{ key: 'gopro', icon: 'camera-reverse-outline' as Icon, label: 'GoPro', on: s.gopro.enabled, press: () => set((x) => ({ ...x, gopro: { ...x.gopro, enabled: !x.gopro.enabled } })) }]
      : []),
    { key: 'speed', icon: 'speedometer-outline', label: tr('Viteza'), on: s.showSpeed, press: () => set((x) => ({ ...x, showSpeed: !x.showSpeed })) },
    { key: 'g', icon: 'pulse-outline', label: tr('Forța g'), on: s.showGForce, press: () => set((x) => ({ ...x, showGForce: !x.showGForce })) },
    { key: 'gps', icon: 'location-outline', label: tr('Coordonate'), on: s.showGps, press: () => set((x) => ({ ...x, showGps: !x.showGps })) },
    {
      key: 'compass',
      icon: 'compass-outline',
      label: tr('Busolă'),
      on: s.sensors.compass,
      press: () => set((x) => ({ ...x, sensors: { ...x.sensors, compass: !x.sensors.compass } })),
    },
    { key: 'zoom', icon: 'search-outline', label: tr('Butoane zoom'), on: s.zoomButtons, press: () => set((x) => ({ ...x, zoomButtons: !x.zoomButtons })) },
    { key: 'awake', icon: 'sunny-outline', label: tr('Ecran aprins'), on: s.keepScreenOn, press: () => set((x) => ({ ...x, keepScreenOn: !x.keepScreenOn })) },
  ]

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={[StyleSheet.absoluteFill, st.dim]} onPress={onClose} accessibilityLabel={tr('Închide')} />
      <View
        style={[
          st.panel,
          portrait
            ? { ...(tablet ? { width: 640, maxWidth: '100%', alignSelf: 'center' } : { left: 0, right: 0 }), bottom: 0, maxHeight: '70%', paddingBottom: insets.bottom + 12, borderTopLeftRadius: 16, borderTopRightRadius: 16 }
            : { top: 0, bottom: 0, right: 0, width: 380 * k, paddingRight: insets.right + 8, borderTopLeftRadius: 16, borderBottomLeftRadius: 16 },
        ]}
      >
        <View style={st.head}>
          <Text style={st.title}>{tr('Acces rapid')}</Text>
          <View style={{ flex: 1 }} />
          <Pressable hitSlop={12} onPress={onClose}>
            <Ionicons name="close" size={24} color={colors.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: 8 }}>
          {cameraOff && (
            <View style={{ marginBottom: 14 }}>
              <Chips label={tr('Pe ecran, cu camera oprită')} value={s.cameraOff.view} options={OFF_VIEWS.map((o) => ({ value: o.value, label: tr(o.label) }))} onChange={setOffView} />
              {s.cameraOff.view === 'obd' && !linked && <Text style={st.note}>{tr('Mașina nu e conectată prin OBD: până atunci se vede harta.')}</Text>}
            </View>
          )}
          {(onOpenOffroad || onMap) && (
            <View style={[st.links, { marginTop: 6, marginBottom: 6 }]}>
              {onOpenOffroad && <Link icon="compass-outline" label={tr('Mod Offroad')} onPress={onOpenOffroad} />}
              {onNav && <Link icon="navigate-outline" label={tr('Navigație')} onPress={onNav} />}
              {onWay && <Link icon="return-up-back" label={wayOn ? tr('Oprește drumul înapoi') : tr('Arată drumul înapoi')} onPress={onWay} />}
              {onMap && <Link icon="map-outline" label={tr('Harta 3D')} onPress={onMap} />}
            </View>
          )}
          <View style={st.grid}>
            {tiles.map((x) => (
              <Pressable key={x.key} onPress={x.press} style={({ pressed }) => [st.tile, tablet && { width: 80 * k, height: 70 * k }, x.on && st.tileOn, pressed && { opacity: 0.7 }]}>
                <Ionicons name={x.icon} size={22} color={x.on ? '#10140f' : colors.muted} />
                <Text style={[st.tileText, x.on && st.tileTextOn]} numberOfLines={2}>
                  {x.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <Chips
            label={tr('HUD')}
            value={s.hudPreset}
            options={[
              { value: 'drive' as const, label: 'Drive' },
              { value: 'telemetry' as const, label: 'Telemetry' },
              ...(s.hudPreset === 'custom' ? [{ value: 'custom' as const, label: 'Custom' }] : []),
            ]}
            onChange={(p) => applyHudPreset(p)}
          />
          <Chips
            label={tr('Temă')}
            value={s.uiTheme}
            options={UI_THEMES}
            onChange={(uiTheme) => set((x) => ({ ...x, uiTheme }))}
          />
          {deck && (
            <Chips
              label={tr('Banda de sus')}
              value={s.topBar}
              options={TOP_BAR_OPTIONS.map((o) => ({ value: o.value, label: tr(o.label) }))}
              onChange={(topBar) => set((x) => ({ ...x, topBar }))}
            />
          )}
          {deck && obd && (
            <Chips
              label={tr('Zona de jos cu OBD conectat')}
              value={s.obd.deck}
              options={DECK_OBD_OPTIONS.map((o) => ({ value: o.value, label: tr(o.label) }))}
              onChange={(v) => set((x) => ({ ...x, obd: { ...x.obd, deck: v } }))}
            />
          )}
          <Chips
            label={tr('Afișaj HUD')}
            value={s.hudTextOnly ? 'text' : 'normal'}
            options={[
              { value: 'normal' as const, label: tr('Normal') },
              { value: 'text' as const, label: tr('Doar text') },
            ]}
            onChange={(v) => set((x) => ({ ...x, hudTextOnly: v === 'text' }))}
          />
          <Chips
            label={tr('Orientare')}
            value={s.orientation}
            options={[
              { value: 'auto' as const, label: tr('Automat') },
              { value: 'landscape' as const, label: tr('Landscape') },
              { value: 'portrait' as const, label: tr('Portret') },
            ]}
            onChange={(orientation) => set((x) => ({ ...x, orientation }))}
          />
          {!deck && obd && s.obd.showInHud && (
            <Chips
              label={tr('Widgeturi OBD')}
              value={s.obd.widgetPos ?? 'top'}
              options={[
                { value: 'top' as const, label: tr('Sus, sub stare') },
                { value: 'left' as const, label: tr('Coloană stânga') },
                { value: 'right' as const, label: tr('Coloană dreapta') },
              ]}
              onChange={(widgetPos) => set((x) => ({ ...x, obd: { ...x.obd, widgetPos } }))}
            />
          )}

          <View style={st.links}>
            {onOpenDashboard && <Link icon="speedometer-outline" label={tr('Panou de bord')} onPress={onOpenDashboard} />}
            <Link icon="menu" label={tr('Toate setările')} onPress={onOpenMenu} />
          </View>
        </ScrollView>
      </View>
    </View>
  )
}

function Chips<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={st.chipsBlock}>
      <Text style={st.chipsLabel}>{label}</Text>
      <View style={st.chips}>
        {options.map((o) => (
          <Pressable key={o.value} onPress={() => onChange(o.value)} style={[st.chip, o.value === value && st.chipOn]}>
            <Text style={[st.chipText, o.value === value && st.chipTextOn]}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

function Link({ icon, label, onPress }: { icon: Icon; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.link, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={18} color={colors.text} />
      <Text style={st.linkText}>{label}</Text>
      <View style={{ flex: 1 }} />
      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
    </Pressable>
  )
}

const st = StyleSheet.create({
  dim: { backgroundColor: 'rgba(0,0,0,0.35)' },
  panel: { position: 'absolute', backgroundColor: colors.bg, paddingHorizontal: 14, paddingTop: 10 },
  head: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  tile: { width: 80, height: 70, borderRadius: 12, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 4 },
  tileOn: { backgroundColor: colors.green },
  tileText: { color: colors.muted, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  tileTextOn: { color: '#10140f' },
  chipsBlock: { marginTop: 14 },
  chipsLabel: { color: colors.muted, fontSize: 12, fontWeight: '700', marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: colors.chip },
  chipOn: { backgroundColor: colors.text },
  chipText: { color: colors.text, fontSize: 13 },
  chipTextOn: { color: colors.header, fontWeight: '700' },
  note: { color: colors.muted, fontSize: 12, marginTop: 6 },
  links: { marginTop: 16, backgroundColor: colors.card, borderRadius: 10, overflow: 'hidden' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  linkText: { color: colors.text, fontSize: 15, fontWeight: '600' },
})
