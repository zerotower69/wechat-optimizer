import type { AdapterDetection, AnalysisPlan, ProjectAdapter } from '../adapter'
import type { AnalysisProject, PackageManager } from '../project'
import fs from 'node:fs'
import path from 'node:path'
import { createNodeRuntimeEnvironment, resolveNodeRuntimeExecutable, resolveProjectNodeRuntime } from '../node-runtime'

interface PackageJson {
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

interface TaroProjectEvidence {
  packageJson: PackageJson
  taroVersion?: string
  taroMajor?: number
  webpackVersion?: string
  webpackMajor?: number
  buildScript?: string
  outputDirectory: string
  packageManager?: PackageManager
}

function readJson(filename: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(fs.readFileSync(filename, 'utf8'))
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
  }
  catch {
    return undefined
  }
}

function readPackageJson(root: string): PackageJson | undefined {
  return readJson(path.join(root, 'package.json')) as PackageJson | undefined
}

function dependencyVersion(packageJson: PackageJson, name: string): string | undefined {
  return packageJson.dependencies?.[name] ?? packageJson.devDependencies?.[name]
}

function readInstalledVersion(root: string, name: string): string | undefined {
  const packageJson = readJson(path.join(root, 'node_modules', ...name.split('/'), 'package.json'))
  return typeof packageJson?.version === 'string' ? packageJson.version : undefined
}

function readMajorVersion(version: string | undefined): number | undefined {
  const match = version?.match(/\d+/)
  return match ? Number.parseInt(match[0], 10) : undefined
}

function detectPackageManager(root: string): PackageManager | undefined {
  if (fs.existsSync(path.join(root, 'pnpm-lock.yaml')))
    return 'pnpm'
  if (fs.existsSync(path.join(root, 'yarn.lock')))
    return 'yarn'
  if (fs.existsSync(path.join(root, 'bun.lockb')) || fs.existsSync(path.join(root, 'bun.lock')))
    return 'bun'
  if (fs.existsSync(path.join(root, 'package-lock.json')))
    return 'npm'
  return undefined
}

function findBuildScript(scripts: Record<string, string>): string | undefined {
  const directBuilds = Object.entries(scripts).filter(([, command]) => {
    return /(?:^|\s)taro\s+build(?:\s|$)/.test(command)
      && /(?:--type(?:=|\s+)weapp|-t(?:=|\s+)weapp)(?:\s|$)/.test(command)
      && !/(?:--watch|-w)(?:\s|$)/.test(command)
  })
  if (!directBuilds.length)
    return undefined

  const directNames = new Set(directBuilds.map(([name]) => name))
  for (const preferred of ['build:weapp', 'build:prod', 'build']) {
    const command = scripts[preferred]
    if (!command)
      continue
    if (directNames.has(preferred) || [...directNames].some(name => command.includes(`run ${name}`)))
      return preferred
  }
  return directBuilds[0][0]
}

