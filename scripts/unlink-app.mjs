#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  defaultPackageName,
  describeLinkTarget,
  getPackageTarget,
  getStatePath,
  parseArguments,
  readLinkState,
  realpathIfExists,
} from './link-utils.mjs'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function main() {
  const options = parseArguments(process.argv.slice(2))
  const packageName = options.package ?? defaultPackageName
  if (!options['app-dir']) {
    throw new Error('Required argument: --app-dir <path>')
  }

  const appDirectory = path.resolve(options['app-dir'])
  const targetPath = getPackageTarget(appDirectory, packageName)
  const statePath = getStatePath(workspaceRoot, appDirectory, packageName)
  const state = readLinkState(statePath)
  if (!state) {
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
    if (binTarget.kind === 'missing') continue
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

try {
  main()
}
catch (error) {
  console.error(`[unlink:app] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
