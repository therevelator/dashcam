import { Ionicons } from '@expo/vector-icons'
import { type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t as tr } from '../../i18n'
import { colors } from '../ui'

/** Foaia de jos a ecranului Offroad. Nu e Modal, ca să se rotească odată cu ecranul. */
export function Sheet({ title, onClose, portrait, bottom, children }: { title: string; onClose: () => void; portrait: boolean; bottom: number; children: ReactNode }) {
  return (
    <View style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', alignItems: 'center' }]}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)' }]} onPress={onClose} accessibilityLabel={tr('Închide')} />
      <View style={[st.sheet, { maxHeight: portrait ? '75%' : '92%', paddingBottom: bottom + 12 }]}>
        <View style={st.sheetHead}>
          <Text style={st.title}>{title}</Text>
          <View style={{ flex: 1 }} />
          <Pressable hitSlop={14} onPress={onClose}>
            <Ionicons name="close" size={26} color={colors.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ gap: 8 }}>{children}</ScrollView>
      </View>
    </View>
  )
}

const st = StyleSheet.create({
  title: { color: colors.text, fontSize: 19, fontWeight: '700' },
  sheet: { width: '100%', maxWidth: 620, backgroundColor: colors.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
})
