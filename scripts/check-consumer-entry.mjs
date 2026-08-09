#!/usr/bin/env node

import path from 'node:path'
import process from 'node:process'
import { getConsumerConfigPath, inspectConsumerEntry } from './consumer-entry-utils.mjs'
import { parseArguments } from './link-utils.mjs'

function main() {
  const options = parseArguments(process.argv.slice(2))
  if (!options['app-dir'])
    throw new Error('Required argument: --app-dir <path>')
  const appDirectory = path.resolve(options['app-dir'])
  const configPath = getConsumerConfigPath(appDirectory)
  if (!configPath)
    throw new Error(`vite.config.mts or vite.config.ts was not found: ${appDirectory}`)
  const inspected = inspectConsumerEntry(configPath)
  console.log(JSON.stringify({
    configPath: inspected.configPath,
    mode: inspected.mode,
    sourceImportCount: inspected.sourceImportCount,
    packageImportCount: inspected.packageImportCount,
  }, null, 2))
  if (inspected.mode === 'mixed-or-unknown')
    process.exitCode = 1
}

try {
  main()
}
catch (error) {
  console.error(`[check:consumer-entry] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
