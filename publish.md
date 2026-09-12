# 发布流程

本文档说明 8 个 workspace 包的本地手动发布和 GitHub Actions 自动发布流程。

## 发布规则

| 分支 | 版本后缀 | npm dist-tag | 用途 |
| --- | --- | --- | --- |
| `feature/*` | `alpha.N` | `alpha` | 功能开发验证 |
| `develop` / `dev` | `beta.N` | `beta` | 集成验证 |
| `release/*` | `rc.N` | `rc` | 发布候选版本 |
| `main` / `master` | 无后缀 | `latest` | 正式版本 |

其他分支禁止发布。正式版本只能从 `main` 或 `master` 发布。

## 发布前准备

首次发布前登录 npm，并确认账号有这 8 个包的发布权限：

```bash
npm login
npm whoami
```

确认当前分支和工作区状态：

```bash
git branch --show-current
git status
```

发布命令要求工作区干净。先提交功能代码，再开始版本发布。

## Alpha 手动发布

在 `feature/*` 分支执行：

```bash
pnpm build
pnpm check:publish
pnpm release patch --dry-run
pnpm release patch
```

当前版本为 `1.0.0-alpha.2` 时，结果为：

```text
1.0.0-alpha.3
v1.0.0-alpha.3
npm dist-tag: alpha
```

`pnpm release patch` 会校验工作区、同步 8 个版本、执行 Turbo 构建、创建 release commit、创建 `vX.Y.Z` tag，并按分支规则发布 npm dist-tag。

发布后推送分支和 tag：

```bash
git push origin feature/uniapp-adapter --follow-tags
```

## 其他版本

在 `develop`、`release/*` 或 `main` 上使用：

```bash
pnpm release patch
pnpm release minor
pnpm release major
pnpm release 1.2.0
```

预发布版本会递增对应后缀序号；`main/master` 只生成无后缀正式版本。

## 发布验证

```bash
npm view @kaitow/wechat-optimizer-bridge dist-tags
npm view @kaitow/wechat-optimizer-bridge@alpha version
npm install --global @kaitow/wechat-optimizer-bridge@alpha
wechat-inspector --version
wechat-inspector web --help
```

## GitHub Actions

`.github/workflows/publish.yml` 在推送 `vX.Y.Z` tag 时自动安装依赖、校验 8 个包版本、Turbo 构建并递归发布 npm。仓库必须配置 Actions Secret：

```text
NPM_TOKEN
```

GitHub 手动触发也必须针对 tag，不能从普通分支直接发布。

## 失败处理

- npm 未登录：执行 `npm login`。
- 工作区不干净：先检查并提交变更，不能强制绕过。
- tag 已存在：选择新的 SemVer 版本。
- 包版本不一致：执行 `pnpm check:publish`。
- 预发布包误使用 `latest`：检查当前分支和 npm dist-tag。
