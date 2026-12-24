import type { Dirent } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { getActivityTier } from './format.js';
import { ALL_ECOSYSTEMS, DEFAULT_RULES, indexRulesByDirName, matchArtifactRule } from './rules.js';
import type { ArtifactItem, Ecosystem, EcosystemSummary, ScanOptions, ScanResult } from './types.js';

const SYSTEM_IGNORED_DIRS = new Set([
  '.git',
  '.hg',
  '.svn',
  'site-packages',
  'dist-packages',
  '$RECYCLE.BIN',
  'System Volume Information',
  'Windows',
  'Program Files',
  'Program Files (x86)',
  'AppData',
  'Library',
  'proc',
  'sys',
  'dev',
]);

const MS_PER_DAY = 1000 * 60 * 60 * 24;

/**
 * Simple concurrency limiter to saturate SSD I/O without exhausting OS file descriptors.
 */
function createLimiter(concurrency: number) {
  let active = 0;
  const queue: Array<() => void> = [];

  const next = () => {
    active--;
    const wake = queue.shift();
    if (wake) wake();
  };

  return async function limit<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= concurrency) {
      await new Promise<void>((resolve) => queue.push(resolve));
    }
    active++;
    try {
      return await fn();
    } finally {
      next();
    }
  };
}

/**
 * Calculate total physical bytes inside a directory using `lstat`
 * (never follows symlinks, so pnpm symlinks or circular links are handled safely).
 */
export async function calculateDirectorySize(
  targetDir: string,
  limit = createLimiter(48),
  onSkipped = () => {},
): Promise<number> {
  let total = 0;

  async function walk(current: string): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await limit(() => readdir(current, { withFileTypes: true }));
    } catch {
      onSkipped();
      return;
    }

    const subdirs: string[] = [];
    const fileStatPromises: Array<Promise<void>> = [];

    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        subdirs.push(fullPath);
      } else if (entry.isFile()) {
        fileStatPromises.push(
          limit(async () => {
            try {
              const st = await lstat(fullPath);
              total += st.size;
            } catch {
              onSkipped();
            }
          }),
        );
      }
    }

    await Promise.all(fileStatPromises);
    if (subdirs.length > 0) {
      await Promise.all(subdirs.map((sub) => walk(sub)));
    }
  }

  await walk(targetDir);
  return total;
}

/**
 * Estimate when the parent project was last actively worked on by checking
 * sibling source/config files, `.git/index` / `.git/HEAD`, and common `src` folders,
 * explicitly ignoring generated artifact folders.
 */
async function estimateProjectLastActive(
  projectDir: string,
  entries: Dirent[],
  artifactDirNames: Set<string>,
  limit: <T>(fn: () => Promise<T>) => Promise<T>,
): Promise<number> {
  let latestMs = 0;

  const updateLatest = async (targetPath: string) => {
    try {
      const st = await limit(() => lstat(targetPath));
      if (st.mtimeMs > latestMs) {
        latestMs = st.mtimeMs;
      }
    } catch {
      // Ignore missing optional paths
    }
  };

  // Follow source directories to arbitrary depth, but never follow links.
  async function inspect(base: string, children: Dirent[]): Promise<void> {
    for (const entry of children) {
      if (entry.isSymbolicLink() || artifactDirNames.has(entry.name)) continue;
      const file = path.join(base, entry.name);
      if (entry.name === '.git') {
        await updateLatest(path.join(file, 'index'));
        await updateLatest(path.join(file, 'HEAD'));
        continue;
      }
      try {
        const st = await limit(() => lstat(file));
        latestMs = Math.max(latestMs, st.mtimeMs);
        if (Date.now() - latestMs < MS_PER_DAY) return;
        if (st.isDirectory()) {
          await inspect(file, await limit(() => readdir(file, { withFileTypes: true })));
          if (Date.now() - latestMs < MS_PER_DAY) return;
        }
      } catch {
        // Incomplete activity evidence must never qualify as stale.
        latestMs = Date.now();
        return;
      }
    }
  }
  await inspect(projectDir, entries);

  if (latestMs === 0) {
    await updateLatest(projectDir);
  }

  return latestMs || Date.now();
}

/**
 * Scan a root directory for developer build artifacts and stale dependencies.
 */
