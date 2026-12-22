import { Ionicons as Icons } from '@expo/vector-icons'
import { type ComponentProps, createContext, useContext } from 'react'
import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextProps, type TextInputProps, type TextStyle } from 'react-native'
import { useScreenLayout } from '../hooks/useScreenLayout'

/**
 * Text, câmp și pictogramă care cresc pe tabletă. Pe telefon sunt exact cele din React Native.
 * Se folosesc în ecranele cu conținut (Clipuri, Condus, OBD, Setări); HUD-ul camerei are scara lui.
 */
function scaled(style: TextProps['style'], k: number, nested: boolean): TextProps['style'] {
  if (k === 1) return style
  const s: TextStyle = StyleSheet.flatten(style) ?? {}
  // text în text, fără fontSize propriu: mărimea se moștenește de la părinte, deja mărită
  const size = s.fontSize ?? (nested ? null : DEFAULT_SIZE)
  return [s, size != null && { fontSize: size * k }, s.lineHeight != null && { lineHeight: s.lineHeight * k }]
}

/** mărimea unui Text fără fontSize în React Native */
const DEFAULT_SIZE = 14
const InText = createContext(false)

export function Text({ style, ...p }: TextProps) {
  const { k } = useScreenLayout()
  const nested = useContext(InText)
  if (k === 1) return <RNText {...p} style={style} />
  return (
    <InText.Provider value>
      <RNText {...p} style={scaled(style, k, nested)} />
    </InText.Provider>
  )
}

export function TextInput({ style, ...p }: TextInputProps) {
  const { k } = useScreenLayout()
  return <RNTextInput {...p} style={scaled(style, k, false)} />
}

export function Ionicons({ size = 12, ...p }: ComponentProps<typeof Icons>) {
  const { k } = useScreenLayout()
  return <Icons {...p} size={size * k} />
}
