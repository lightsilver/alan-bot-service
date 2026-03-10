---
name: control-plane-bootstrap-parity
description: Use when changing runtime bootstrap, public-profile generation, or control-plane debug so all of them keep reading the same workspace-backed bootstrap truth.
---

# Control-Plane Bootstrap Parity

## Shared Truth

这些对象链必须保持同一事实源:

```text
PackageSourceRequest
-> ResolvedPackageSource
-> PolicyResolutionOutput
-> ActivationInputSource
-> RuntimeBootstrapSource
```

## Current soulvai2 Rule

`AlanBotEngine` 必须优先使用 PG-backed workspace profile 里明确的 bootstrap 元数据，而不是只吃静态 `baseConfig`。

关键字段:

- `domainProfile`
- `publicProfilePackageClass`
- `publicProfileExternalAgentIdentity`

## Review Checklist

1. runtime path 与 public-profile path 是否读取同一套元数据？
2. control-plane debug 是否展示同一解析结果？
3. 是否新增了 adapter-specific ad-hoc assembly？

如果新增了 ad-hoc assembly，需要把它压回共享 bootstrap truth。