export async function scanArtifacts(options: ScanOptions): Promise<ScanResult> {
  const startTime = performance.now();
  const rootDir = path.resolve(options.rootDir);
  const maxDepth = options.maxDepth ?? 12;
  const minStaleDays = options.minStaleDays ?? 0;
  const minSizeBytes = options.minSizeBytes ?? 0;
  const rules = options.rules ?? DEFAULT_RULES;

  const ignoredDirs = new Set(SYSTEM_IGNORED_DIRS);
  for (const extra of options.excludeDirs ?? []) {
    ignoredDirs.add(extra);
  }

  const rulesByDirName = indexRulesByDirName(rules, options.ecosystems);
  const allKnownArtifactNames = new Set(rules.map((r) => r.dirName));
  const limit = createLimiter(48);

  let skippedDirs = 0;
  let scannedDirs = 0;
  let totalFoundBytes = 0;
  const rawItems: ArtifactItem[] = [];
  const projectActivityCache = new Map<string, Promise<number>>();
  const now = Date.now();

  async function traverse(currentDir: string, depth: number): Promise<void> {
    if (depth > maxDepth) {
      return;
    }

    let entries: Dirent[];
    try {
      entries = await limit(() => readdir(currentDir, { withFileTypes: true }));
    } catch {
      skippedDirs++;
      return;
    }

    scannedDirs++;
    options.onProgress?.({
      scannedDirs,
      foundCount: rawItems.length,
      totalBytes: totalFoundBytes,
      currentDir,
    });

    const siblingNames = new Set(entries.map((e) => e.name));
    const subdirsToTraverse: string[] = [];
    const matchedTasks: Array<Promise<void>> = [];

    const getProjectLastActive = (): Promise<number> => {
      let cached = projectActivityCache.get(currentDir);
      if (!cached) {
        cached = estimateProjectLastActive(currentDir, entries, allKnownArtifactNames, limit);
        projectActivityCache.set(currentDir, cached);
      }
      return cached;
    };

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) {
        continue;
      }

      if (ignoredDirs.has(entry.name)) {
        continue;
      }

      const fullPath = path.join(currentDir, entry.name);
      const matchedRule = await matchArtifactRule(entry.name, fullPath, siblingNames, rulesByDirName);

      if (matchedRule) {
        // Prune traversal: do NOT recurse inside matched artifacts (avoids nested node_modules)
        matchedTasks.push(
          (async () => {
            const st = await limit(() => lstat(fullPath)).catch(() => null);
            if (!st?.isDirectory()) {
              skippedDirs++;
              return;
            }
            let incomplete = false;
            const [sizeBytes, lastActiveMs] = await Promise.all([
              calculateDirectorySize(fullPath, limit, () => {
                incomplete = true;
              }),
              getProjectLastActive(),
            ]);

            if (incomplete) skippedDirs++;
            const ageDays = Math.max(0, Math.floor((now - lastActiveMs) / MS_PER_DAY));
            if (ageDays < minStaleDays || sizeBytes < minSizeBytes) {
              return;
            }

            totalFoundBytes += sizeBytes;
            const item: ArtifactItem = {
              identity: [st.dev, st.ino, st.birthtimeMs, st.ctimeMs].join(':'),
              reviewOnly:
                incomplete ||
                (entry.name === 'node_modules' && !siblingNames.has('package.json')) ||
                [
                  'dist',
                  'build',
                  'bin',
                  'obj',
                  'target',
                  '.venv',
                  'venv',
                  '.cache',
                  'coverage',
                ].includes(entry.name),
              path: fullPath,
              relativePath: path.relative(rootDir, fullPath) || entry.name,
              projectPath: currentDir,
              dirName: entry.name,
              rule: matchedRule,
              ecosystem: matchedRule.ecosystem,
              sizeBytes,
              lastActiveMs,
              ageDays,
              activityTier: getActivityTier(ageDays),
            };
            rawItems.push(item);

            options.onProgress?.({
              scannedDirs,
              foundCount: rawItems.length,
              totalBytes: totalFoundBytes,
              currentDir: fullPath,
            });
          })(),
        );
      } else if (!allKnownArtifactNames.has(entry.name) || entry.name !== 'node_modules') {
        // If an ecosystem filter excluded e.g. node_modules, still avoid descending into huge node_modules trees
        subdirsToTraverse.push(fullPath);
      }
    }

    await Promise.all([...matchedTasks, ...subdirsToTraverse.map((sub) => traverse(sub, depth + 1))]);
  }

  await traverse(rootDir, 0);

  // Sort largest first for immediate high-impact disk cleanup
  rawItems.sort((a, b) => b.sizeBytes - a.sizeBytes);

  const byEcosystem = Object.fromEntries(
    ALL_ECOSYSTEMS.map((eco) => [eco, { count: 0, bytes: 0 }]),
  ) as Record<Ecosystem, EcosystemSummary>;

  let finalTotalBytes = 0;
  for (const item of rawItems) {
    finalTotalBytes += item.sizeBytes;
    byEcosystem[item.ecosystem].count += 1;
    byEcosystem[item.ecosystem].bytes += item.sizeBytes;
  }

  return {
    rootDir,
    items: rawItems,
    totalBytes: finalTotalBytes,
    scannedDirs,
    skippedDirs,
    durationMs: Math.round(performance.now() - startTime),
    byEcosystem,
  };
}
