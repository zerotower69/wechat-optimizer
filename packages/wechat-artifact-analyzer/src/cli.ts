#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { analyzeWechatArtifacts, inspectOfficialTools } from './index'

function getOption(name: string) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function printUsage() {
  console.log(`Usage:\n  zero-wechat-analyze analyze --artifact-dir <path> --snapshot <before|after>\n  zero-wechat-analyze doctor`)
}

async function main() {
  const command = process.argv[2]
  if (command === 'doctor') {
    console.log(JSON.stringify(await inspectOfficialTools(), null, 2))
    return
  }
  if (command === 'analyze') {
    const artifactDir = getOption('--artifact-dir')
    const snapshot = getOption('--snapshot')
    if (!artifactDir || (snapshot !== 'before' && snapshot !== 'after')) {
      printUsage()
      process.exitCode = 1
      return
    }
    const output = path.join(process.cwd(), 'node_modules/.cache/zero-wechat-optimizer', `wechat-size.${snapshot}.json`)
    const report = await analyzeWechatArtifacts({ artifactDir, output })
    console.log(JSON.stringify({
      artifactDir: report.artifactDir,
      packages: report.packages.map(item => ({ root: item.root, size: item.size, fileCount: item.fileCount })),
      totals: report.totals,
      officialTools: report.officialTools,
      output: fs.realpathSync(output),
    }, null, 2))
    return
  }
  printUsage()
  process.exitCode = 1
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
