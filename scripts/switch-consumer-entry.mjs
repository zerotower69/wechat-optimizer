#!/usr/bin/env node

import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { switchConsumerEntry } from './consumer-entry-utils.mjs'
import { parseArguments } from './link-utils.mjs'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function main() {
  const options = parseArguments(process.argv.slice(2))
  if (!options['app-dir'])
    throw new Error('Required argument: --app-dir <path>')
  if (options.write !== 'true')
    throw new Error('Refusing to modify the consumer. Re-run with --write true after checking the entry.')
  const result = switchConsumerEntry(workspaceRoot, path.resolve(options['app-dir']))
  console.log(result.message ?? `Switched consumer entry: ${result.configPath}`)
  if (result.statePath)
    console.log(`Backup: ${result.statePath}`)
}

try {
  main()
}
catch (error) {
  console.error(`[switch:consumer-entry] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
