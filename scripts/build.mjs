#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const entryFile = resolve(rootDir, 'src/index.ts');
const outFile = resolve(rootDir, '.phoenix.js');

const rawArgs = process.argv.slice(2);
const args = new Set(rawArgs);
const watch = args.has('--watch') || args.has('-w');
const skipTypecheck = args.has('--no-typecheck');
const minify = args.has('--minify');
const sourcemap = args.has('--sourcemap');

function runTypecheck() {
  if (skipTypecheck) return;
  const tscJs = resolve(rootDir, 'node_modules/typescript/bin/tsc');
  execFileSync(process.execPath, [tscJs, '--noEmit'], { cwd: rootDir, stdio: 'inherit' });
}

const buildTime = new Date().toISOString().slice(0, 16).replace('T', ' ');

/** @type {import('esbuild').BuildOptions} */
const buildOptions = {
  entryPoints: [entryFile],
  outfile: outFile,
  bundle: true,
  define: { __BUILD_TIME__: JSON.stringify(buildTime) },
  minify,
  sourcemap: sourcemap ? 'inline' : false,
  format: 'iife',
  target: 'es2020',
  charset: 'utf8',
  banner: {
    js: '// Generated from src/ by scripts/build.mjs — edit TypeScript files in src/ and rebuild.\n',
  },
  logLevel: 'info',
};

if (watch) {
  runTypecheck();
  const ctx = await esbuild.context({
    ...buildOptions,
    plugins: [
      {
        name: 'rebuild-logger',
        setup(build) {
          build.onEnd((result) => {
            if (result.errors.length === 0) {
              const kb = (statSync(outFile).size / 1024).toFixed(1);
              console.log(`[${new Date().toLocaleTimeString()}] Built .phoenix.js (${kb} kb)`);
            }
          });
        },
      },
    ],
  });
  await ctx.watch();
  console.log('Watching src/ for changes... (Ctrl+C to stop)');
} else {
  const start = Date.now();
  runTypecheck();
  await esbuild.build(buildOptions);
  execFileSync(process.execPath, ['--check', outFile], { cwd: rootDir, stdio: 'inherit' });
  const kb = (statSync(outFile).size / 1024).toFixed(1);
  console.log(`Built .phoenix.js${minify ? ' [minified]' : ''} (${kb} kb) in ${Date.now() - start}ms`);
}
