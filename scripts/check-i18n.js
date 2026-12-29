#!/usr/bin/env node
// Caută texte românești rămase netraduse.
//  1) literali / JSX / template-uri cu aer românesc în afara t()/tr()/tIn()/N_()
//  2) chei t('...') care lipsesc din src/i18n/en.ts
//  3) texte românești în codul nativ (Kotlin/Swift/XML) în afara resurselor values-ro / locales/ro.json
// Rulare: node scripts/check-i18n.js   (iese cu 1 dacă găsește ceva)
// Un literal care e intenționat românesc (protocol, date salvate) se marchează cu comentariul `i18n-ignore` pe aceeași linie.
const fs = require('fs')
const path = require('path')
const ts = require('typescript')

const ROOT = path.resolve(__dirname, '..')
const RO_CHARS = /[ăâîșțĂÂÎȘȚşţŞŢ]/
// cuvinte românești frecvente scrise fără diacritice (nu există în engleză)
const RO_WORDS = /\b(si|sau|nu|este|sunt|pentru|cu|pe|din|la|de|un|una|niste|mai|deja|acum|aici|daca|cand|unde|fara|doar|inca|apasa|alege|porneste|opreste|salveaza|sterge|trimite|clipuri|setari|eroare|viteza|parcare|spate|fata|inregistrare|traseu|zi|noapte|ore|secunde|minute|azi|ieri)\b/i
const T_CALLS = /^(t|tr|tIn|N_|lang|locale)$/
// unelte de dezvoltator (doar în APK-ul de test) rămân în română
const SKIP_FILE = /src\/i18n\/|\/node_modules\/|devMetrics\.ts$|useDevProbes\.ts$|DevPanel\.tsx$/
const IGNORE_CALLEE = /^(require|import|console\.\w+|debugLog|StyleSheet\.create|.*\.(startsWith|endsWith|includes|indexOf|split|replace|replaceAll|match|test|lastIndexOf|getItem|setItem))$/
const NOT_TEXT_ATTRS = new Set(['style', 'key', 'testID', 'source', 'name', 'icon', 'color', 'mode', 'kind', 'tone', 'type', 'id', 'uri', 'variant', 'size', 'pointerEvents', 'unit', 'resizeMode', 'keyboardType', 'autoCapitalize'])

function walk(dir, exts, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'build') continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, exts, out)
    else if (exts.some((x) => p.endsWith(x))) out.push(p)
  }
  return out
}

const enSrc = fs.readFileSync(path.join(ROOT, 'src/i18n/en.ts'), 'utf8')
const enSf = ts.createSourceFile('en.ts', enSrc, ts.ScriptTarget.Latest, true)
const EN = new Map()
;(function v(n) {
  // doar obiectul `en`, singurul citit de t(): intrările din alt obiect din fișier nu ajung pe ecran
  if (n.parent === enSf && !(ts.isVariableStatement(n) && n.declarationList.declarations[0].name.getText(enSf) === 'en')) return
  if (ts.isPropertyAssignment(n) && (ts.isStringLiteral(n.name) || ts.isNoSubstitutionTemplateLiteral(n.name) || ts.isIdentifier(n.name))) {
    const k = n.name.text
    const val = ts.isStringLiteral(n.initializer) || ts.isNoSubstitutionTemplateLiteral(n.initializer) ? n.initializer.text : null
    EN.set(k, val)
  }
  ts.forEachChild(n, v)
})(enSf)

