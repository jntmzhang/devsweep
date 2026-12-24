# 🧹 devsweep

> **Smart, context-aware disk space cleaner for developers.** Reclaim gigabytes from stale `node_modules`, Rust `target`, Python `.venv`, Java `.gradle`, and 20+ build caches — without ever touching active work or misidentifying source folders.

[![CI](https://img.shields.io/github/actions/workflow/status/jntmzhang/devsweep/ci.yml?branch=main&style=flat-square&label=CI)](./.github/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.18-339933?style=flat-square&logo=node.js&logoColor=white)](./package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](./tsconfig.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)

English | [简体中文](./README.zh-CN.md)

---

## ✨ Why `devsweep`?

Most disk cleaners blindly match folder names or only look for `node_modules`. **`devsweep`** is built for polyglot developers who want speed and zero false positives:

- 🧠 **Context-Aware Verification** — Generic folder names like `target`, `dist`, `build`, `bin`, or `venv` are **only** flagged when verified by project markers (`Cargo.toml`, `package.json`, `pom.xml`, `build.gradle`, `pyvenv.cfg`, `.csproj`, etc.). Your human-written `docs/target` folder is never touched.
- 💤 **Project Activity Intelligence** — Evaluates sibling source files and `.git` state to classify projects as `active (<7d)`, `warm (7-29d)`, `stale (30-179d)`, or `dormant (180d+)`. Sweep old prototypes in one click while protecting today's active repos.
- 🌍 **Multi-Ecosystem Out of the Box** — Supports **Node.js / Web** (`node_modules`, `.next`, `.nuxt`, `.turbo`, `dist`, `.vite`), **Python** (`.venv`, `venv`, `__pycache__`, `.pytest_cache`, `.mypy_cache`, `.ruff_cache`), **Rust** (`target`), **Java / JVM** (`target`, `.gradle`, `build`), and **.NET** (`bin`, `obj`).
- ⚡ **Blazingly Fast & Symlink-Safe** — Bounded async I/O concurrency pool + traversal pruning (never double-counts nested `node_modules` or follows `pnpm` symlinks).
- 🛡️ **Built-in Safety Guards** — `--dry-run` simulation mode, scan-root boundary enforcement, and a CLI safety lock preventing `--yes` without `--stale` or `--dry-run`.

---

## 🖥️ Terminal Preview

```text
┌  devsweep v0.1.0 • ~/workspace
│
◇  Scan complete in 94ms — found 8 artifact directories (4.38 GB)
│
◇  Workspace Overview ──────────────────────────────────────────────────────┐
│                                                                           │
│  Reclaimable Space: 4.38 GB across 8 directories                          │
│  Scanned 1,842 directories in 94ms                                        │
│                                                                           │
│  [Node.js] 2.14 GB (4)  •  [Rust] 1.82 GB (2)  •  [Python] 430.0 MB (2)   │
│  Tip: 6 items (3.91 GB) belong to projects untouched for 30+ days.        │
│                                                                           │
├───────────────────────────────────────────────────────────────────────────┘
│
◆  Select directories to clean (Space to toggle, Enter to confirm):
│  ◼ ████████  1.45 GB [Rust]     old-engine/target          (dormant: 214d ago)
│  ◼ ██████░░  1.12 GB [Node.js]  saas-landing/node_modules  (stale: 64d ago)
│  ◻ ████░░░░  470.0 MB [Node.js] current-app/node_modules   (active: today)
│  ◼ ███░░░░░  430.0 MB [Python]  ml-experiment/.venv        (stale: 92d ago)
└
```

---

## 🚀 Quick Start

### Run directly with `npx` (once published) or from source

```bash
# Clone and build locally
git clone https://github.com/jntmzhang/devsweep.git
cd devsweep
npm install
npm run build

# Run interactive TUI on any folder
node ./dist/cli.js ~/projects
```

Or link it globally on your machine so you can run `devsweep` anywhere:

```bash
npm link
devsweep
```

---

## 🛠️ CLI Usage

```text
USAGE
  devsweep [directory] [options]

OPTIONS
  -s, --stale <days>      Only match projects inactive for at least <days> days
  -t, --type <list>       Filter ecosystems: node,python,rust,java,dotnet,cache
  -m, --min-size <size>   Ignore artifacts smaller than <size> (e.g. 10MB, 500KB, 1GB)
  -d, --dry-run           Simulate cleanup without deleting any files from disk
  -l, --list              Print formatted table report and exit (non-interactive)
  -y, --yes               Auto-confirm deletion (requires --stale or --dry-run for safety)
      --max-depth <n>     Maximum directory scan depth (default: 12)
      --json              Output structured JSON scan/clean report
  -v, --version           Display CLI version
  -h, --help              Show help message
```

### Common Recipes

```bash
# 1. Interactive TUI in current directory
devsweep

# 2. Non-interactive table report of heavy (>50MB) directories
devsweep ~/code --min-size 50MB --list

# 3. Safe dry-run of projects untouched for 60+ days
devsweep ~/code --stale 60 --dry-run

# 4. Sweep only Rust & Python build caches older than 30 days
devsweep ~/code --type rust,python --stale 30

# 5. Export JSON report for custom scripts or dashboards
devsweep ~/code --json > disk-report.json
```

---

## 📦 Programmatic SDK

`devsweep` also exports a typed ESM API so you can embed artifact scanning into your own developer tools:

```ts
import { scanArtifacts, cleanArtifacts, formatBytes } from 'devsweep';

const report = await scanArtifacts({
  rootDir: '/Users/dev/projects',
  ecosystems: ['node', 'rust'],
  minStaleDays: 30,
});

console.log(`Found ${formatBytes(report.totalBytes)} across ${report.items.length} stale artifacts.`);

// Simulate cleanup safely
const result = await cleanArtifacts(report.items, { dryRun: true });
console.log(`Would reclaim ${formatBytes(result.reclaimedBytes)}`);
```

---

## 🧩 Architecture

```text
src/
├── types.ts      # Core TypeScript interfaces for rules, scan items, and reports
├── rules.ts      # 20+ context-aware ecosystem detection rules & marker validators
├── scanner.ts    # Bounded-concurrency directory walker, symlink-safe sizer & git/source activity estimator
├── cleaner.ts    # Root-jailed deletion engine with Windows retry support & dry-run mode
├── format.ts     # Byte formatting, size parser, activity tiers & Unicode impact bars
├── ui.ts         # Colored terminal badges, summary cards & aligned table renderer
├── run-cli.ts    # Argument parser, safety locks & interactive @clack/prompts workflow
├── cli.ts        # Binary entry point
└── index.ts      # Public programmatic SDK exports
```

---

## 🧪 Development

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Run Vitest unit & integration test suite
npm run build       # Bundle CLI + ESM SDK + .d.ts types via tsup
```

## 📄 License

[MIT](./LICENSE)

## Cleanup policy / 清理规则

--list and --yes conflict. Automatic mode skips ambiguous outputs (including dist, build, target and virtual environments) and incomplete scans. Review these interactively. A partial cleanup returns exit code 1 even with --json. Reported bytes are estimates. Rescan before calling cleanArtifacts with fresh scan results.
列表与自动清理参数互斥。自动模式会跳过需人工确认的目录和扫描不完整的项目。部分失败时 JSON 模式也返回 1。容量为估计值，调用清理接口前请重新扫描。
