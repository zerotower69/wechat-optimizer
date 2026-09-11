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

function readPackageJson(root: string): PackageJson | undefined {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    return value && typeof value === 'object' && !Array.isArray(value) ? value as PackageJson : undefined
  }
  catch {
    return undefined
  }
}

function dependencyVersion(packageJson: PackageJson, name: string): string | undefined {
  return packageJson.dependencies?.[name] ?? packageJson.devDependencies?.[name]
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
    return command.includes('vue-cli-service uni-build')
      && /UNI_PLATFORM\s*=\s*mp-weixin/.test(command)
      && !command.includes('--watch')
  })
  if (!directBuilds.length)
    return undefined

  const directNames = new Set(directBuilds.map(([name]) => name))
  for (const preferred of ['build:prod', 'build:mp-weixin', 'build_prod:mp-weixin']) {
    const command = scripts[preferred]
    if (!command)
      continue
    if (directNames.has(preferred) || [...directNames].some(name => command.includes(`run ${name}`)))
      return preferred
  }
  return directBuilds[0][0]
}

function createRunCommand(packageManager: string, script: string) {
  return { executable: packageManager, args: ['run', script], shell: false as const }
}

export const UniAppWebpackAdapter: ProjectAdapter = {
  id: 'uniapp-webpack',
  version: '1.0.0',
  detect(project: AnalysisProject): AdapterDetection {
    const packageJson = readPackageJson(project.root)
    if (!packageJson)
      return { confidence: 0, reasons: [] }

    const uniPluginVersion = dependencyVersion(packageJson, '@dcloudio/vue-cli-plugin-uni')
    const webpackLoaderVersion = dependencyVersion(packageJson, '@dcloudio/webpack-uni-mp-loader')
    const vueVersion = dependencyVersion(packageJson, 'vue')
    const webpackVersion = dependencyVersion(packageJson, 'webpack')
    const webpackMajor = readMajorVersion(webpackVersion)
    const buildScript = findBuildScript(packageJson.scripts ?? {})
    if (!uniPluginVersion && !webpackLoaderVersion && !buildScript)
      return { confidence: 0, reasons: [] }

    const packageManager = project.packageManager ?? detectPackageManager(project.root)
    const diagnostics = []
    if (!buildScript)
      diagnostics.push({ kind: 'adapter-settings-missing', level: 'warning' as const, message: 'uni-app webpack project has no production mp-weixin build script.' })
    if (!packageManager)
      diagnostics.push({ kind: 'package-manager-missing', level: 'warning' as const, message: 'No pnpm, yarn, npm, or bun lockfile was found.' })
    if (webpackVersion && webpackMajor !== 4 && webpackMajor !== 5)
      diagnostics.push({ kind: 'adapter-tool-unsupported', level: 'warning' as const, message: `uni-app webpack adapter supports webpack 4 and webpack 5, but found ${webpackVersion}.` })

    return {
      confidence: uniPluginVersion && buildScript ? 0.98 : 0.88,
      reasons: [
        ...(uniPluginVersion ? [`@dcloudio/vue-cli-plugin-uni ${uniPluginVersion} found`] : []),
        ...(webpackLoaderVersion ? [`@dcloudio/webpack-uni-mp-loader ${webpackLoaderVersion} found`] : []),
        ...(vueVersion ? [`Vue ${vueVersion} found`] : []),
        ...(webpackVersion ? [`webpack ${webpackVersion} found`] : []),
        ...(buildScript ? [`${buildScript} runs vue-cli-service uni-build for mp-weixin`] : []),
      ],
      diagnostics,
    }
  },
  createPlan(project: AnalysisProject): AnalysisPlan {
    const packageJson = readPackageJson(project.root) ?? {}
    const packageManager = project.packageManager ?? detectPackageManager(project.root) ?? 'npm'
    const buildScript = findBuildScript(packageJson.scripts ?? {}) ?? 'build:mp-weixin'
    const webpackVersion = dependencyVersion(packageJson, 'webpack')
    const webpackMajor = readMajorVersion(webpackVersion)
    const nodeRuntime = resolveProjectNodeRuntime(project.root)
    const runtimeEnvironment = createNodeRuntimeEnvironment(nodeRuntime)
    const command = createRunCommand(resolveNodeRuntimeExecutable(nodeRuntime, packageManager), buildScript)
    const outputDirectory = 'dist/build/mp-weixin'
    return {
      adapterId: 'uniapp-webpack',
      adapterVersion: '1.0.0',
      projectRoot: path.resolve(project.root),
      stages: [
        { id: 'baseline', command, outputDirectory, environment: { ...runtimeEnvironment, WECHAT_OPTIMIZER_ENABLED: 'true', WECHAT_OPTIMIZER_MODE: 'analyze' } },
        { id: 'optimized', command: { ...command }, outputDirectory, environment: { ...runtimeEnvironment, WECHAT_OPTIMIZER_ENABLED: 'true', WECHAT_OPTIMIZER_MODE: 'optimize' } },
      ],
      metadata: {
        packageManager,
        framework: 'uni-app',
        frameworkVersion: dependencyVersion(packageJson, 'vue'),
        bundler: 'webpack',
        bundlerVersion: webpackVersion,
        bundlerMajor: webpackMajor,
        optimizerPluginEntry: webpackMajor === 5
          ? '@kaitow/wechat-optimizer-webpack/webpack5'
          : '@kaitow/wechat-optimizer-webpack/webpack4',
        nodeRequestedVersion: nodeRuntime.requestedVersion,
        nodeVersion: nodeRuntime.resolvedVersion,
        nodeVersionExact: nodeRuntime.exact,
        nodeRuntimeManager: 'nvm',
        nodeRuntimeStatus: nodeRuntime.status,
        nvmInstalled: nodeRuntime.nvmInstalled,
        platform: 'mp-weixin',
        buildScript,
      },
    }
  },
}
