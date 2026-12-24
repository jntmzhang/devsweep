import { stat } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import * as p from '@clack/prompts';
import pc from 'picocolors';
import { cleanArtifacts } from './cleaner.js';
import { formatBytes, parseSize } from './format.js';
import { ALL_ECOSYSTEMS } from './rules.js';
import { scanArtifacts } from './scanner.js';
import type { ArtifactItem, Ecosystem } from './types.js';
import { formatPromptOption, renderArtifactTable, renderHelpText, renderSummaryCard } from './ui.js';

export const VERSION = '0.1.0';

function parseEcosystemFilter(raw: string): Ecosystem[] {
  const parts = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const valid = new Set<string>(ALL_ECOSYSTEMS);
  const result: Ecosystem[] = [];

  for (const part of parts) {
    if (!valid.has(part)) {
      throw new Error(`Unknown ecosystem "${part}". Supported types: ${ALL_ECOSYSTEMS.join(', ')}`);
    }
    result.push(part as Ecosystem);
  }
  return result;
}

export async function runCli(argv = process.argv.slice(2)): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        stale: { type: 'string', short: 's' },
        type: { type: 'string', short: 't' },
        'min-size': { type: 'string', short: 'm' },
        'dry-run': { type: 'boolean', short: 'd', default: false },
        list: { type: 'boolean', short: 'l', default: false },
        yes: { type: 'boolean', short: 'y', default: false },
        'max-depth': { type: 'string' },
        json: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(pc.red(`Error: ${msg}`));
    console.error(`Run ${pc.cyan('devsweep --help')} for usage information.`);
    return 1;
  }

  const { values, positionals } = parsed;

  if (values.version) {
    console.log(VERSION);
    return 0;
  }

  if (values.help) {
    console.log(renderHelpText(VERSION));
    return 0;
  }

  const targetDir = path.resolve(positionals[0] ?? process.cwd());
  try {
    const st = await stat(targetDir);
    if (!st.isDirectory()) {
      console.error(pc.red(`Error: "${targetDir}" is not a directory.`));
      return 1;
    }
  } catch {
    console.error(pc.red(`Error: Directory "${targetDir}" does not exist.`));
    return 1;
  }

  let minStaleDays = 0;
  if (values.stale !== undefined) {
    minStaleDays = Number.parseInt(values.stale, 10);
    if (!/^\d+$/.test(values.stale) || !Number.isSafeInteger(minStaleDays) || minStaleDays < 0) {
      console.error(pc.red(`Error: --stale must be a non-negative integer.`));
      return 1;
    }
  }

  let minSizeBytes = 0;
  if (values['min-size'] !== undefined) {
    try {
      minSizeBytes = parseSize(values['min-size']);
    } catch (err) {
      console.error(pc.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
      return 1;
    }
  }

  let ecosystems: Ecosystem[] | undefined;
  if (values.type !== undefined) {
    try {
      ecosystems = parseEcosystemFilter(values.type);
    } catch (err) {
      console.error(pc.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
      return 1;
    }
  }

  let maxDepth = 12;
  if (values['max-depth'] !== undefined) {
    maxDepth = Number.parseInt(values['max-depth'], 10);
    if (!/^\d+$/.test(values['max-depth']) || !Number.isSafeInteger(maxDepth) || maxDepth < 1) {
      console.error(pc.red(`Error: --max-depth must be a positive integer.`));
      return 1;
    }
  }

  const dryRun = Boolean(values['dry-run']);
  const jsonOutput = Boolean(values.json);
  const autoYes = Boolean(values.yes);
  const listOnly = Boolean(values.list) || (!process.stdout.isTTY && !autoYes && !jsonOutput);

  if (values.list && autoYes) {
    console.error('Conflicting options: --list and --yes');
    return 1;
  }
  if (autoYes && minStaleDays <= 0 && !dryRun) {
    console.error(
      pc.red(
        'Safety Guard: --yes requires either --stale <days> (e.g. --stale 30) or --dry-run to prevent accidental deletion of active projects.',
      ),
    );
    return 1;
  }

  if (jsonOutput || listOnly || autoYes) {
    const result = await scanArtifacts({
      rootDir: targetDir,
      ecosystems,
      minStaleDays,
      minSizeBytes,
      maxDepth,
    });

    if (result.skippedDirs) console.error('Skipped or incomplete directories:', result.skippedDirs);
    if (autoYes) {
      const cleanRes = await cleanArtifacts(result.items, {
        automatic: true,
        dryRun,
        rootDir: targetDir,
      });

      if (jsonOutput) {
        console.log(JSON.stringify({ scan: result, clean: cleanRes }, null, 2));
      } else {
        const prefix = dryRun ? pc.yellow('[DRY RUN]') : pc.green('Cleaned');
        console.log(
          `${prefix} ${cleanRes.deleted.length} directories (${pc.bold(formatBytes(cleanRes.reclaimedBytes))}) in ${cleanRes.durationMs}ms.`,
        );
        if (cleanRes.failed.length > 0) {
          console.error(
            pc.red(`Skipped or failed to clean ${cleanRes.failed.length} items. Use --list for review.`),
          );
          return 1;
        }
      }
      return cleanRes.failed.length ? 1 : 0;
    }

    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
      return 0;
    }

    console.log(`\n${pc.bold(pc.cyan('devsweep'))} ${pc.dim(`v${VERSION}`)} • ${pc.dim(targetDir)}\n`);
    console.log(renderSummaryCard(result));
    console.log('');
    console.log(renderArtifactTable(result.items));
    console.log('');
    return 0;
  }

  console.log('');
  const badge = dryRun ? pc.bgYellow(pc.black(' DRY RUN ')) + ' ' : '';
  p.intro(
    `${badge}${pc.bgCyan(pc.black(' devsweep '))} ${pc.dim(`v${VERSION}`)} • ${pc.dim(targetDir)}`,
  );

  const scanSpinner = p.spinner();
  scanSpinner.start('Scanning workspace for build artifacts & dependencies...');

  let lastTick = 0;
  const result = await scanArtifacts({
    rootDir: targetDir,
    ecosystems,
    minStaleDays,
    minSizeBytes,
    maxDepth,
    onProgress: (prog) => {
      const now = Date.now();
      if (now - lastTick > 75) {
        lastTick = now;
        scanSpinner.message(
          `Scanning... ${prog.scannedDirs} dirs | Found ${prog.foundCount} (${formatBytes(prog.totalBytes)})`,
        );
      }
    },
  });

  scanSpinner.stop(
    `Scan complete in ${result.durationMs}ms — found ${pc.bold(String(result.items.length))} artifact directories (${pc.bold(pc.green(formatBytes(result.totalBytes)))})`,
  );

  if (result.skippedDirs) p.log.warn('Skipped or incomplete directories: ' + result.skippedDirs);
  if (result.items.length === 0) {
    p.outro(pc.green('Your workspace is already squeaky clean!'));
    return 0;
  }

  p.note(renderSummaryCard(result), 'Workspace Overview');

  const staleItems = result.items.filter((i) => !i.reviewOnly && i.ageDays >= 30);
  const staleBytes = staleItems.reduce((sum, item) => sum + item.sizeBytes, 0);

  let selectedItems: ArtifactItem[] = [];

  if (staleItems.length > 0 && staleItems.length < result.items.length) {
    const mode = await p.select({
      message: 'How would you like to select artifacts to clean?',
      options: [
        {
          value: 'manual-stale',
          label: 'Interactive checklist (stale 30d+ items pre-selected)',
          hint: `${staleItems.length} pre-checked (${formatBytes(staleBytes)})`,
        },
        {
          value: 'quick-stale',
          label: 'Quick sweep all stale projects (30+ days inactive)',
          hint: `Reclaim ${formatBytes(staleBytes)} safely`,
        },
        {
          value: 'manual-empty',
          label: 'Interactive checklist (start with nothing selected)',
        },
        {
          value: 'report',
          label: 'Print full table report and exit without deleting',
        },
      ],
    });

    if (p.isCancel(mode)) {
      p.cancel('Cleanup cancelled. No files were modified.');
      return 0;
    }

    if (mode === 'report') {
      console.log('\n' + renderArtifactTable(result.items) + '\n');
      p.outro('Exited report view. No files were modified.');
      return 0;
    }

    if (mode === 'quick-stale') {
      selectedItems = staleItems;
    } else {
      const maxBytes = result.items[0]?.sizeBytes ?? 0;
      const picked = await p.multiselect({
        message: 'Select directories to clean (Space to toggle, Enter to confirm):',
        options: result.items.map((item) => formatPromptOption(item, maxBytes)),
        initialValues: mode === 'manual-stale' ? staleItems : [],
        required: false,
      });

      if (p.isCancel(picked)) {
        p.cancel('Cleanup cancelled. No files were modified.');
        return 0;
      }
      selectedItems = picked as ArtifactItem[];
    }
  } else {
    const maxBytes = result.items[0]?.sizeBytes ?? 0;
    const picked = await p.multiselect({
      message: 'Select directories to clean (Space to toggle, Enter to confirm):',
      options: result.items.map((item) => formatPromptOption(item, maxBytes)),
      initialValues: staleItems,
      required: false,
    });

    if (p.isCancel(picked)) {
      p.cancel('Cleanup cancelled. No files were modified.');
      return 0;
    }
    selectedItems = picked as ArtifactItem[];
  }

  if (selectedItems.length === 0) {
    p.outro('Nothing selected. No files were modified.');
    return 0;
  }

  const selectedBytes = selectedItems.reduce((sum, item) => sum + item.sizeBytes, 0);
  const activeSelectedCount = selectedItems.filter((i) => i.activityTier === 'active').length;

  if (activeSelectedCount > 0) {
    p.log.warn(
      pc.yellow(
        `Heads up: ${activeSelectedCount} selected director${activeSelectedCount === 1 ? 'y belongs' : 'ies belong'} to actively modified projects (< 7 days old).`,
      ),
    );
  }

  const confirmMsg = dryRun
    ? `[DRY RUN] Simulate deleting ${selectedItems.length} directories (${formatBytes(selectedBytes)})?`
    : `Permanently delete ${selectedItems.length} directories with estimated savings of ${pc.bold(pc.green(formatBytes(selectedBytes)))}?`;

  const confirmed = await p.confirm({
    message: confirmMsg,
    initialValue: dryRun,
  });

  if (p.isCancel(confirmed) || !confirmed) {
    p.cancel('Cleanup cancelled. No files were modified.');
    return 0;
  }

  const cleanSpinner = p.spinner();
  cleanSpinner.start(dryRun ? 'Simulating cleanup...' : 'Removing selected artifacts...');

  const cleanRes = await cleanArtifacts(selectedItems, {
    dryRun,
    rootDir: targetDir,
    onItemCleaned: (item, idx, total) => {
      cleanSpinner.message(
        `${dryRun ? 'Simulating' : 'Cleaning'} (${idx}/${total}): ${item.relativePath}`,
      );
    },
  });

  cleanSpinner.stop(
    dryRun
      ? `Dry run finished in ${cleanRes.durationMs}ms.`
      : `Cleaned ${cleanRes.deleted.length} directories in ${cleanRes.durationMs}ms!`,
  );

  if (cleanRes.failed.length > 0) {
    for (const fail of cleanRes.failed) {
      p.log.error(`Failed to delete ${fail.item.relativePath}: ${fail.error}`);
    }
  }

  const summaryVerb = dryRun ? 'Would reclaim' : 'Estimated savings';
  p.outro(`✨ ${summaryVerb} ${pc.bold(pc.green(formatBytes(cleanRes.reclaimedBytes)))} of disk space!`);

  return cleanRes.failed.length > 0 ? 1 : 0;
}
