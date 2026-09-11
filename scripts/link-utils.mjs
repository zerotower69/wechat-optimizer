import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const defaultPackageName = '@kaitow/wechat-optimizer'

export const knownWorkspacePackages = [
  '@kaitow/wechat-optimizer-core',
  '@kaitow/wechat-optimizer',
  '@kaitow/wechat-optimizer-inspector',
  '@kaitow/wechat-optimizer-bridge',
  '@kaitow/wechat-optimizer-mcp',
]

export function parseArguments(argv, booleanFlags = []) {
  const options = {}
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]
    if (!argument || argument === '--') {
      continue
    }
    if (!argument.startsWith('--')) {
      throw new Error(`Unknown argument: ${argument}`)
    }

    const separatorIndex = argument.indexOf('=')
    const key = separatorIndex === -1 ? argument.slice(2) : argument.slice(2, separatorIndex)
    if (booleanFlags.includes(key)) {
      if (separatorIndex !== -1) {
        throw new Error(`Flag --${key} does not take a value`)
      }
      options[key] = true
      continue
    }
    const value = separatorIndex === -1 ? argv[++index] : argument.slice(separatorIndex + 1)
    if (!value || value.startsWith('--')) {
      throw new Error(`Missing value for --${key}`)
    }
    options[key] = value
  }
  return options
}

export function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

export function findWorkspacePackage(workspaceRoot, packageName) {
  const packagesRoot = path.join(workspaceRoot, 'packages')
  const packageDirectories = fs.existsSync(packagesRoot)
    ? fs.readdirSync(packagesRoot, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => path.join(packagesRoot, entry.name))
    : []

  for (const packageDirectory of packageDirectories) {
    const manifestPath = path.join(packageDirectory, 'package.json')
    if (!fs.existsSync(manifestPath)) {
      continue
    }
    const manifest = readJson(manifestPath)
    if (manifest.name === packageName) {
      return { directory: packageDirectory, manifest }
    }
  }
  throw new Error(`Workspace package not found: ${packageName}`)
}

export function assertBuiltPackage(packageDirectory) {
  const requiredFiles = [
    path.join(packageDirectory, 'dist/index.mjs'),
    path.join(packageDirectory, 'dist/index.d.mts'),
  ]
  const missingFiles = requiredFiles.filter(filePath => !fs.existsSync(filePath))
  if (missingFiles.length > 0) {
    throw new Error(`Package is not built. Run the package build first: ${missingFiles.join(', ')}`)
  }
}

export function getPackageTarget(appDirectory, packageName) {
  const packageParts = packageName.split('/')
  const packagePath = packageName.startsWith('@')
    ? path.join(appDirectory, 'node_modules', packageParts[0], packageParts[1])
    : path.join(appDirectory, 'node_modules', packageName)
  return packagePath
}

export function getPackageBinLinks(appDirectory, packageInfo) {
  const bin = packageInfo.manifest.bin
  if (!bin)
    return []

  const entries = typeof bin === 'string'
    ? [[packageInfo.manifest.name.split('/').slice(-1)[0], bin]]
    : Object.entries(bin)

  return entries.map(([name, relativePath]) => {
    if (typeof name !== 'string' || !name) {
      throw new Error(`Invalid bin name in ${packageInfo.manifest.name}`)
    }
    if (typeof relativePath !== 'string' || !relativePath) {
      throw new Error(`Invalid bin target for ${name} in ${packageInfo.manifest.name}`)
    }

    const sourcePath = path.resolve(packageInfo.directory, relativePath)
    if (!fs.existsSync(sourcePath)) {
      throw new Error(`Package bin target is missing: ${sourcePath}`)
    }

    return {
      name,
      targetPath: path.join(appDirectory, 'node_modules', '.bin', name),
      sourcePath: realpathIfExists(sourcePath),
    }
  })
}

export function ensurePackageBinLinks(binLinks) {
  for (const binLink of binLinks) {
    const target = describeLinkTarget(binLink.targetPath)
    if (target.kind === 'symlink') {
      if (target.realpath !== binLink.sourcePath) {
        throw new Error(`Refusing to replace an existing bin link: ${binLink.targetPath} -> ${target.realpath ?? 'missing target'}`)
      }
      continue
    }
    if (target.kind !== 'missing') {
      throw new Error(`Refusing to replace existing bin ${target.kind}: ${binLink.targetPath}`)
    }

    fs.mkdirSync(path.dirname(binLink.targetPath), { recursive: true })
    fs.symlinkSync(binLink.sourcePath, binLink.targetPath)
  }

  return binLinks
}

export function getStatePath(workspaceRoot, appDirectory, packageName) {
  const key = crypto.createHash('sha256')
    .update(`${path.resolve(appDirectory)}\0${packageName}`)
    .digest('hex')
    .slice(0, 24)
  return path.join(workspaceRoot, '.cache/uni-ku-local-links', `${key}.json`)
}

export function readLinkState(statePath) {
  if (!fs.existsSync(statePath)) {
    return undefined
  }
  return readJson(statePath)
}

export function writeLinkState(statePath, state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true })
  fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`)
}

export function realpathIfExists(filePath) {
  try {
    return fs.realpathSync(filePath)
  }
  catch {
    return undefined
  }
}

export function describeLinkTarget(targetPath) {
  try {
    const stats = fs.lstatSync(targetPath)
    if (stats.isSymbolicLink()) {
      return { kind: 'symlink', realpath: realpathIfExists(targetPath) }
    }
    if (stats.isDirectory()) {
      return { kind: 'directory' }
    }
    return { kind: 'file' }
  }
  catch (error) {
    if (error?.code === 'ENOENT') {
      return { kind: 'missing' }
    }
    throw error
  }
}

export function assertAppDirectory(appDirectory) {
  if (!fs.existsSync(path.join(appDirectory, 'package.json'))) {
    throw new Error(`Invalid app directory, package.json is missing: ${appDirectory}`)
  }
  if (!fs.existsSync(path.join(appDirectory, 'node_modules'))) {
    throw new Error(`Invalid app directory, node_modules is missing: ${appDirectory}`)
  }
}
