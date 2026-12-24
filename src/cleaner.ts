import { rm } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_RULES } from './rules.js';
import type { ArtifactItem, CleanFailure, CleanOptions, CleanResult } from './types.js';

const KNOWN_ARTIFACT_NAMES = new Set(DEFAULT_RULES.map((r) => r.dirName));

/**
 * Verify a target path is safe to delete:
 * 1. Must be an absolute, non-root path
 * 2. If `rootDir` is provided, must reside strictly inside `rootDir`
 * 3. Basename must match the item's declared artifact directory name
 */
export function assertSafeArtifactPath(item: ArtifactItem, rootDir?: string): void {
  const resolved = path.resolve(item.path);
  const parsed = path.parse(resolved);

  if (resolved === parsed.root) {
    throw new Error(`Refusing to delete filesystem root: ${resolved}`);
  }

  const base = path.basename(resolved);
  if (base !== item.dirName || (!KNOWN_ARTIFACT_NAMES.has(base) && !item.rule?.dirName)) {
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

      if (!dryRun) {
        await rm(item.path, {
          recursive: true,
          force: true,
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