function readOutputDirectory(root: string): string {
  for (const relative of ['config/index.ts', 'config/index.js', 'config/index.mjs', 'config/index.cjs']) {
    try {
      const content = fs.readFileSync(path.join(root, relative), 'utf8')
      const match = content.match(/\boutputRoot\s*:\s*['"`]([^'"`]+)['"`]/)
      if (match?.[1])
        return match[1].replace(/^\.\//, '').replace(/\/$/, '')
    }
    catch {
      continue
    }
  }
  return 'dist'
}

function inspectTaroProject(project: AnalysisProject): TaroProjectEvidence | undefined {
  const packageJson = readPackageJson(project.root)
  if (!packageJson)
    return undefined
  const taroVersion = dependencyVersion(packageJson, '@tarojs/cli')
    ?? dependencyVersion(packageJson, '@tarojs/taro')
    ?? readInstalledVersion(project.root, '@tarojs/cli')
    ?? readInstalledVersion(project.root, '@tarojs/taro')
  const webpackVersion = dependencyVersion(packageJson, 'webpack') ?? readInstalledVersion(project.root, 'webpack')
  return {
    packageJson,
    taroVersion,
    taroMajor: readMajorVersion(taroVersion),
    webpackVersion,
    webpackMajor: readMajorVersion(webpackVersion),
    buildScript: findBuildScript(packageJson.scripts ?? {}),
    outputDirectory: readOutputDirectory(project.root),
    packageManager: project.packageManager ?? detectPackageManager(project.root),
  }
}

function createTaroAdapter(taroMajor: 1 | 2 | 3): ProjectAdapter {
  const adapterId = `taro${taroMajor}-webpack`
  return {
    id: adapterId,
    version: '1.0.0',
    detect(project: AnalysisProject): AdapterDetection {
      const evidence = inspectTaroProject(project)
      if (!evidence || evidence.taroMajor !== taroMajor)
        return { confidence: 0, reasons: [] }

      const diagnostics = []
      if (!evidence.buildScript)
        diagnostics.push({ kind: 'adapter-settings-missing', level: 'warning' as const, message: `Taro ${taroMajor} project has no production weapp build script.` })
      if (!evidence.packageManager)
        diagnostics.push({ kind: 'package-manager-missing', level: 'warning' as const, message: 'No pnpm, yarn, npm, or bun lockfile was found.' })
      if (evidence.webpackVersion && evidence.webpackMajor !== 4 && evidence.webpackMajor !== 5)
        diagnostics.push({ kind: 'adapter-tool-unsupported', level: 'warning' as const, message: `Taro optimizer supports webpack 4 and webpack 5, but found ${evidence.webpackVersion}.` })

      return {
        confidence: evidence.buildScript ? 0.98 : 0.9,
        reasons: [
          `Taro ${evidence.taroVersion ?? taroMajor} found`,
          ...(evidence.buildScript ? [`${evidence.buildScript} runs taro build for weapp`] : []),
          ...(evidence.webpackVersion ? [`webpack ${evidence.webpackVersion} found`] : []),
        ],
        diagnostics,
      }
    },
    createPlan(project: AnalysisProject): AnalysisPlan {
      const evidence = inspectTaroProject(project)
      const packageManager = evidence?.packageManager ?? 'npm'
      const buildScript = evidence?.buildScript ?? 'build:weapp'
      const webpackMajor = evidence?.webpackMajor
      const nodeRuntime = resolveProjectNodeRuntime(project.root)
      const runtimeEnvironment = createNodeRuntimeEnvironment(nodeRuntime)
      const command = { executable: resolveNodeRuntimeExecutable(nodeRuntime, packageManager), args: ['run', buildScript], shell: false as const }
      return {
        adapterId,
        adapterVersion: '1.0.0',
        projectRoot: path.resolve(project.root),
        stages: [
          { id: 'baseline', command, outputDirectory: evidence?.outputDirectory ?? 'dist', environment: { ...runtimeEnvironment, WECHAT_OPTIMIZER_ENABLED: 'true', WECHAT_OPTIMIZER_MODE: 'analyze' } },
          { id: 'optimized', command: { ...command }, outputDirectory: evidence?.outputDirectory ?? 'dist', environment: { ...runtimeEnvironment, WECHAT_OPTIMIZER_ENABLED: 'true', WECHAT_OPTIMIZER_MODE: 'optimize' } },
        ],
        metadata: {
          packageManager,
          framework: 'taro',
          frameworkVersion: evidence?.taroVersion,
          frameworkMajor: taroMajor,
          bundler: 'webpack',
          bundlerVersion: evidence?.webpackVersion,
          bundlerMajor: webpackMajor,
          optimizerPluginEntry: webpackMajor === 5
            ? '@kaitow/wechat-optimizer-webpack/webpack5'
            : webpackMajor === 4
              ? '@kaitow/wechat-optimizer-webpack/webpack4'
              : undefined,
          nodeRequestedVersion: nodeRuntime.requestedVersion,
          nodeVersion: nodeRuntime.resolvedVersion,
          nodeVersionExact: nodeRuntime.exact,
          nodeRuntimeManager: 'nvm',
          nodeRuntimeStatus: nodeRuntime.status,
          nvmInstalled: nodeRuntime.nvmInstalled,
          platform: 'weapp',
          buildScript,
        },
      }
    },
  }
}

export const Taro1WebpackAdapter = createTaroAdapter(1)
export const Taro2WebpackAdapter = createTaroAdapter(2)
export const Taro3WebpackAdapter = createTaroAdapter(3)
