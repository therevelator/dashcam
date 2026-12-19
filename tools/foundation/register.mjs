// Node nu rezolvă importurile relative fără extensie din src/ (Metro da): încearcă și `.ts`.
// node --experimental-strip-types --import ./tools/foundation/register.mjs tools/foundation/check_foundation.mts
import { register } from 'node:module'
register(
  'data:text/javascript,' +
    encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  try { return await next(spec, ctx) } catch (e) {
    if (spec.startsWith('.') && !/\\.[cm]?[jt]s$/.test(spec)) return next(spec + '.ts', ctx)
    throw e
  }
}`),
)
