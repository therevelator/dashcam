/**
 * Coordonate MGRS (rețeaua militară), cu precizie de 1 m: „35T LL 45648 86712”. WGS84, seriile lui Krüger.
 * null la poli (peste 84° N, sub 80° S), unde rețeaua e alta. Trunchiat, nu rotunjit, ca în standard.
 */
export function mgrs(lat: number, lon: number): string | null {
  if (!(lat >= -80 && lat <= 84) || !Number.isFinite(lon)) return null
  const L = ((((lon + 180) % 360) + 360) % 360) - 180
  let zone = Math.floor((L + 180) / 6) + 1
  // excepțiile din Norvegia și Svalbard
  if (lat >= 56 && lat < 64 && L >= 3 && L < 12) zone = 32
  if (lat >= 72 && L >= 0 && L < 42) zone = L < 9 ? 31 : L < 21 ? 33 : L < 33 ? 35 : 37
  const rad = Math.PI / 180
  const f = 1 / 298.257223563
  const m = f / (2 - f)
  const A = (6378137 / (1 + m)) * (1 + m ** 2 / 4 + m ** 4 / 64)
  const alpha = [m / 2 - (2 * m ** 2) / 3 + (5 * m ** 3) / 16, (13 * m ** 2) / 48 - (3 * m ** 3) / 5, (61 * m ** 3) / 240]
  const e = (2 * Math.sqrt(m)) / (1 + m)
  const s = Math.sin(lat * rad)
  const dl = (L - (zone * 6 - 183)) * rad
  const tau = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s))
  const xi = Math.atan2(tau, Math.cos(dl))
  const eta = Math.atanh(Math.sin(dl) / Math.sqrt(1 + tau * tau))
  let x = eta
  let y = xi
  alpha.forEach((a, k) => {
    const j = 2 * (k + 1)
    x += a * Math.cos(j * xi) * Math.sinh(j * eta)
    y += a * Math.sin(j * xi) * Math.cosh(j * eta)
  })
  const east = 500000 + 0.9996 * A * x
  const north = 0.9996 * A * y + (lat < 0 ? 10_000_000 : 0)
  const band = 'CDEFGHJKLMNPQRSTUVWXX'[Math.floor((lat + 80) / 8)]
  const col = ['STUVWXYZ', 'ABCDEFGH', 'JKLMNPQR'][zone % 3][Math.floor(east / 100000) - 1]
  const row = 'ABCDEFGHJKLMNPQRSTUV'[(Math.floor(north / 100000) + (zone % 2 ? 0 : 5)) % 20]
  const five = (v: number) => String(Math.floor(v % 100000)).padStart(5, '0')
  return `${zone}${band} ${col}${row} ${five(east)} ${five(north)}`
}
