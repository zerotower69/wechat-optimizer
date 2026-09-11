#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { findWorkspacePackage, parseArguments } from './link-utils.mjs'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const backupPackageNames = [
  '@kaitow/wechat-optimizer-core',
  '@kaitow/wechat-optimizer',
  '@kaitow/wechat-optimizer-inspector',
  '@kaitow/wechat-optimizer-bridge',
  '@kaitow/wechat-optimizer-mcp',
]

export function readWorkspaceCommit(root) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  }
  catch {
    return undefined
  }
}

export function runBackupScript({
  projectRoot,
  packages = backupPackageNames,
  timestamp = defaultTimestamp(),
  skipBuild = false,
  root = workspaceRoot,
  exec = execFileSync,
} = {}) {
  if (!projectRoot)
    throw new Error('Required option: projectRoot')
  const absoluteProjectRoot = path.resolve(projectRoot)
  if (!fs.existsSync(path.join(absoluteProjectRoot, 'package.json'))) {
    throw new Error(`Invalid project root, package.json is missing: ${absoluteProjectRoot}`)
  }
  const outputDirectory = path.join(absoluteProjectRoot, 'vendor', 'zero-wechat-local-packages', timestamp)
  fs.mkdirSync(outputDirectory, { recursive: true })

  const manifest = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    commit: readWorkspaceCommit(root),
    packages: {},
  }

  for (const packageName of packages) {
    const packageInfo = findWorkspacePackage(root, packageName)
    if (!skipBuild) {
      exec('pnpm', ['--filter', packageName, 'build'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
    }
    const packOutput = exec('pnpm', ['pack', '--pack-destination', outputDirectory], { cwd: packageInfo.directory, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
    const tarballLine = packOutput.trim().split('\n').pop() ?? ''
    const tarball = path.basename(tarballLine.trim())
    if (!tarball.endsWith('.tgz') || !fs.existsSync(path.join(outputDirectory, tarball))) {
      throw new Error(`pnpm pack did not produce the expected tarball for ${packageName}`)
    }
    manifest.packages[packageName] = {
      version: packageInfo.manifest.version,
      tarball,
      builtAt: new Date().toISOString(),
      source: skipBuild ? 'existing-dist' : 'workspace-build',
    }
  }

  fs.writeFileSync(path.join(outputDirectory, 'backup.manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  fs.writeFileSync(path.join(outputDirectory, 'README.md'), renderBackupReadme(timestamp, manifest))
  return { directory: outputDirectory, manifest }
}

export function defaultTimestamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19)
}

function renderBackupReadme(timestamp, manifest) {
  const lines = [
    '# zero-wechat local package backup',
    '',
    `- Created: ${manifest.createdAt}`,
    `- Source commit: ${manifest.commit ?? 'unknown'}`,
    `- Backup directory: vendor/zero-wechat-local-packages/${timestamp}/`,
    '',
    '## Packages',
    '',
    '| Package | Version | Tarball | Built at | Source |',
    '| --- | --- | --- | --- | --- |',
  ]
  for (const [packageName, entry] of Object.entries(manifest.packages)) {
    lines.push(`| ${packageName} | ${entry.version} | ${entry.tarball} | ${entry.builtAt} | ${entry.source} |`)
  }
  lines.push('', '## Install (rollback or candidate switch)', '', '```bash')
  for (const entry of Object.values(manifest.packages)) {
    lines.push(`pnpm add --save-dev ./vendor/zero-wechat-local-packages/${timestamp}/${entry.tarball}`)
  }
  lines.push('```', '', 'This backup only contains versioned tarballs; it never modifies symlinks or business configuration.', '')
  return lines.join('\n')
}

function main() {
  const options = parseArguments(process.argv.slice(2))
  if (!options['app-dir'])
    throw new Error('Required argument: --app-dir <path>')
  const packages = options.packages ? options.packages.split(',').map(value => value.trim()).filter(Boolean) : backupPackageNames
  const result = runBackupScript({
    projectRoot: path.resolve(options['app-dir']),
    packages,
    skipBuild: Boolean(options['skip-build']),
  })
  console.log(`Backup written to ${result.directory}`)
  console.log(`Manifest: ${path.join(result.directory, 'backup.manifest.json')}`)
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  try {
    main()
  }
  catch (error) {
    console.error(`[pack:local-backup] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
