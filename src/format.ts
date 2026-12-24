import type { ActivityTier } from './types.js';

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/**
 * Format raw byte count into human-readable string (e.g., "1.42 GB", "320.5 MB").
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    UNITS.length - 1,
  );
  const value = bytes / 1024 ** exponent;
  const decimals = exponent === 0 ? 0 : exponent >= 3 ? 2 : 1;
  return `${value.toFixed(decimals)} ${UNITS[exponent]}`;
}

/**
 * Parse human-readable size strings like "50MB", "1.5gb", "500KB", or raw bytes "1024".
 */
export function parseSize(input: string): number {
  const trimmed = input.trim().toUpperCase();
  const match = /^(\d+(?:\.\d+)?)\s*(B|KB|K|MB|M|GB|G|TB|T)?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid size format "${input}". Expected values like 50MB, 1GB, or 500KB.`);
  }

  const amount = Number.parseFloat(match[1]!);
  const unit = match[2] ?? 'B';

  const multipliers: Record<string, number> = {
    B: 1,
    K: 1024,
    KB: 1024,
    M: 1024 ** 2,
    MB: 1024 ** 2,
    G: 1024 ** 3,
    GB: 1024 ** 3,
    T: 1024 ** 4,
    TB: 1024 ** 4,
  };

  return Math.round(amount * (multipliers[unit] ?? 1));
}

/**
 * Classify project inactivity duration into an intuitive safety tier.
 */
export function getActivityTier(ageDays: number): ActivityTier {
  if (ageDays < 7) return 'active';
  if (ageDays < 30) return 'warm';
  if (ageDays < 180) return 'stale';
  return 'ancient';
}

/**
 * Format age in days into concise relative text.
 */
export function formatAge(ageDays: number): string {
  if (ageDays <= 0) return 'today';
  if (ageDays === 1) return '1d ago';
  if (ageDays < 365) return `${ageDays}d ago`;
  const years = (ageDays / 365).toFixed(1);
  return `${years}y ago`;
}

/**
 * Render a proportional Unicode bar (e.g., "██████░░░░") for visual size comparison.
 */
export function renderSizeBar(bytes: number, maxBytes: number, width = 10): string {
  if (maxBytes <= 0 || bytes <= 0) {
    return '░'.repeat(width);
  }
  const ratio = Math.max(0, Math.min(1, bytes / maxBytes));
  const filled = Math.max(1, Math.round(ratio * width));
  return '█'.repeat(filled) + '░'.repeat(Math.max(0, width - filled));
}