// vocabularul românesc = cuvintele din cheile en.ts care nu apar și în traducerile englezești
const words = (s) => (s.toLowerCase().match(/[a-zăâîșțş]{2,}/g) || [])
const EN_WORDS = new Set([...EN.values()].flatMap((v) => (v ? words(v) : [])))
// „case” din stilul hărții e cuvânt de cod, nu casele din „numere de case”
EN_WORDS.add('case')
const RO_VOCAB = new Set([...EN.keys()].flatMap(words).filter((w) => w.length >= 3 && !EN_WORDS.has(w)))
const looksRo = (s) => {
  if (RO_CHARS.test(s)) return true
  const ws = words(s.replace(/\$\{[^}]*\}|\{\w+\}/g, ' '))
  if (!ws.length) return false
  const ro = ws.filter((w) => RO_VOCAB.has(w)).length
  if (/\s/.test(s.trim()) && RO_WORDS.test(s) && /[a-z]{2,}/.test(s)) return true
  return ro > 0 && ro * 2 >= ws.length
}
const looksCode = (s) =>
  /^(@|https?:|file:|data:|content:|\/|\.\/|<\?xml)/.test(s) ||
  (!/\s/.test(s) && /[\/_.:#=<>{}-]/.test(s) && !RO_CHARS.test(s)) ||
  // nume de fișiere / tag-uri cu golurile lăsate de ${}: „clipuri/ ”, „Ziua_ .zip”, „<ele> </ele>”
  (/[\/_]|\.\w{2,4}\s*$|<\/?\w+>/.test(s) && !/[a-zăâîșț]{3,} [a-zăâîșț]{3,}/i.test(s.replace(/<[^>]*>/g, ' ')))

const issues = { untranslated: [], missingEn: [], native: [], upperCase: [] }
// `i18n-ignore: tradus la afișare` = literal românesc păstrat în date, tradus cu t() când se afișează: trebuie să fie în en.ts
const rel = (f) => path.relative(ROOT, f)

for (const f of [...walk(path.join(ROOT, 'src'), ['.ts', '.tsx']), path.join(ROOT, 'App.tsx'), ...walk(path.join(ROOT, 'modules'), ['.ts', '.tsx'])]) {
  if (SKIP_FILE.test(f)) continue
  const src = fs.readFileSync(f, 'utf8')
  const lines = src.split('\n')
  const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const lineOf = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line
  const ignored = (n) => /i18n-ignore/.test(lines[lineOf(n)] || '') || /i18n-ignore/.test(lines[lineOf(n) - 1] || '')
  const inTCall = (n) => {
    for (let p = n.parent; p; p = p.parent) {
      if (ts.isCallExpression(p)) {
        const c = p.expression.getText(sf)
        if (T_CALLS.test(c)) return true
        if (IGNORE_CALLEE.test(c)) return true
      }
      if (ts.isImportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isCaseClause(p)) return true
      if (ts.isBlock(p) || ts.isSourceFile(p)) return false
    }
    return false
  }
  ;(function v(n) {
    // chei lipsă din en.ts
    if (ts.isCallExpression(n) && /^(t|tr|tIn|N_)$/.test(n.expression.getText(sf))) {
      const a = n.expression.getText(sf) === 'tIn' ? n.arguments[1] : n.arguments[0]
      const isN = n.expression.getText(sf) === 'N_'
      if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) && (looksRo(a.text) || (isN && /[a-zăâîșț]{2}/.test(a.text))) && EN.get(a.text) == null && !ignored(n))
        issues.missingEn.push(`${rel(f)}:${lineOf(n) + 1}: ${JSON.stringify(a.text.slice(0, 100))}`)
    }
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && /i18n-ignore: tradus la afișare/.test(lines[lineOf(n)] || '') && ts.isPropertyAssignment(n.parent) && n.parent.initializer === n && /^(name|label)$/.test(n.parent.name.getText(sf)) && EN.get(n.text) == null)
      issues.missingEn.push(`${rel(f)}:${lineOf(n) + 1}: ${JSON.stringify(n.text)}`)
    // text JSX amestecat cu valori: <Text>SALVEZ {n}s</Text> (bucățile luate separat erau prea scurte)
    if (ts.isJsxElement(n) && n.children.some((c) => ts.isJsxExpression(c)) && n.children.some((c) => ts.isJsxText(c) && c.text.trim())) {
      const joined = n.children.map((c) => (ts.isJsxText(c) ? c.text : ts.isJsxExpression(c) ? ' {x} ' : ' ')).join('').replace(/\s+/g, ' ').trim()
      const words = joined.replace(/\{x\}/g, ' ').trim()
      if (/[A-Za-zăâîșțĂÂÎȘȚ]{3,}/.test(words) && (looksRo(words) || /^[A-ZĂÂÎȘȚ ]{4,}$/.test(words.replace(/[^A-Za-zĂÂÎȘȚăâîșț ]/g, '').trim())) && !ignored(n))
        issues.untranslated.push(`${rel(f)}:${lineOf(n) + 1}: ${JSON.stringify(joined.slice(0, 100))}`)
    }
    // .toUpperCase() pe text tradus: traducerea trebuie să rămână o cheie; se folosește textTransform
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^to(Locale)?UpperCase$/.test(n.expression.name.text)) {
      const o = n.expression.expression
      if (ts.isCallExpression(o) && /^(t|tr|tIn)$/.test(o.expression.getText(sf)) && !ignored(n))
        issues.upperCase.push(`${rel(f)}:${lineOf(n) + 1}: ${o.getText(sf).slice(0, 80)} (textTransform: 'uppercase')`)
    }
    let text = null
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) text = n.text
    else if (ts.isJsxText(n)) text = n.text.replace(/\s+/g, ' ').trim()
    else if (ts.isTemplateExpression(n)) text = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(' ')
    const known = text != null && !ts.isTemplateExpression(n) && EN.has(text.trim()) && EN.get(text.trim()) !== text.trim()
    if (text && (known || (looksRo(text) && !looksCode(text)))) {
      const p = n.parent
      const skip =
        inTCall(n) || ignored(n) ||
        (p && ts.isPropertyAssignment(p) && (p.name === n || /^(id|key|kind|type|icon|mode|tone|unit|prefix|fileTag)$/.test(p.name.getText(sf)))) ||
        (p && ts.isElementAccessExpression(p)) ||
        (() => {
          let a = p
          while (a && (ts.isConditionalExpression(a) || ts.isParenthesizedExpression(a) || ts.isJsxExpression(a) || ts.isBinaryExpression(a))) a = a.parent
          return !!a && ts.isJsxAttribute(a) && NOT_TEXT_ATTRS.has(a.name.getText(sf))
        })() ||
        (p && ts.isBinaryExpression(p) && /^(===|!==|==|!=)$/.test(p.operatorToken.getText(sf)))
      if (!skip) issues.untranslated.push(`${rel(f)}:${lineOf(n) + 1}: ${JSON.stringify(text.slice(0, 100))}`)
      if (ts.isTemplateExpression(n)) return
    }
    ts.forEachChild(n, v)
  })(sf)
}

