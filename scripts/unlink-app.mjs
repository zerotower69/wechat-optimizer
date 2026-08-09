#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  defaultPackageName,
  describeLinkTarget,
  getPackageTarget,
  getStatePath,
  knownWorkspacePackages,
  parseArguments,
  readLinkState,
  realpathIfExists,
} from './link-utils.mjs'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function unlinkPackage(appDirectory, packageName, lenient) {
  const targetPath = getPackageTarget(appDirectory, packageName)
  const statePath = getStatePath(workspaceRoot, appDirectory, packageName)
  const state = readLinkState(statePath)
  if (!state) {
    if (lenient) {
      console.log(`Skipped ${packageName}: no link state found.`)
      return
    }
    throw new Error(`No link state found; refusing to remove anything: ${targetPath}`)
  }
  if (!state.ownedByTool) {
    throw new Error(`Link was not created by this tool; refusing to remove it: ${targetPath}`)
  }

  const target = describeLinkTarget(targetPath)
  if (target.kind !== 'symlink') {
    throw new Error(`Expected a symlink at ${targetPath}, found ${target.kind}`)
  }
  const expectedSource = state.sourceRealpath ?? realpathIfExists(state.packageDirectory)
  if (target.realpath !== expectedSource) {
    throw new Error(`Link target changed; refusing to remove ${targetPath}`)
  }

  for (const binLink of state.binLinks ?? []) {
    const binTarget = describeLinkTarget(binLink.targetPath)
    if (binTarget.kind === 'missing')
      continue
    if (binTarget.kind !== 'symlink' || binTarget.realpath !== binLink.sourcePath) {
      throw new Error(`Bin link changed; refusing to remove ${binLink.targetPath}`)
    }
  }

  for (const binLink of state.binLinks ?? []) {
    if (fs.existsSync(binLink.targetPath)) {
      fs.unlinkSync(binLink.targetPath)
    }
  }
  fs.unlinkSync(targetPath)
  fs.unlinkSync(statePath)
  console.log(`Unlinked: ${packageName} from ${targetPath}`)
}

function main() {
  const options = parseArguments(process.argv.slice(2), ['all'])
  if (!options['app-dir']) {
    throw new Error('Required argument: --app-dir <path>')
  }
  const appDirectory = path.resolve(options['app-dir'])
  const packageNames = options.all ? knownWorkspacePackages : [options.package ?? defaultPackageName]
  for (const packageName of packageNames) {
    unlinkPackage(appDirectory, packageName, Boolean(options.all))
  }
}

try {
  main()
}
catch (error) {
  console.error(`[unlink:app] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
