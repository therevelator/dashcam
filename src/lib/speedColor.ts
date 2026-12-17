/**
 * Culoarea vitezei afișate față de limita drumului: albă până la limită, apoi galben → portocaliu →
 * roșu, progresiv, roșu plin la +50 km/h peste limită. Pur, fără React (testabil în Node).
 */
const WHITE = '#ffffff'
// galben (chiar peste limită) -> portocaliu (+25) -> roșu (+50)
const STOPS: [number, [number, number, number]][] = [
  [0, [255, 214, 10]],
  [25, [255, 149, 0]],
  [50, [255, 59, 48]],
]
/** km/h peste limită la care culoarea e roșu plin */
export const RED_AT_KMH = 50

const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0')

export function speedColor(kmh: number | null, limitKmh: number): string {
  if (kmh == null || !(limitKmh > 0) || kmh <= limitKmh) return WHITE
  const over = Math.min(kmh - limitKmh, RED_AT_KMH)
  for (let i = 1; i < STOPS.length; i++) {
    const [b, cb] = STOPS[i]
    if (over <= b) {
      const [a, ca] = STOPS[i - 1]
      const t = (over - a) / (b - a)
      return '#' + [0, 1, 2].map((k) => hex(ca[k] + (cb[k] - ca[k]) * t)).join('')
    }
  }
  const [, last] = STOPS[STOPS.length - 1]
  return '#' + last.map(hex).join('')
}
