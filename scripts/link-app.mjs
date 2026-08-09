#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertAppDirectory,
  assertBuiltPackage,
  defaultPackageName,
  describeLinkTarget,
  findWorkspacePackage,
  getPackageBinLinks,
  getPackageTarget,
  getStatePath,
  parseArguments,
  readLinkState,
  realpathIfExists,
  ensurePackageBinLinks,
  writeLinkState,
} from './link-utils.mjs'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function main() {
  const options = parseArguments(process.argv.slice(2))
  const appDirectory = path.resolve(options['app-dir'] ?? '')
  const packageName = options.package ?? defaultPackageName
  if (!options['app-dir']) {
    throw new Error('Required argument: --app-dir <path>')
  }

  assertAppDirectory(appDirectory)
  const packageInfo = findWorkspacePackage(workspaceRoot, packageName)
  assertBuiltPackage(packageInfo.directory)

  const sourcePath = realpathIfExists(packageInfo.directory)
  const targetPath = getPackageTarget(appDirectory, packageName)
  const target = describeLinkTarget(targetPath)
  const statePath = getStatePath(workspaceRoot, appDirectory, packageName)
  const previousState = readLinkState(statePath)
  const binLinks = getPackageBinLinks(appDirectory, packageInfo)

  if (target.kind === 'symlink') {
    if (target.realpath !== sourcePath) {
      throw new Error(`Refusing to replace an existing link: ${targetPath} -> ${target.realpath ?? 'missing target'}`)
    }
    console.log(`Already linked: ${packageName} -> ${sourcePath}`)
    if (!previousState) {
      console.log('Existing link was not created by this tool; unlink-app will leave it untouched.')
      return
    }
    ensurePackageBinLinks(binLinks)
    writeLinkState(statePath, {
      ...previousState,
      binLinks,
    })
    return
  }

  if (target.kind !== 'missing') {
    throw new Error(`Refusing to replace existing ${target.kind}: ${targetPath}`)
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true })
  fs.symlinkSync(packageInfo.directory, targetPath, 'junction')
  try {
    ensurePackageBinLinks(binLinks)
  }
  catch (error) {
    fs.unlinkSync(targetPath)
    throw error
  }
  writeLinkState(statePath, {
    schemaVersion: 1,
    appDirectory,
    packageName,
    packageDirectory: packageInfo.directory,
    targetPath,
    sourceRealpath: sourcePath,
    packageVersion: packageInfo.manifest.version,
    binLinks,
    createdAt: new Date().toISOString(),
    ownedByTool: true,
  })
  console.log(`Linked: ${packageName} -> ${sourcePath}`)
  console.log(`State: ${statePath}`)
}

try {
  main()
}
catch (error) {
  console.error(`[link:app] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
