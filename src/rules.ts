import { access } from 'node:fs/promises';
import path from 'node:path';
import type { ArtifactRule, Ecosystem } from './types.js';

export const ALL_ECOSYSTEMS: readonly Ecosystem[] = [
  'node',
  'python',
  'rust',
  'java',
  'dotnet',
  'cache',
] as const;

export const ECOSYSTEM_LABELS: Record<Ecosystem, string> = {
  node: 'Node.js',
  python: 'Python',
  rust: 'Rust',
  java: 'Java/JVM',
  dotnet: '.NET',
  cache: 'Cache',
};

/**
 * Context-aware detection rules across major developer ecosystems.
 * Generic folder names (`target`, `dist`, `build`, `bin`, `obj`, `venv`) require
 * project markers so user source directories are never mistaken for build output.
 */
export const DEFAULT_RULES: readonly ArtifactRule[] = [
  // Node.js & Frontend
  {
    id: 'node-modules',
    dirName: 'node_modules',
    ecosystem: 'node',
    label: 'Node Dependencies',
    description: 'npm / pnpm / yarn installed packages',
  },
  {
    id: 'nextjs-cache',
    dirName: '.next',
    ecosystem: 'node',
    label: 'Next.js Build',
    description: 'Next.js build and incremental compilation cache',
    siblingMarkers: ['package.json'],
  },
  {
    id: 'nuxt-cache',
    dirName: '.nuxt',
    ecosystem: 'node',
    label: 'Nuxt Build',
    description: 'Nuxt generated build directory',
    siblingMarkers: ['package.json'],
  },
  {
    id: 'turbo-cache',
    dirName: '.turbo',
    ecosystem: 'node',
    label: 'Turborepo Cache',
    description: 'Turborepo local task cache',
    siblingMarkers: ['package.json', 'turbo.json'],
  },
  {
    id: 'svelte-kit',
    dirName: '.svelte-kit',
    ecosystem: 'node',
    label: 'SvelteKit Output',
    description: 'SvelteKit generated files and cache',
    siblingMarkers: ['package.json'],
  },
  {
    id: 'parcel-cache',
    dirName: '.parcel-cache',
    ecosystem: 'node',
    label: 'Parcel Cache',
    description: 'Parcel bundler cache',
    siblingMarkers: ['package.json'],
  },
  {
    id: 'angular-cache',
    dirName: '.angular',
    ecosystem: 'node',
    label: 'Angular Cache',
    description: 'Angular CLI build cache',
    siblingMarkers: ['angular.json', 'package.json'],
  },
  {
    id: 'vite-cache',
    dirName: '.vite',
    ecosystem: 'node',
    label: 'Vite Cache',
    description: 'Vite pre-bundled dependency cache',
    siblingMarkers: ['package.json'],
  },
  {
    id: 'node-dist',
    dirName: 'dist',
    ecosystem: 'node',
    label: 'JS/TS Build Output',
    description: 'Compiled bundle output directory',
    siblingMarkers: [
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      'vite.config.js',
      'tsup.config.ts',
      'webpack.config.js',
    ],
  },

  // Python
  {
    id: 'python-dotvenv',
    dirName: '.venv',
    ecosystem: 'python',
    label: 'Python Virtualenv',
    description: 'Python local virtual environment (.venv)',
    siblingMarkers: ['pyproject.toml', 'requirements.txt', 'Pipfile', 'setup.py'],
    childMarkers: ['pyvenv.cfg'],
  },
  {
    id: 'python-venv',
    dirName: 'venv',
    ecosystem: 'python',
    label: 'Python Virtualenv',
    description: 'Python local virtual environment (venv)',
    childMarkers: ['pyvenv.cfg'],
  },
  {
    id: 'python-pycache',
    dirName: '__pycache__',
    ecosystem: 'python',
    label: 'Python Bytecode',
    description: 'Compiled .pyc bytecode cache',
  },
  {
    id: 'pytest-cache',
    dirName: '.pytest_cache',
    ecosystem: 'python',
    label: 'Pytest Cache',
    description: 'Pytest test runner cache',
  },
  {
    id: 'mypy-cache',
    dirName: '.mypy_cache',
    ecosystem: 'python',
    label: 'Mypy Cache',
    description: 'Mypy static type-checker cache',
  },
  {
    id: 'ruff-cache',
    dirName: '.ruff_cache',
    ecosystem: 'python',
    label: 'Ruff Cache',
    description: 'Ruff linter/formatter cache',
  },

  // Rust
  {
    id: 'rust-target',
    dirName: 'target',
    ecosystem: 'rust',
    label: 'Cargo Target',
    description: 'Rust Cargo compiled artifacts and dependencies',
    siblingMarkers: ['Cargo.toml'],
  },

  // Java / Kotlin / JVM
  {
    id: 'maven-target',
    dirName: 'target',
    ecosystem: 'java',
    label: 'Maven Target',
    description: 'Apache Maven build output',
    siblingMarkers: ['pom.xml'],
  },
  {
    id: 'gradle-cache',
    dirName: '.gradle',
    ecosystem: 'java',
    label: 'Gradle Project Cache',
    description: 'Project-local Gradle cache',
    siblingMarkers: ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'],
  },
  {
    id: 'gradle-build',
    dirName: 'build',
    ecosystem: 'java',
    label: 'Gradle Build Output',
    description: 'Gradle compiled classes and distributions',
    siblingMarkers: ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'],
  },

  // .NET
  {
    id: 'dotnet-bin',
    dirName: 'bin',
    ecosystem: 'dotnet',
    label: '.NET Binaries',
    description: '.NET compiled binary output',
    siblingExtensions: ['.csproj', '.fsproj', '.vbproj'],
  },
  {
    id: 'dotnet-obj',
    dirName: 'obj',
    ecosystem: 'dotnet',
    label: '.NET Intermediate Obj',
    description: '.NET intermediate build objects',
    siblingExtensions: ['.csproj', '.fsproj', '.vbproj'],
  },

  // General Test & Tooling Caches
  {
    id: 'test-coverage',
    dirName: 'coverage',
    ecosystem: 'cache',
    label: 'Test Coverage',
    description: 'Generated test coverage reports',
    siblingMarkers: ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod'],
  },
  {
    id: 'dot-cache',
    dirName: '.cache',
    ecosystem: 'cache',
    label: 'Tooling Cache',
    description: 'Local build/tooling cache folder',
    siblingMarkers: ['package.json', 'pyproject.toml'],
  },
];

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Determine if a candidate subdirectory matches one of the configured artifact rules,
 * verifying project context markers so normal source folders are never flagged.
 */
