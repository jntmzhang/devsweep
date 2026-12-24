import { access, mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertSafeArtifactPath,
  cleanArtifacts,
  formatBytes,
  getActivityTier,
  parseSize,
  renderSizeBar,
  scanArtifacts,
} from '../src/index.js';
import { runCli } from '../src/run-cli.js';

async function exists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

describe('formatting utilities', () => {
  it('formats byte sizes accurately', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024 * 10)).toBe('10.0 KB');
    expect(formatBytes(1024 * 1024 * 25.5)).toBe('25.5 MB');
    expect(formatBytes(1024 ** 3 * 1.42)).toBe('1.42 GB');
  });

  it('parses human-readable size thresholds', () => {
    expect(parseSize('500KB')).toBe(500 * 1024);
    expect(parseSize('10 mb')).toBe(10 * 1024 * 1024);
    expect(parseSize('1.5GB')).toBe(Math.round(1.5 * 1024 ** 3));
    expect(() => parseSize('invalid')).toThrow();
  });

  it('classifies activity tiers and renders size bars', () => {
    expect(getActivityTier(2)).toBe('active');
    expect(getActivityTier(14)).toBe('warm');
    expect(getActivityTier(45)).toBe('stale');
    expect(getActivityTier(240)).toBe('ancient');
    expect(renderSizeBar(50, 100, 10)).toBe('█████░░░░░');
  });
});

