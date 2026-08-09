#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  assertAppDirectory,
  assertBuiltPackage,
  defaultPackageName,
  describeLinkTarget,
  ensurePackageBinLinks,
  findWorkspacePackage,
  getPackageBinLinks,
  getPackageTarget,
  getStatePath,
  knownWorkspacePackages,
  parseArguments,
  readLinkState,
  realpathIfExists,
  writeLinkState,
} from './link-utils.mjs'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function linkPackage(appDirectory, packageName, lenient) {
  let packageInfo
  try {
    packageInfo = findWorkspacePackage(workspaceRoot, packageName)
    assertBuiltPackage(packageInfo.directory)
  }
  catch (error) {
    if (!lenient)
      throw error
    console.log(`Skipped ${packageName}: ${error instanceof Error ? error.message : String(error)}`)
    return
  }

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

function main() {
  const options = parseArguments(process.argv.slice(2), ['all'])
  if (!options['app-dir']) {
    throw new Error('Required argument: --app-dir <path>')
  }
  const appDirectory = path.resolve(options['app-dir'])
  assertAppDirectory(appDirectory)
  const packageNames = options.all ? knownWorkspacePackages : [options.package ?? defaultPackageName]
  for (const packageName of packageNames) {
    linkPackage(appDirectory, packageName, Boolean(options.all))
  }
}

try {
  main()
}
catch (error) {
  console.error(`[link:app] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
