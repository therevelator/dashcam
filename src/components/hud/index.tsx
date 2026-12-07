import { ClusterHud } from './Cluster'
import { GlassHud } from './Glass'
import { HudTheme } from './Hud'
import type { HudProps } from './types'

export type UiTheme = 'glass' | 'cluster' | 'hud'
export type { HudProps } from './types'

export const UI_THEMES: { value: UiTheme; label: string }[] = [
  { value: 'glass', label: 'Glass' },
  { value: 'cluster', label: 'Cluster' },
  { value: 'hud', label: 'HUD' },
]

export function HudLayer({ theme, ...p }: HudProps & { theme: UiTheme }) {
  if (theme === 'cluster') return <ClusterHud {...p} />
  if (theme === 'hud') return <HudTheme {...p} />
  return <GlassHud {...p} />
}
