/**
 * Linkul public Live, prin tunelul SSH gratuit (serveo întâi, vezi LiveTunnel.PROVIDERS). Fără
 * importuri native, ca să poată fi testat cu Node (tools/live-page/check_public_links.mts).
 */
export type PublicLink = { kind: 'serveo' | 'tunnel'; url: string }

/** null = tunelul e oprit din Setări; url null = pornit, dar nu e sus acum */
export type TunnelState = { url: string | null; error: string | null } | null

export const buildLinks = (t: TunnelState): PublicLink[] => (t?.url ? [{ kind: /serveo/i.test(t.url) ? 'serveo' : 'tunnel', url: t.url }] : [])

/** cât așteptăm tunelul înainte să spunem pe Telegram de ce nu merge */
export const WAIT_TUNNEL_MS = 60_000

/** pleacă un mesaj nou pe Telegram? `sent` = linkurile din ultimul mesaj */
export const shouldSend = (links: PublicLink[], sent: string[]): boolean => links.some((l) => !sent.includes(l.url))
