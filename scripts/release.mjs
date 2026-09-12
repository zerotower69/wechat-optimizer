#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const packageDirectories = ['packages/wechat-optimizer-core', 'packages/wechat-optimizer', 'packages/wechat-optimizer-webpack', 'packages/wechat-optimizer-bridge', 'packages/wechat-optimizer-inspector', 'packages/wechat-optimizer-inspector-web', 'packages/wechat-optimizer-mcp', 'packages/wechat-artifact-analyzer']
const args = process.argv.slice(2)
const input = args.find(argument => !argument.startsWith('-'))
const dryRun = args.includes('--dry-run')
const help = args.includes('--help') || args.includes('-h')

if (help || !input) {
  console.log('Usage: pnpm release <patch|minor|major|version> [--dry-run]\n\nUpdates all published package versions, builds, commits, tags vX.Y.Z, and publishes recursively. Branches select alpha/beta/rc/latest npm dist-tags.\n--dry-run validates the version and package graph without changing files or publishing.')
  process.exit(help ? 0 : 1)
}

function run(command, commandArgs, options = {}) {
  if (dryRun && options.mutating)
    return
  execFileSync(command, commandArgs, { cwd: root, stdio: 'inherit' })
}

function readVersions() {
  return packageDirectories.map((directory) => {
    const file = path.join(root, directory, 'package.json')
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
    return { file, version: manifest.version }
  })
}

function nextVersion(version, bump) {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Z.-]+))?$/i)
  if (!match)
    throw new Error(`Invalid current version: ${version}`)
  if (/^\d+\.\d+\.\d+(?:-[0-9A-Z.-]+)?$/i.test(bump))
    return bump
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  if (bump === 'major')
    return `${major + 1}.0.0`
  if (bump === 'minor')
    return `${major}.${minor + 1}.0`
  if (bump === 'patch')
    return `${major}.${minor}.${match[4] ? patch : patch + 1}`
  throw new Error(`Expected patch, minor, major, or a valid SemVer version: ${bump}`)
}

function npmTagForBranch(branch) {
  if (/^feature\//.test(branch))
    return 'alpha'
  if (branch === 'develop' || branch === 'dev')
    return 'beta'
  if (/^release\//.test(branch))
    return 'rc'
  if (branch === 'main' || branch === 'master')
    return 'latest'
  throw new Error(`Unsupported release branch: ${branch || '(detached HEAD)'}. Use feature/*, develop, release/*, or main.`)
}

function versionForBranch(version, bump, branch) {
  const tag = npmTagForBranch(branch)
  if (tag === 'latest')
    return nextVersion(version, bump)
  const match = version.match(/^(\d+\.\d+\.\d+)-([0-9A-Z.-]+)\.(\d+)$/i)
  if (match && match[2] === tag)
    return `${match[1]}-${tag}.${Number(match[3]) + 1}`
  const base = nextVersion(version.replace(/-[0-9A-Z.-]+$/i, ''), bump)
  const sameLine = match && base === match[1] && match[2] === tag
  return `${sameLine ? match[1] : base}-${tag}.${sameLine ? Number(match[3]) + 1 : 0}`
}

const versions = readVersions()
if (new Set(versions.map(item => item.version)).size !== 1)
  throw new Error(`Published package versions are not synchronized: ${[...new Set(versions.map(item => item.version))].join(', ')}`)
const current = versions[0].version
const branch = execFileSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' }).trim()
const npmTag = npmTagForBranch(branch)
const target = versionForBranch(current, input, branch)
const tag = `v${target}`
if (dryRun) {
  console.log(`Release dry-run: ${current} -> ${target} (${packageDirectories.length} packages, ${tag}, npm tag ${npmTag})`)
  run('node', ['scripts/publish-packages.mjs', '--dry-run', '--tag', npmTag])
  process.exit(0)
}

if (execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim())
  throw new Error('Release requires a clean git worktree. Commit or stash existing changes first.')
if (execFileSync('git', ['tag', '--list', tag], { cwd: root, encoding: 'utf8' }).trim())
  throw new Error(`Git tag already exists: ${tag}`)

for (const item of versions) {
  const manifest = JSON.parse(fs.readFileSync(item.file, 'utf8'))
  fs.writeFileSync(item.file, `${JSON.stringify({ ...manifest, version: target }, null, 2)}\n`)
}
run('pnpm', ['build'])
run('git', ['add', ...versions.map(item => path.relative(root, item.file))])
run('git', ['commit', '-m', `chore(release): ${tag}`])
run('git', ['tag', '-a', tag, '-m', `Release ${tag}`])
run('node', ['scripts/publish-packages.mjs', '--tag', npmTag])
console.log(`Published ${packageDirectories.length} packages at ${tag}.`)
