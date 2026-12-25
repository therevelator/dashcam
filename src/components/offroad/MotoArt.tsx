import { memo } from 'react'
import { Circle, G, Path, Rect } from 'react-native-svg'

/**
 * Motocicleta din inclinometru (IronGate Moto), în aceleași coordonate ca mașina din Inclinometer.tsx:
 * roțile stau pe y=114, iar gradienții rearBody / sideBody / glass vin de acolo.
 */
export const MotoRear = memo(function MotoRear() {
  return (
    <G>
      {/* parbrizul și ghidonul, cu protecții și oglinzi */}
      <Path d="M89,46L92,24Q100,19 108,24L111,46Z" fill="url(#glass)" stroke="#3a4048" strokeWidth={1.2} />
      <Path d="M66,47Q82,43 100,46Q118,43 134,47" stroke="#1c1f24" strokeWidth={4} strokeLinecap="round" fill="none" />
      <Path d="M61,42H69V54H61ZM131,42H139V54H131Z" fill="#2a2e34" stroke="#4a5059" strokeWidth={0.8} />
      <Path d="M77,45L70,33M123,45L130,33" stroke="#1c1f24" strokeWidth={2.4} strokeLinecap="round" />
      <Path d="M58,26H73Q75,26 74,29L72,35H61L57,29Q56,26 58,26ZM142,26H127Q125,26 126,29L128,35H139L143,29Q144,26 142,26Z" fill="#6d747e" stroke="#3a4048" strokeWidth={1} />
      {/* rezervorul și șaua */}
      <Path d="M82,58Q84,46 100,46T118,58L115,66H85Z" fill="url(#rearBody)" stroke="#6d747e" strokeWidth={1} />
      <Path d="M86,60H114Q118,60 117,65L115,71H85L83,65Q82,60 86,60Z" fill="#17191d" />
      {/* roata din spate */}
      <Rect x={91} y={76} width={18} height={39} rx={7} fill="#0c0d10" stroke="#3c4149" strokeWidth={1} />
      <Path d={[90, 95, 100, 105, 110].map((y) => `M93.5,${y}h5M101.5,${y}h5`).join('')} stroke="#3c4149" strokeWidth={1.8} />
      {/* brațul, toba */}
      <Path d="M86,72V98M114,72V98" stroke="#2a2e34" strokeWidth={4} strokeLinecap="round" />
      <Rect x={117} y={84} width={9} height={16} rx={4} fill="#a7aeb8" stroke="#4a5059" strokeWidth={0.8} />
      <Circle cx={121.5} cy={95} r={2.6} fill="#17191d" />
      {/* coada, stopul, semnalizările, numărul */}
      <Path d="M85,68H115L111,80H89Z" fill="url(#rearBody)" stroke="#6d747e" strokeWidth={1} />
      <Rect x={92} y={70} width={16} height={5} rx={2} fill="#ff4438" />
      <Path d="M85,73H76M115,73H124" stroke="#1c1f24" strokeWidth={2} />
      <Rect x={70} y={70} width={7} height={5.5} rx={2} fill="#ffb13d" />
      <Rect x={123} y={70} width={7} height={5.5} rx={2} fill="#ffb13d" />
      <Rect x={92} y={79} width={16} height={9} rx={1.2} fill="#e8ebef" />
    </G>
  )
})

const Spoked = ({ x }: { x: number }) => (
  <G>
    <Circle cx={x} cy={95} r={20} fill="none" stroke="#0c0d10" strokeWidth={6} />
    <Circle cx={x} cy={95} r={22.6} fill="none" stroke="#3c4149" strokeWidth={1.6} strokeDasharray="3 2.4" />
    <Circle cx={x} cy={95} r={16.5} fill="none" stroke="#a7aeb8" strokeWidth={1.8} />
    <Path
      d={Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6)
        .map((a) => `M${x},95L${(x + 16 * Math.sin(a)).toFixed(1)},${(95 - 16 * Math.cos(a)).toFixed(1)}`)
        .join('')}
      stroke="#8b929c"
      strokeWidth={0.8}
    />
    <Circle cx={x} cy={95} r={4} fill="#24282e" stroke="#8b929c" strokeWidth={1} />
  </G>
)

/** din lateral, cu roata din față spre dreapta */
export const MotoSide = memo(function MotoSide() {
  return (
    <G>
      <Spoked x={56} />
      <Spoked x={144} />
      {/* brațul, furca, amortizorul */}
      <Path d="M56,95L92,86" stroke="#4a5059" strokeWidth={5} strokeLinecap="round" />
      <Path d="M144,95L126,46" stroke="#a7aeb8" strokeWidth={4.6} strokeLinecap="round" />
      <Path d="M137,76L126,46" stroke="#4a5059" strokeWidth={6.4} strokeLinecap="round" />
      {/* cadrul și motorul */}
      <Path d="M122,54L112,92H86L78,62" stroke="#24282e" strokeWidth={4.4} fill="none" strokeLinejoin="round" />
      <Path d="M88,66H114L112,92Q111,95 107,95H90Q86,95 86,91Z" fill="#2a2e34" stroke="#4a5059" strokeWidth={1} />
      <Path d="M91,71H110M91,75.5H110M91,80H109" stroke="#6d747e" strokeWidth={1.4} />
      <Circle cx={99} cy={88} r={5.5} fill="#8b929c" stroke="#3a4048" strokeWidth={1} />
      {/* evacuarea */}
      <Path d="M108,78Q118,92 104,97H82L70,86" stroke="#a7aeb8" strokeWidth={2.8} fill="none" />
      <Path d="M74,90L48,73" stroke="#6d747e" strokeWidth={7} strokeLinecap="round" />
      {/* șaua, coada, stopul */}
      <Path d="M44,58L52,54Q66,59 88,56L92,63L70,69L46,63Z" fill="#17191d" />
      <Path d="M36,56L52,54L64,66L46,63Z" fill="url(#sideBody)" stroke="#6d747e" strokeWidth={1} />
      <Rect x={33} y={55} width={5} height={5} rx={1.4} fill="#ff4438" />
      {/* rezervorul și carena, cu ciocul de enduro */}
      <Path d="M86,57Q90,43 106,44L122,46L128,56L114,70L92,66Z" fill="url(#sideBody)" stroke="#6d747e" strokeWidth={1} />
      <Path d="M122,47L136,51L160,62L134,62L122,60Z" fill="url(#sideBody)" stroke="#6d747e" strokeWidth={1} />
      <Path d="M124,46L117,27Q124,26 129,33L136,50Z" fill="url(#glass)" stroke="#3a4048" strokeWidth={1} />
      <Path d="M134,51.500L143,55L138,58L133,57Z" fill="#ffe27a" />
      {/* ghidonul și protecția de mână */}
      <Path d="M124,46L117,38L108,37" stroke="#1c1f24" strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M112,34H121V42H112Z" fill="#2a2e34" stroke="#4a5059" strokeWidth={0.8} />
    </G>
  )
})
