// În expo-file-system, `write`, `move` și `copy` sunt asincrone: fără `await`, codul de după citește
// sau trimite un fișier încă nescris. TypeScript nu semnalează asta, așa că verificăm aici.
const path = require('path')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const cfg = ts.getParsedCommandLineOfConfigFile(path.join(root, 'tsconfig.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: console.error })
const program = ts.createProgram(cfg.fileNames, cfg.options)
const checker = program.getTypeChecker()
const all = process.argv.includes('--all')
const bad = []

for (const file of program.getSourceFiles()) {
  if (file.isDeclarationFile || file.fileName.includes('node_modules')) continue
  const visit = (node) => {
    if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)) {
      const call = node.expression
      const promise = checker.getTypeAtLocation(call).getProperty('then')
      const name = ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : ''
      const from = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(call.expression) ? call.expression.name : call.expression)
      const decl = from?.declarations?.[0]?.getSourceFile().fileName ?? ''
      const fs = decl.includes('expo-file-system')
      if (promise && name !== 'catch' && (all || fs)) {
        const { line } = file.getLineAndCharacterOfPosition(node.getStart())
        bad.push(`${path.relative(root, file.fileName)}:${line + 1}  ${call.getText().split('\n')[0].slice(0, 90)}`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
}
if (bad.length) {
  console.error(`Neașteptate (${all ? 'orice promisiune' : 'fișiere'}):\n${bad.join('\n')}`)
  process.exit(1)
}
console.log('OK: nicio scriere de fișier fără await')
