export type Ecosystem = 'node' | 'python' | 'rust' | 'java' | 'dotnet' | 'cache';

export type ActivityTier = 'active' | 'warm' | 'stale' | 'ancient';

export interface ArtifactRule {
  /** Unique rule identifier */
  id: string;
  /** Target directory name to match */
  dirName: string;
  /** Ecosystem category */
  ecosystem: Ecosystem;
  /** Short human-readable label */
  label: string;
  /** Description of what this directory stores */
  description: string;
  /**
   * Optional list of sibling filenames (at least one must exist in parent directory)
   * to prevent false positives on generic names like `target`, `dist`, or `build`.
   */
  siblingMarkers?: string[];
  /**
   * Optional list of file extensions in parent directory (e.g., `.csproj`)
   * where at least one matching sibling file confirms the rule.
   */
  siblingExtensions?: string[];
  /**
   * Optional files inside the directory itself (e.g., `pyvenv.cfg` inside `venv`)
   * that alternatively confirm the directory is a generated artifact.
   */
  childMarkers?: string[];
}

export interface ArtifactItem {
  identity?: string;
  reviewOnly?: boolean;
  /** Absolute path to the artifact directory */
  path: string;
  /** Path relative to the scan root */
  relativePath: string;
  /** Absolute path to the parent project directory */
  projectPath: string;
  /** Directory basename (e.g. `node_modules`, `target`) */
  dirName: string;
  /** Matched detection rule */
  rule: ArtifactRule;
  /** Ecosystem category */
  ecosystem: Ecosystem;
  /** Total disk size in bytes */
  sizeBytes: number;
  /** Timestamp (ms) of the parent project's most recent source activity */
  lastActiveMs: number;
  /** Whole days since parent project was last modified */
  ageDays: number;
  /** Activity classification based on ageDays */
  activityTier: ActivityTier;
}

export interface ScanProgress {
  scannedDirs: number;
  foundCount: number;
  totalBytes: number;
  currentDir: string;
}

export interface ScanOptions {
  /** Root directory to scan */
  rootDir: string;
  /** Filter by specific ecosystems */
  ecosystems?: Ecosystem[];
  /** Only return items from projects inactive for at least N days */
  minStaleDays?: number;
  /** Only return items at least this large in bytes */
  minSizeBytes?: number;
  /** Maximum directory traversal depth (default: 12) */
  maxDepth?: number;
  /** Extra directory names to skip completely */
  excludeDirs?: string[];
  /** Optional custom rules (defaults to DEFAULT_RULES) */
  rules?: ArtifactRule[];
  /** Live progress callback */
  onProgress?: (progress: ScanProgress) => void;
}

export interface EcosystemSummary {
  count: number;
  bytes: number;
}

export interface ScanResult {
  skippedDirs: number;
  rootDir: string;
  items: ArtifactItem[];
  totalBytes: number;
  scannedDirs: number;
  durationMs: number;
  byEcosystem: Record<Ecosystem, EcosystemSummary>;
}

export interface CleanOptions {
  automatic?: boolean;
  /** Preview mode: calculates reclaimable bytes without deleting anything */
  dryRun?: boolean;
  /** Optional scan root boundary check for extra safety */
  rootDir?: string;
  /** Callback invoked after each item is processed */
  onItemCleaned?: (item: ArtifactItem, index: number, total: number) => void;
}

export interface CleanFailure {
  item: ArtifactItem;
  error: string;
}

export interface CleanResult {
  deleted: ArtifactItem[];
  failed: CleanFailure[];
  reclaimedBytes: number;
  dryRun: boolean;
  durationMs: number;
}
