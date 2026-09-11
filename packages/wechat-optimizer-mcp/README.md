# @kaitow/wechat-optimizer-mcp

> [!TIP]
> 独立 MCP 适配器：默认直接调用 `@kaitow/wechat-optimizer-core`，不启动 Bridge，也不依赖在线 UI。

## 启动

```bash
npx wechat-inspector-mcp            # 使用当前工作目录作为项目根
npx wechat-inspector-mcp --project-root /path/to/mini-program
```

## 工具

迁移自 Inspector 的只读工具：

- `inspect_dependency_graph`
- `compare_optimization_stages`
- `find_cross_subpackage_references`
- `get_strategy_decisions`

新增工具：

- `inspect_project_manifest`
- `resolve_source_location`
- `read_source_file`
- `open_source_file`（本机副作用能力，受 `source.allowOpen` 控制）
- `inspect_package_manifest`
- `inspect_optimizer_config`
- `inspect_diagnostics`

## Resources

```text
optimizer://reports/<project>/<before|plan|after>
optimizer://reports/<project>/summary
optimizer://project/<project>/manifest
optimizer://project/<project>/config
optimizer://project/<project>/diagnostics
optimizer://project/<project>/package/<encoded-package-path>
```

源码内容不作为 Resource 暴露，使用 `read_source_file` 工具按需读取。

## Prompt

`diagnose_subpackage_optimization` 按固定顺序调用只读工具：manifest → config → graph → stage 对比 → 跨分包引用 → 策略决策 → 诊断 → 源码定位 → 源码读取。该 Prompt 不执行构建、不修改配置、不修改源码。
