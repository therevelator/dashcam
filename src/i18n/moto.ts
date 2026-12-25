/**
 * Textele din IronGate Moto sunt cele din IronGate Drive, cu numele aplicației și „motocicletă” în loc
 * de „mașină”. În română amândouă sunt feminine, deci acordurile rămân bune.
 */
const RO: Record<string, string> = {
  mașina: 'motocicleta',
  mașină: 'motocicletă',
  mașinii: 'motocicletei',
  mașini: 'motociclete',
  mașinile: 'motocicletele',
  mașinilor: 'motocicletelor',
}
const EN: Record<string, string> = { car: 'bike', cars: 'bikes' }

/** aici e vorba de mașinile celorlalți, sau de ce se află doar într-o mașină */
const OTHERS = /altor mașini|mașina din față|imaginii \(drum, mașini\)|hotspotul mașinii|încărcător USB de mașină/

const cased = (from: string, to: string) => (from[0] === from[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to)

/** `ro` = cheia (textul românesc din cod), `text` = textul în limba aleasă, cu {parametrii} necompletați */
export function motoText(ro: string, text: string): string {
  const named = text.replaceAll('IronGate Drive', 'IronGate Moto')
  if (OTHERS.test(ro)) return named
  // \b nu cunoaște literele românești; {car} e un parametru, nu un cuvânt
  return named.replace(/(?<![\p{L}{])\p{L}+(?!\p{L}|\})/gu, (w) => {
    const to = RO[w.toLowerCase()] ?? (text === ro ? undefined : EN[w.toLowerCase()])
    return to ? cased(w, to) : w
  })
}
