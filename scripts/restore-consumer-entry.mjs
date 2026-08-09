#!/usr/bin/env node

import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { restoreConsumerEntry } from './consumer-entry-utils.mjs'
import { parseArguments } from './link-utils.mjs'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function main() {
  const options = parseArguments(process.argv.slice(2))
  if (!options['app-dir'])
    throw new Error('Required argument: --app-dir <path>')
  const result = restoreConsumerEntry(workspaceRoot, path.resolve(options['app-dir']))
  console.log(`Restored consumer entry: ${result.configPath}`)
}

try {
  main()
}
catch (error) {
  console.error(`[restore:consumer-entry] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
