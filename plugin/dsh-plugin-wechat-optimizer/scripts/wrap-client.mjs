import { readFile, writeFile } from 'node:fs/promises'

const filename = new URL('../dist/client.cjs', import.meta.url)
const body = await readFile(filename, 'utf8')
const wrapped = `window.__ModuleLoader__.load({ id: '@kaitow/dsh-plugin-wechat-optimizer', factory: (require) => {\n  var module = { exports: {} };\n  var exports = module.exports;\n${body}\n  return module.exports;\n} });\n`
await writeFile(filename, wrapped, 'utf8')
