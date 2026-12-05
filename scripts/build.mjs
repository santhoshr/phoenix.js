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

let buildWmMode = 'herbstluftwm';
for (const a of rawArgs) {
  if (a.startsWith('--mode=')) {
    const val = a.slice('--mode='.length).toLowerCase();
    if (val === 'hlwm' || val === 'herbstluftwm') buildWmMode = 'herbstluftwm';
    else if (val === 'notion' || val === 'notionwm') buildWmMode = 'notionwm';
    else if (val === 'both') buildWmMode = 'both';
    else {
      console.error(`Unknown --mode value "${val}". Expected: both | hlwm | notionwm`);
      process.exit(1);
    }
  }
}

function runTypecheck() {
  if (skipTypecheck) return;
  const tscBin = resolve(rootDir, 'node_modules/.bin/tsc');
  execFileSync(tscBin, ['--noEmit'], { cwd: rootDir, stdio: 'inherit' });
}

/** @type {import('esbuild').BuildOptions} */
const buildOptions = {
  entryPoints: [entryFile],
  outfile: outFile,
  bundle: true,
  minify,
  format: 'iife',
  target: 'es2020',
  charset: 'utf8',
  define: {
    __BUILD_WM_MODE__: JSON.stringify(buildWmMode),
  },
  banner: {
    js: `// Generated from src/ by scripts/build.mjs (mode=${buildWmMode}) — edit TypeScript files in src/ and rebuild.\n`,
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
  console.log(`Built .phoenix.js [mode=${buildWmMode}${minify ? ', minified' : ''}] (${kb} kb) in ${Date.now() - start}ms`);
}
