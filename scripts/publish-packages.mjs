import { execFileSync } from 'node:child_process'
import process from 'node:process'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const tagIndex = args.indexOf('--tag')
const tag = tagIndex >= 0 ? args[tagIndex + 1] : 'latest'
if (!['latest', 'alpha', 'beta', 'next', 'rc'].includes(tag))
  throw new Error(`Unsupported npm dist-tag: ${tag}`)

// 透传认证类参数（2FA 账号发布必需，如 --otp=123456 / --auth-type=legacy）；
// 动态码 30s 过期，8 个包一条命令内顺序发布，过期时带新码重跑即可（已发成功的包
// 重跑会报 409，属正常，忽略继续下一个）。
const passthrough = args.filter(arg => /^--(?:otp|auth-type)=/.test(arg))
const commandArgs = ['publish', '--recursive', '--access', 'public', '--no-git-checks', ...(dryRun ? ['--dry-run'] : []), '--tag', tag, ...passthrough]
execFileSync('pnpm', commandArgs, { stdio: 'inherit' })