describe('context-aware multi-ecosystem scanner & cleaner', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'devsweep-test-'));
  });

  afterEach(async () => {
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('detects real build artifacts across ecosystems while ignoring plain user folders with generic names', async () => {
    // 1. Node project with nested node_modules (nested must be pruned, not double-counted)
    const nodeProj = path.join(tempRoot, 'web-app');
    await mkdir(path.join(nodeProj, 'node_modules', 'pkg-a', 'node_modules', 'pkg-b'), {
      recursive: true,
    });
    await mkdir(path.join(nodeProj, 'dist'), { recursive: true });
    await writeFile(path.join(nodeProj, 'package.json'), '{"name":"web-app"}');
    await writeFile(
      path.join(nodeProj, 'node_modules', 'pkg-a', 'index.js'),
      'x'.repeat(4096),
    );
    await writeFile(path.join(nodeProj, 'dist', 'bundle.js'), 'y'.repeat(2048));

    // 2. Rust project (`target` WITH sibling `Cargo.toml`)
    const rustProj = path.join(tempRoot, 'rust-cli');
    await mkdir(path.join(rustProj, 'target', 'debug'), { recursive: true });
    await writeFile(path.join(rustProj, 'Cargo.toml'), '[package]\nname = "rust-cli"');
    await writeFile(path.join(rustProj, 'target', 'debug', 'app.exe'), 'r'.repeat(8192));

    // 3. Normal user folder containing a subfolder named `target` and `dist` WITHOUT project markers
    const plainDocs = path.join(tempRoot, 'marketing-docs');
    await mkdir(path.join(plainDocs, 'target'), { recursive: true });
    await mkdir(path.join(plainDocs, 'dist'), { recursive: true });
    await writeFile(path.join(plainDocs, 'target', 'q4-goals.md'), 'important human notes!');
    await writeFile(path.join(plainDocs, 'dist', 'regional.md'), 'do not delete!');

    // 4. Python project with venv confirmed by pyvenv.cfg
    const pyProj = path.join(tempRoot, 'ml-service');
    await mkdir(path.join(pyProj, 'venv', 'lib'), { recursive: true });
    await writeFile(path.join(pyProj, 'venv', 'pyvenv.cfg'), 'home = /usr/bin');
    await writeFile(path.join(pyProj, 'venv', 'lib', 'site.py'), 'p'.repeat(3072));

    const result = await scanArtifacts({ rootDir: tempRoot });
    const foundPaths = result.items.map((i) => i.relativePath.replace(/\\/g, '/'));

    expect(foundPaths).toContain('web-app/node_modules');
    expect(foundPaths).toContain('web-app/dist');
    expect(foundPaths).toContain('rust-cli/target');
    expect(foundPaths).toContain('ml-service/venv');

    // Nested node_modules must NOT appear separately
    expect(foundPaths).not.toContain('web-app/node_modules/pkg-a/node_modules');

    // Plain user directories named target/dist without markers must NOT be flagged!
    expect(foundPaths).not.toContain('marketing-docs/target');
    expect(foundPaths).not.toContain('marketing-docs/dist');

    // Sorted descending by size (rust target 8192 > node_modules 4096 > python venv 3072 > dist 2048)
    expect(result.items[0]?.ecosystem).toBe('rust');
    expect(result.byEcosystem.node.count).toBe(2);
    expect(result.byEcosystem.rust.count).toBe(1);
    expect(result.byEcosystem.python.count).toBe(1);
  });

  it('accurately filters stale projects based on source file modification timestamps', async () => {
    const staleProj = path.join(tempRoot, 'old-prototype');
    await mkdir(path.join(staleProj, 'node_modules'), { recursive: true });
    const pkgFile = path.join(staleProj, 'package.json');
    await writeFile(pkgFile, '{"name":"old"}');
    await writeFile(path.join(staleProj, 'node_modules', 'dep.js'), 'a'.repeat(1024));

    // Backdate package.json and project dir to 90 days ago
    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    await utimes(pkgFile, ninetyDaysAgo, ninetyDaysAgo);
    await utimes(staleProj, ninetyDaysAgo, ninetyDaysAgo);

    const activeProj = path.join(tempRoot, 'current-work');
    await mkdir(path.join(activeProj, 'node_modules'), { recursive: true });
    await writeFile(path.join(activeProj, 'package.json'), '{"name":"current"}');
    await writeFile(path.join(activeProj, 'node_modules', 'dep.js'), 'b'.repeat(1024));

    const staleOnly = await scanArtifacts({
      rootDir: tempRoot,
      minStaleDays: 30,
    });

    expect(staleOnly.items).toHaveLength(1);
    expect(staleOnly.items[0]?.relativePath.replace(/\\/g, '/')).toBe(
      'old-prototype/node_modules',
    );
    expect(staleOnly.items[0]?.activityTier).toBe('stale');
    expect(staleOnly.items[0]?.ageDays).toBeGreaterThanOrEqual(89);
  });

  it('supports safe dry-run and real cleanup while enforcing root boundary guards', async () => {
    const proj = path.join(tempRoot, 'demo-app');
    const nmPath = path.join(proj, 'node_modules');
    await mkdir(nmPath, { recursive: true });
    await writeFile(path.join(proj, 'package.json'), '{}');
    await writeFile(path.join(nmPath, 'lib.js'), 'hello world');

    const scan = await scanArtifacts({ rootDir: tempRoot });
    expect(scan.items).toHaveLength(1);

    // Dry run should NOT remove files
    const dryRes = await cleanArtifacts(scan.items, { dryRun: true, rootDir: tempRoot });
    expect(dryRes.dryRun).toBe(true);
    expect(dryRes.deleted).toHaveLength(1);
    expect(await exists(nmPath)).toBe(true);

    // Real cleanup should remove artifact directory while keeping package.json intact
    const realRes = await cleanArtifacts(scan.items, { dryRun: false, rootDir: tempRoot });
    expect(realRes.deleted).toHaveLength(1);
    expect(await exists(nmPath)).toBe(false);
    expect(await exists(path.join(proj, 'package.json'))).toBe(true);

    // Boundary safety guard should reject paths outside rootDir
    const item = scan.items[0]!;
    expect(() =>
      assertSafeArtifactPath(item, path.join(tempRoot, 'other-subfolder')),
    ).toThrow(/outside scan root/);
  });

  it('enforces CLI safety guard when --yes is passed without --stale or --dry-run', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exitCode = await runCli([tempRoot, '--yes']);
    expect(exitCode).toBe(1);
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('Safety Guard'));
    errSpy.mockRestore();
  });
});
