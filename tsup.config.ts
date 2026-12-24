import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: {
      cli: 'src/cli.ts',
    },
    format: ['esm'],
    target: 'node18',
    clean: true,
    sourcemap: false,
    minify: false,
    banner: {
      js: '#!/usr/bin/env node',
    },
  },
  {
    entry: {
      index: 'src/index.ts',
    },
    format: ['esm'],
    target: 'node18',
    dts: true,
    clean: false,
    sourcemap: false,
  },
]);
