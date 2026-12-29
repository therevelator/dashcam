/** De ce s-a închis aplicația în timp ce filma. Fără React Native: rulează și în Node (tools/storage). */

export type ExitCause = 'reboot' | 'memory' | 'crash' | 'killed' | 'user' | 'permission' | 'update' | 'unknown'

/** cum le scrie DebugNative.exitReasons: „2026-12-28 14:03:22 LOW_MEMORY status=0 …”; restul vin ca „reason N” */
const CAUSES: [RegExp, ExitCause][] = [
  [/^LOW_MEMORY\b/, 'memory'],
  [/^(CRASH|CRASH_NATIVE|ANR|reason 7)\b/, 'crash'],
  // închisă din recente sau cu Oprire forțată; 11 = profilul de utilizator oprit
  [/^(USER_REQUESTED|reason 11)\b/, 'user'],
  [/^(SIGNALED|EXCESSIVE_RESOURCE_USAGE|reason 1[234])\b/, 'killed'],
  [/^reason 8\b/, 'permission'],
  [/^reason 1[56]\b/, 'update'],
]

/**
 * `at` = ultimul semn de viață (scris la 30 s), `bootAt` = când a pornit telefonul (null = nu se știe).
 * Prima închidere de după `at` e cea care ne interesează. Fără niciuna, dar cu telefonul repornit între timp,
 * a picat telefonul cu totul. Altfel nu ghicim.
 */
export function exitCause(reasons: readonly string[], at: number, bootAt: number | null): ExitCause {
  let first: { t: number; why: string } | null = null
  for (const r of reasons) {
    const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d) (.*)$/.exec(r)
    if (!m) continue
    const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime()
    if (t >= at - 5_000 && (!first || t < first.t)) first = { t, why: m[7] }
  }
  // ora de pornire e calculată din două ceasuri: o lăsăm să greșească puțin
  if (bootAt != null && bootAt > at + 5_000 && (!first || first.t > bootAt)) return 'reboot'
  return (first && CAUSES.find(([re]) => re.test(first.why))?.[1]) || 'unknown'
}
