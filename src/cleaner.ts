import { rm, realpath, lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_RULES, matchArtifactRule } from './rules.js';
import type { ArtifactItem, CleanFailure, CleanOptions, CleanResult } from './types.js';

/**
 * Verify a target path is safe to delete:
 * 1. Must be an absolute, non-root path
 * 2. If `rootDir` is provided, must reside strictly inside `rootDir`
 * 3. Basename must match the item's declared artifact directory name
 */
export function assertSafeArtifactPath(item: ArtifactItem, rootDir?: string): void {
  if (!path.isAbsolute(item.path)) throw new Error('Absolute path required');
  const resolved = path.resolve(item.path);
  const parsed = path.parse(resolved);

  if (resolved === parsed.root) {
    throw new Error(`Refusing to delete filesystem root: ${resolved}`);
  }

  const base = path.basename(resolved);
  if (
    base !== item.dirName ||
    item.rule?.dirName !== base ||
    path.dirname(resolved) !== item.projectPath
  ) {
    throw new Error(`Safety check failed for unexpected directory basename: ${resolved}`);
  }

  if (rootDir) {
    const resolvedRoot = path.resolve(rootDir);
    const rel = path.relative(resolvedRoot, resolved);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Refusing to delete path outside scan root (${resolvedRoot}): ${resolved}`);
    }
  }
}

/**
 * Delete (or dry-run simulate deleting) a list of selected artifact directories.
 */
export async function cleanArtifacts(
  items: readonly ArtifactItem[],
  options: CleanOptions = {},
): Promise<CleanResult> {
  const startTime = performance.now();
  const dryRun = Boolean(options.dryRun);
  const deleted: ArtifactItem[] = [];
  const failed: CleanFailure[] = [];
  let reclaimedBytes = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    try {
      assertSafeArtifactPath(item, options.rootDir);

      if (options.automatic && item.reviewOnly) throw new Error('Manual review required');
      const st = await lstat(item.path);
      const actual = await realpath(item.path);
      if (
        !st.isDirectory() ||
        !item.identity ||
        item.identity !== [st.dev, st.ino, st.birthtimeMs, st.ctimeMs].join(':')
      ) {
        throw new Error('Directory changed since scan. Rescan before cleaning.');
      }
      if (options.rootDir) {
        const expected = path.resolve(await realpath(options.rootDir), item.relativePath);
        if (
          path.relative(expected, actual) ||
          path.relative(options.rootDir, item.path) !== item.relativePath
        ) {
          throw new Error('Directory no longer matches scan root');
        }
      }
      const rule = DEFAULT_RULES.find((r) => r.id === item.rule.id) ?? item.rule;
      if (
        rule.dirName !== item.dirName ||
        !(await matchArtifactRule(
          item.dirName,
          item.path,
          new Set(await readdir(item.projectPath)),
          new Map([[item.dirName, [rule]]]),
        ))
      ) {
        throw new Error('Project markers changed since scan');
      }
      if (!dryRun) {
        await rm(item.path, {
          recursive: true,
          force: false,
          maxRetries: 3,
          retryDelay: 120,
        });
      }

      deleted.push(item);
      reclaimedBytes += item.sizeBytes;
      options.onItemCleaned?.(item, i + 1, items.length);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failed.push({ item, error: message });
    }
  }

  return {
    deleted,
    failed,
    reclaimedBytes,
    dryRun,
    durationMs: Math.round(performance.now() - startTime),
  };
}
