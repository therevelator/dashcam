/**
 * Linkurile publice Live: cu Cloudflare configurat se dau amândouă (relay-ul, link fix, și tunelul
 * SSH), altfel doar tunelul (serveo întâi). Fără importuri native, ca să poată fi testat cu Node
 * (tools/live-page/check_public_links.mts).
 */
export type PublicLink = { kind: 'cloudflare' | 'serveo' | 'tunnel'; url: string }

export interface LinkSources {
  /** null = Cloudflare nu e configurat; url null = configurat, dar nu răspunde acum */
  relay: { url: string | null; error: string | null } | null
  /** null = tunelul e oprit din Setări */
  tunnel: { url: string | null; error: string | null } | null
}

export function buildLinks(s: LinkSources): PublicLink[] {
  const out: PublicLink[] = []
  if (s.relay?.url) out.push({ kind: 'cloudflare', url: s.relay.url })
  if (s.tunnel?.url) out.push({ kind: /serveo/i.test(s.tunnel.url) ? 'serveo' : 'tunnel', url: s.tunnel.url })
  return out
}

/** toate linkurile cerute sunt sus */
export const allUp = (s: LinkSources): boolean => (!s.relay || !!s.relay.url) && (!s.tunnel || !!s.tunnel.url)

/** cât așteptăm să se ridice și al doilea link înainte să trimitem ce avem */
export const WAIT_ALL_MS = 60_000
/** cu linkul fix deja trimis, un tunel cu altă adresă se anunță cel mult atât de des */
export const TUNNEL_NEWS_MS = 30 * 60_000

/** pleacă un mesaj nou pe Telegram? `sent` = linkurile din ultimul mesaj */
export function shouldSend(o: { links: PublicLink[]; sent: string[]; allUp: boolean; waitedMs: number; sinceSentMs: number }): boolean {
  const fresh = o.links.filter((l) => !o.sent.includes(l.url))
  if (!fresh.length) return false
  if (!o.allUp && o.waitedMs < WAIT_ALL_MS) return false
  const fixedSent = o.links.some((l) => l.kind === 'cloudflare' && o.sent.includes(l.url))
  if (fixedSent && o.sinceSentMs < TUNNEL_NEWS_MS) return false
  return true
}