// nativ: string-uri cu diacritice românești în Kotlin/Swift/XML (în afara traducerilor values-ro)
// LivePage.kt are lista proprie de înlocuiri RO→EN (LivePage.html()), VideoStamper scoate prefixul „Limită ” din text deja tradus
for (const f of walk(path.join(ROOT, 'modules'), ['.kt', '.swift', '.xml', '.java', '.m'])) {
  if (/values-ro\/|LivePage\.kt$/.test(f)) continue
  fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    let l = line
    if (/^\s*(\/\/|\*|\/\*|<!--)/.test(l) || /i18n-ignore/.test(l) || /\b(Log\.[a-z]|NSLog|print)\(/.test(l)) return
    // L.tr("ro", "en") e traducerea nativă: primul argument e românesc intenționat
    l = l.replace(/L\.tr\("(?:[^"\\$]|\\.|\$\{[^}]*\}|\$)*",/g, 'L.tr(')
    const strs = l.match(/"(?:[^"\\]|\\.)*"/g) || []
    for (const s of strs) if (RO_CHARS.test(s) || (/\s/.test(s) && RO_WORDS.test(s))) issues.native.push(`${rel(f)}:${i + 1}: ${s.slice(0, 100)}`)
    if (f.endsWith('.xml') && />[^<]*[ăâîșțĂÂÎȘȚ][^<]*</.test(l)) issues.native.push(`${rel(f)}:${i + 1}: ${l.trim().slice(0, 100)}`)
  })
}

let n = 0
for (const [k, list] of Object.entries(issues)) {
  if (!list.length) continue
  n += list.length
  console.log(`\n== ${k} (${list.length})`)
  for (const x of list) console.log('  ' + x)
}
console.log(n ? `\n${n} probleme` : 'OK: nimic netradus')
process.exit(n ? 1 : 0)
