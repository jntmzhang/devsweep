import pc from 'picocolors';
import { formatAge, formatBytes, renderSizeBar } from './format.js';
import { ALL_ECOSYSTEMS, ECOSYSTEM_LABELS } from './rules.js';
import type { ActivityTier, ArtifactItem, Ecosystem, ScanResult } from './types.js';

export function formatEcosystemTag(ecosystem: Ecosystem): string {
  const padded = `[${ECOSYSTEM_LABELS[ecosystem]}]`.padEnd(10);
  switch (ecosystem) {
    case 'node':
      return pc.green(padded);
    case 'python':
      return pc.yellow(padded);
    case 'rust':
      return pc.red(padded);
    case 'java':
      return pc.magenta(padded);
    case 'dotnet':
      return pc.blue(padded);
    case 'cache':
      return pc.cyan(padded);
  }
}

export function formatActivityBadge(ageDays: number, tier: ActivityTier): string {
  const ageText = formatAge(ageDays);
  switch (tier) {
    case 'active':
      return pc.red(`active (${ageText})`);
    case 'warm':
      return pc.yellow(`warm (${ageText})`);
    case 'stale':
      return pc.green(`stale (${ageText})`);
    case 'ancient':
      return pc.cyan(`dormant (${ageText})`);
  }
}

export function renderSummaryCard(result: ScanResult): string {
  const lines: string[] = [];

  lines.push(
    `${pc.bold('Reclaimable Space:')} ${pc.bold(pc.green(formatBytes(result.totalBytes)))} across ${pc.bold(String(result.items.length))} directories`,
  );
  lines.push(
    `${pc.dim(`Scanned ${result.scannedDirs.toLocaleString()} directories in ${result.durationMs}ms`)}`,
  );

  const activeBreakdown = ALL_ECOSYSTEMS.filter((eco) => result.byEcosystem[eco].count > 0).map(
    (eco) => {
      const stat = result.byEcosystem[eco];
      return `${formatEcosystemTag(eco).trim()} ${pc.bold(formatBytes(stat.bytes))} ${pc.dim(`(${stat.count})`)}`;
    },
  );

  if (activeBreakdown.length > 0) {
    lines.push('');
    lines.push(activeBreakdown.join('  •  '));
  }

  const staleItems = result.items.filter((i) => i.ageDays >= 30);
  if (staleItems.length > 0) {
    const staleBytes = staleItems.reduce((acc, item) => acc + item.sizeBytes, 0);
    lines.push(
      `${pc.green('Tip:')} ${staleItems.length} items (${pc.bold(formatBytes(staleBytes))}) belong to projects untouched for 30+ days.`,
    );
  }

  return lines.join('\n');
}

export function renderArtifactTable(items: readonly ArtifactItem[], maxRows = 50): string {
  if (items.length === 0) {
    return pc.dim('No matching build artifacts or dependency directories found.');
  }

  const maxBytes = items[0]?.sizeBytes ?? 0;
  const header = [
    pc.dim('IMPACT'.padEnd(10)),
    pc.dim('SIZE'.padStart(10)),
    ' ',
    pc.dim('ECOSYSTEM'.padEnd(10)),
    pc.dim('ACTIVITY'.padEnd(18)),
    pc.dim('PATH'),
  ].join(' ');

  const rows = items.slice(0, maxRows).map((item) => {
    const bar = pc.cyan(renderSizeBar(item.sizeBytes, maxBytes, 10));
    const size = pc.bold(formatBytes(item.sizeBytes).padStart(10));
    const eco = formatEcosystemTag(item.ecosystem);
    const plainActivity = `${item.activityTier === 'ancient' ? 'dormant' : item.activityTier} (${formatAge(item.ageDays)})`;
    const activityPadding = ' '.repeat(Math.max(0, 18 - plainActivity.length));
    const activity = formatActivityBadge(item.ageDays, item.activityTier) + activityPadding;
    const displayPath = (item.reviewOnly ? '[review] ' : '') + item.relativePath.replace(/\\/g, '/');

    return `${bar} ${size}  ${eco} ${activity} ${displayPath}`;
  });

  if (items.length > maxRows) {
    rows.push(pc.dim(`... and ${items.length - maxRows} more smaller directories`));
  }

  return [header, pc.dim('─'.repeat(78)), ...rows].join('\n');
}

export function formatPromptOption(
  item: ArtifactItem,
  maxBytes: number,
): { value: ArtifactItem; label: string; hint: string } {
  const bar = pc.cyan(renderSizeBar(item.sizeBytes, maxBytes, 8));
  const size = pc.bold(formatBytes(item.sizeBytes).padStart(9));
  const eco = formatEcosystemTag(item.ecosystem);
  const displayPath = (item.reviewOnly ? '[review] ' : '') + item.relativePath.replace(/\\/g, '/');
  const tierHint =
    item.activityTier === 'active'
      ? `active: ${formatAge(item.ageDays)} (in use recently)`
      : `${item.activityTier}: ${formatAge(item.ageDays)}`;

  return {
    value: item,
    label: `${bar} ${size} ${eco} ${displayPath}`,
    hint: tierHint,
  };
}

export function renderHelpText(version: string): string {
  return `
${pc.bold(pc.cyan('devsweep'))} ${pc.dim(`v${version}`)} — Context-aware disk space cleaner for developers

${pc.bold('USAGE')}
  ${pc.cyan('devsweep')} [directory] [options]

${pc.bold('OPTIONS')}
  ${pc.yellow('-s, --stale <days>')}      Only match projects inactive for at least <days> days
  ${pc.yellow('-t, --type <list>')}       Filter ecosystems: node,python,rust,java,dotnet,cache
  ${pc.yellow('-m, --min-size <size>')}   Ignore artifacts smaller than <size> (e.g. 10MB, 500KB, 1GB)
  ${pc.yellow('-d, --dry-run')}           Simulate cleanup without deleting any files from disk
  ${pc.yellow('-l, --list')}              Print formatted table report and exit (non-interactive)
  ${pc.yellow('-y, --yes')}               Auto-confirm deletion (requires --stale or --dry-run for safety)
  ${pc.yellow('    --max-depth <n>')}     Maximum directory scan depth (default: 12)
  ${pc.yellow('    --json')}              Output structured JSON scan/clean report
  ${pc.yellow('-v, --version')}           Display CLI version
  ${pc.yellow('-h, --help')}              Show this help message

${pc.bold('EXAMPLES')}
  ${pc.dim('# Launch interactive TUI cleaner in current workspace')}
  $ devsweep

  ${pc.dim('# Preview artifacts larger than 50MB in ~/projects without deleting')}
  $ devsweep ~/projects --min-size 50MB --list

  ${pc.dim('# Safely dry-run cleaning projects untouched for 30+ days')}
  $ devsweep ~/code --stale 30 --dry-run

  ${pc.dim('# Scan only Rust and Node build caches')}
  $ devsweep --type rust,node
`.trimStart();
}
