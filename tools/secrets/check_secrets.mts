// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică mutarea secretelor din settings.json în stocarea securizată.
// node --experimental-strip-types tools/secrets/check_secrets.mts
import { createVault, hasSecrets } from '../../src/lib/secrets.ts'

let bad = 0
const check = (ok: boolean, what: string) => {
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'RĂU', what)
}
const fakeStore = (data = {}) => {
  const m = new Map(Object.entries(data))
  const st = {
    m,
    fail: false,
    get: (k) => m.get(k) ?? null,
    set: (k, v) => (st.fail ? false : (m.set(k, v), true)),
    remove: (k) => (st.fail ? false : (m.delete(k), true)),
  }
  return st
}
const old = () => ({
  volume: 3,
  telegram: { token: 'TG', chatId: '42' },
  drive: { refreshToken: 'RT', clientSecret: 'CS', account: 'a@b' },
  live: { key: 'LK', port: 8080, sentUrl: 'https://x/?k=LK' },
})
const SECRETS = ['TG', 'RT', 'CS', 'LK']
const leaks = (o) => SECRETS.filter((x) => JSON.stringify(o).includes(`"${x}"`) || JSON.stringify(o).includes(`k=${x}`))

{
  const st = fakeStore()
  const v = createVault(st)
  const mem = v.load(old())
  check(JSON.stringify(mem) === JSON.stringify(old()), 'migrare: în memorie nu se schimbă nimic')
  const disk = v.strip(old())
  check(leaks(disk).length === 0 && !hasSecrets(disk), 'migrare: niciun secret pe disc')
  check(disk.telegram.chatId === '42' && disk.live.port === 8080 && disk.volume === 3, 'migrare: restul setărilor rămân')
  const again = createVault(st).load(disk)
  check(JSON.stringify(again) === JSON.stringify(old()), 'repornire: secretele revin din stocare')
}
{
  const st = fakeStore({ telegram_bot_token: 'TG' })
  const s = old()
  s.telegram.token = ''
  check(createVault(st).load(s).telegram.token === 'TG', 'tokenul Telegram mutat deja de versiunea anterioară se păstrează')
}
{
  const st = fakeStore()
  st.fail = true
  const v = createVault(st)
  const disk = v.strip(v.load(old()))
  check(disk.drive.refreshToken === 'RT' && disk.telegram.token === 'TG', 'stocare indisponibilă: secretele rămân în fișier')
  st.fail = false
  const v2 = createVault(st)
  v2.load(disk)
  check(leaks(v2.strip(disk)).length === 0, 'la pornirea următoare se mută')
}
{
  const st = fakeStore()
  const v = createVault(st)
  const s = v.load(old())
  const out = v.save({ ...s, drive: { ...s.drive, refreshToken: '' } })
  check(!st.m.has('drive_refresh_token') && out.drive.refreshToken === '', 'deconectare: tokenul Google se șterge din stocare')
  const out2 = v.save({ ...s, telegram: { ...s.telegram, token: 'TG2' } })
  check(st.m.get('telegram_bot_token') === 'TG2' && out2.telegram.token === '', 'token schimbat: ajunge doar în stocare')
  st.fail = true
  const out3 = v.save({ ...s, telegram: { ...s.telegram, token: 'TG3' } })
  check(out3.telegram.token === 'TG3', 'schimbare cu stocarea picată: valoarea nouă rămâne în fișier')
  st.fail = false
  check(createVault(st).load(out3).telegram.token === 'TG3', 'și câștigă față de cea veche la repornire')
}
{
  const st = fakeStore({ telegram_bot_token: 'VECHI', live_key: 'VECHI' })
  const v = createVault(st)
  v.clear()
  check(st.m.size === 0, 'instalare nouă: valorile vechi din Keychain se șterg')
  check(v.load({ telegram: { token: '' } }).telegram.token === '', 'instalare nouă: pornește fără token')
}
{
  const st = fakeStore({ cloudflare_api_token: 'CF', live_relay_secret: 'RS', live_key: 'LK' })
  createVault(st).load({ live: { key: '' } })
  check(!st.m.has('cloudflare_api_token') && !st.m.has('live_relay_secret') && st.m.get('live_key') === 'LK', 'Cloudflare scos: tokenul și secretul vechi se șterg, cheia Live rămâne')
}
console.log(bad ? `${bad} verificări au picat` : 'toate au trecut')
process.exit(bad ? 1 : 0)