export async function matchArtifactRule(
  dirName: string,
  candidatePath: string,
  siblingNames: Set<string>,
  rulesByDirName: Map<string, ArtifactRule[]>,
): Promise<ArtifactRule | undefined> {
  const candidates = rulesByDirName.get(dirName);
  if (!candidates || candidates.length === 0) {
    return undefined;
  }

  for (const rule of candidates) {
    const hasConstraints =
      Boolean(rule.siblingMarkers?.length) ||
      Boolean(rule.siblingExtensions?.length) ||
      Boolean(rule.childMarkers?.length);

    if (!hasConstraints) {
      return rule;
    }

    if (rule.siblingMarkers?.some((marker) => siblingNames.has(marker))) {
      return rule;
    }

    if (rule.siblingExtensions?.length) {
      for (const sibling of siblingNames) {
        if (rule.siblingExtensions.some((ext) => sibling.endsWith(ext))) {
          return rule;
        }
      }
    }

    if (rule.childMarkers?.length) {
      for (const childMarker of rule.childMarkers) {
        if (await fileExists(path.join(candidatePath, childMarker))) {
          return rule;
        }
      }
    }
  }

  return undefined;
}

/**
 * Index rules by directory name for O(1) lookup during directory traversal.
 */
export function indexRulesByDirName(
  rules: readonly ArtifactRule[],
  ecosystems?: readonly Ecosystem[],
): Map<string, ArtifactRule[]> {
  const allowed = ecosystems && ecosystems.length > 0 ? new Set(ecosystems) : undefined;
  const map = new Map<string, ArtifactRule[]>();

  for (const rule of rules) {
    if (allowed && !allowed.has(rule.ecosystem)) {
      continue;
    }
    const existing = map.get(rule.dirName);
    if (existing) {
      existing.push(rule);
    } else {
      map.set(rule.dirName, [rule]);
    }
  }

  return map;
}
