import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const publishedPackageDirectories = [
  'packages/wechat-optimizer-core',
  'packages/wechat-optimizer',
  'packages/wechat-optimizer-webpack',
  'packages/wechat-optimizer-bridge',
  'packages/wechat-optimizer-inspector',
  'packages/wechat-optimizer-inspector-web',
  'packages/wechat-optimizer-mcp',
  'packages/wechat-artifact-analyzer',
]

const semanticVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Z-]+(?:\.[0-9A-Z-]+)*))?(?:\+([0-9A-Z-]+(?:\.[0-9A-Z-]+)*))?$/i

const usage = [
  'Usage: pnpm version:packages <patch|minor|major|version>',
  '',
  'Updates @kaitow/wechat-optimizer-core, @kaitow/wechat-optimizer,',
  '@kaitow/wechat-optimizer-webpack,',
  '@kaitow/wechat-optimizer-bridge, @kaitow/wechat-optimizer-inspector,',
  '@kaitow/wechat-optimizer-inspector-web, @kaitow/wechat-optimizer-mcp,',
  'and @kaitow/wechat-artifact-analyzer',
  'to the same version.',
  '',
  'Options:',
  '  --workspace-dir <path>  Use a different workspace directory.',
  '  -h, --help              Show this help message.',
].join('\n')

function fail(message) {
  throw new Error(message)
}

function readManifest(manifestPath) {
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  }
  catch (error) {
    fail(`Unable to read package manifest: ${manifestPath}\n${error.message}`)
  }
}

function parseArguments(args) {
  let workspaceDirectory = process.cwd()
  const positional = []

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]
    if (argument === '--workspace-dir') {
      const value = args[index + 1]
      if (!value) {
        fail('Missing value for --workspace-dir')
      }
      workspaceDirectory = path.resolve(value)
      index += 1
      continue
    }

    positional.push(argument)
  }

  if (positional.length !== 1) {
    fail('Usage: pnpm version:packages <patch|minor|major|version>')
  }

  return { workspaceDirectory, versionInput: positional[0] }
}

function getNextVersion(currentVersion, versionInput) {
  if (semanticVersionPattern.test(versionInput)) {
    return versionInput
  }

  if (!['patch', 'minor', 'major'].includes(versionInput)) {
    fail('Expected patch, minor, major, or a semantic version')
  }

  const match = currentVersion.match(semanticVersionPattern)
  if (!match) {
    fail(`Current version is not a semantic version: ${currentVersion}`)
  }

  const [major, minor, patch] = match.slice(1, 4).map(Number)
  if (versionInput === 'major') {
    return `${major + 1}.0.0`
  }
  if (versionInput === 'minor') {
    return `${major}.${minor + 1}.0`
  }
  return `${major}.${minor}.${patch + 1}`
}

function getPublishedPackages(workspaceDirectory) {
  return publishedPackageDirectories.map((directory) => {
    const manifestPath = path.join(workspaceDirectory, directory, 'package.json')
    return { manifestPath, manifest: readManifest(manifestPath) }
  })
}

function updatePublishedPackageVersions(workspaceDirectory, versionInput) {
  const packages = getPublishedPackages(workspaceDirectory)
  const versions = new Set(packages.map(({ manifest }) => manifest.version))
  if (versions.size !== 1) {
    fail(`Published package versions must match. Found: ${[...versions].join(', ')}`)
  }

  const currentVersion = packages[0].manifest.version
  const nextVersion = getNextVersion(currentVersion, versionInput)
  packages.forEach(({ manifestPath, manifest }) => {
    fs.writeFileSync(manifestPath, `${JSON.stringify({ ...manifest, version: nextVersion }, null, 2)}\n`)
  })

  return { currentVersion, nextVersion, packageCount: packages.length }
}

const args = process.argv.slice(2)
if (args.includes('--help') || args.includes('-h')) {
  console.log(usage)
}
else {
  try {
    const { workspaceDirectory, versionInput } = parseArguments(args)
    const { currentVersion, nextVersion, packageCount } = updatePublishedPackageVersions(workspaceDirectory, versionInput)
    console.log(`Updated ${packageCount} published package versions: ${currentVersion} -> ${nextVersion}`)
  }
  catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
