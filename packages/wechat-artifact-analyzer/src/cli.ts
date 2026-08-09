#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { inspectOfficialTools, measureWechatSize } from './index'

function getOption(name: string) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function printUsage() {
  console.log(`Usage:\n  zero-wechat-analyze analyze --project-dir <path> --artifact-dir <path> --snapshot <before|after>\n  zero-wechat-analyze doctor`)
}

async function main() {
  const command = process.argv[2]
  if (command === 'doctor') {
    console.log(JSON.stringify(await inspectOfficialTools(), null, 2))
    return
  }
  if (command === 'analyze') {
    const artifactDir = getOption('--artifact-dir')
    const projectDir = getOption('--project-dir') ?? artifactDir
    const snapshot = getOption('--snapshot')
    if (!artifactDir || (snapshot !== 'before' && snapshot !== 'after')) {
      printUsage()
      process.exitCode = 1
      return
    }
    const output = path.join(process.cwd(), 'node_modules/.cache/zero-wechat-optimizer', `wechat-size.${snapshot}.json`)
    const report = await measureWechatSize({ projectDir: projectDir as string, artifactDir, stage: snapshot, outputDir: path.dirname(output) })
    fs.mkdirSync(path.dirname(output), { recursive: true })
    fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    console.log(JSON.stringify({
      artifactDir: report.artifactDir,
      projectDir: report.projectDir,
      appid: report.appid,
      measurement: report.measurement,
      diagnostics: report.diagnostics,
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
