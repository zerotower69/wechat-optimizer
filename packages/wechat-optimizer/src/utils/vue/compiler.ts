import type * as VueCompilerSfc from '@vue/compiler-sfc'
import { createRequire } from 'node:module'
import path from 'node:path'

type VueCompilerSfcRuntime = Pick<typeof VueCompilerSfc, 'parse'>

let compilerRoot: string | undefined
let compiler: VueCompilerSfcRuntime | undefined

export function configureVueCompiler(root: string) {
  const resolvedRoot = path.resolve(root)
  if (compiler && compilerRoot === resolvedRoot) {
    return
  }
  const requireFromProject = createRequire(path.join(resolvedRoot, 'package.json'))
  const resolvedCompiler = requireFromProject('@vue/compiler-sfc') as VueCompilerSfcRuntime
  if (typeof resolvedCompiler.parse !== 'function') {
    throw new TypeError(`Invalid @vue/compiler-sfc resolved from Vite root: ${resolvedRoot}`)
  }
  compilerRoot = resolvedRoot
  compiler = resolvedCompiler
}

export function getVueCompiler() {
  if (!compiler) {
    throw new Error('[optimization] Vue compiler has not been initialized. Ensure the optimizer plugin configResolved hook runs before transforming Vue files.')
  }
  return compiler
}

export function resetVueCompilerForTest() {
  compilerRoot = undefined
  compiler = undefined
}
