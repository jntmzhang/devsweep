import pc from 'picocolors';
import { runCli } from './run-cli.js';

runCli().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(pc.red(`Fatal error: ${err instanceof Error ? err.message : String(err)}`));
    process.exitCode = 1;
  },
);
