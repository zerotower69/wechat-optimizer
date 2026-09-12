import { execFileSync } from 'node:child_process'
import process from 'node:process'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const tagIndex = args.indexOf('--tag')
const tag = tagIndex >= 0 ? args[tagIndex + 1] : 'latest'
if (!['latest', 'alpha', 'beta', 'next', 'rc'].includes(tag))
  throw new Error(`Unsupported npm dist-tag: ${tag}`)
const commandArgs = ['publish', '--recursive', '--access', 'public', '--no-git-checks', ...(dryRun ? ['--dry-run'] : []), '--tag', tag]
execFileSync('pnpm', commandArgs, { stdio: 'inherit' })
