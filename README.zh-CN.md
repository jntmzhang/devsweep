# 🧹 devsweep

> **面向全栈/多语言开发者的智能磁盘空间瘦身 CLI 工具。** 一键揪出闲置项目里的 `node_modules`、Rust `target`、Python `.venv`、Java `.gradle` 等 20+ 种构建缓存——自带上下文防误判与项目活跃度感知，绝不误伤正常源码与正在开发的项目。

[![CI](https://img.shields.io/github/actions/workflow/status/jntmzhang/devsweep/ci.yml?branch=main&style=flat-square&label=CI)](./.github/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.18-339933?style=flat-square&logo=node.js&logoColor=white)](./package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](./tsconfig.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)

[English](./README.md) | 简体中文

---

## ✨ 核心亮点

市面上的普通清理脚本要么只能删 `node_modules`，要么只按文件夹名字粗暴匹配。**`devsweep`** 专为真实开发场景设计：

- 🧠 **上下文智能防误判** — 像 `target`、`dist`、`build`、`bin`、`venv` 这类通用文件夹名，**必须**同时检测到同级项目特征文件（如 `Cargo.toml`、`package.json`、`pom.xml`、`build.gradle`、`pyvenv.cfg`、`.csproj`）才会被识别为构建产物，绝不会误删你手写的普通同名目录。
- 💤 **项目活跃度与“僵尸依赖”识别** — 自动分析父项目的源码修改时间和 `.git` 状态，将项目划分为 `active (<7天)`、`warm (7-29天)`、`stale (30-179天)` 和 `dormant (180天+)`。支持一键预勾选超过 30 天没动过的老项目，保护当前正在写的工程。
- 🌍 **多语言生态开箱即用** — 覆盖 **Node.js / 前端**（`node_modules`, `.next`, `.nuxt`, `.turbo`, `dist`, `.vite`）、**Python**（`.venv`, `venv`, `__pycache__`, `.pytest_cache`, `.mypy_cache`, `.ruff_cache`）、**Rust**（`target`）、**Java / JVM**（`target`, `.gradle`, `build`）以及 **.NET**（`bin`, `obj`）。
- ⚡ **高并发极速扫描 & 软链安全** — 内置异步并发限流池 + 命中自动剪枝（不会钻进嵌套的 `node_modules` 重复统计，也不会跟随 `pnpm` 软链接死循环）。
- 🛡️ **多重安全锁** — 支持 `--dry-run` 无损演练、根目录越界保护，以及防止误跑 `devsweep -y` 清空活跃项目的命令行安全护栏。

---

## 🚀 快速上手

```bash
# 安装依赖并构建
npm install
npm run build

# 扫描任意工作目录（非交互表格预览）
node ./dist/cli.js E:\你的代码目录 --list

# 启动高颜值交互式终端清理界面 (TUI)
node ./dist/cli.js E:\你的代码目录
```

想在电脑任意位置直接输入 `devsweep` 调用？只需在项目根目录执行一次：

```bash
npm link
devsweep --help
```

---

## 🛠️ 常用命令示例

```bash
# 1. 在当前目录启动交互式清理界面
devsweep

# 2. 只列出大于 50MB 的构建缓存表格（不删除任何文件）
devsweep ~/projects --min-size 50MB --list

# 3. 安全演练模式（--dry-run）：模拟清理闲置超过 30 天的项目
devsweep ~/projects --stale 30 --dry-run

# 4. 只扫描 Rust 和 Node 项目的缓存
devsweep ~/projects --type rust,node

# 5. 导出 JSON 结构化数据供其他脚本调用
devsweep ~/projects --json
```

---

## 🧩 工程目录结构

```text
src/
├── types.ts      # 核心 TypeScript 类型定义
├── rules.ts      # 20+ 种多语言构建目录规则库与上下文校验器
├── scanner.ts    # 受控并发目录扫描器、软链安全体积计算与项目活跃度估算
├── cleaner.ts    # 越界保护删除引擎（含 Windows 文件锁自动重试与 dry-run 模式）
├── format.ts     # 字节单位换算、体积阈值解析、活跃度分级与进度条渲染
├── ui.ts         # 终端色彩标签、概览卡片与对齐表格渲染
├── run-cli.ts    # CLI 参数解析、安全锁与 @clack/prompts 交互工作流
├── cli.ts        # 命令行可执行入口
└── index.ts      # 对外暴露的 ESM 编程接口（SDK）
```

---

## 🧪 开发与测试

```bash
npm run typecheck   # TypeScript 严格类型检查
npm test            # 运行 Vitest 自动化单元测试
npm run build       # 使用 tsup 打包 CLI 与类型声明文件
```

## 📄 开源协议

[MIT](./LICENSE)

## Cleanup policy / 清理规则

--list and --yes conflict. Automatic mode skips ambiguous outputs (including dist, build, target and virtual environments) and incomplete scans. Review these interactively. A partial cleanup returns exit code 1 even with --json. Reported bytes are estimates. Rescan before calling cleanArtifacts with fresh scan results.
列表与自动清理参数互斥。自动模式会跳过需人工确认的目录和扫描不完整的项目。部分失败时 JSON 模式也返回 1。容量为估计值，调用清理接口前请重新扫描。
