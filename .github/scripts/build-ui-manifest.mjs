#!/usr/bin/env node
// Builds ui-manifest.json for the public `ui-data` release. The app downloads
// this manifest first, then fetches ui.zip and verifies its byte size and
// SHA-256 before extracting and activating it.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

function parseArgs(argv) {
  const args = {
    file: '',
    out: 'ui-manifest.json',
    version: '',
    minAppVersion: '',
    commit: '',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--file') {
      args.file = argv[index + 1] || '';
      index += 1;
    } else if (value === '--out') {
      args.out = argv[index + 1] || '';
      index += 1;
    } else if (value === '--version') {
      args.version = argv[index + 1] || '';
      index += 1;
    } else if (value === '--min-app-version') {
      args.minAppVersion = argv[index + 1] || '';
      index += 1;
    } else if (value === '--commit') {
      args.commit = argv[index + 1] || '';
      index += 1;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.file || !args.out || !args.version || !args.minAppVersion) {
  console.error(
    'usage: node .github/scripts/build-ui-manifest.mjs --file <ui.zip> --version <number> --min-app-version <x.y.z> --commit <sha> --out <ui-manifest.json>',
  );
  process.exit(1);
}

const path = resolve(args.file);
if (!existsSync(path)) {
  throw new Error(`berkas UI hilang: ${args.file}`);
}
const name = basename(path);
if (!/^[A-Za-z0-9._-]+\.zip$/.test(name) || name.startsWith('.') || name.includes('..')) {
  throw new Error(`nama berkas UI tidak valid: ${name}`);
}
const bytes = readFileSync(path);
const size = statSync(path).size;
if (size !== bytes.length || size < 1024 || size > 64 * 1024 * 1024) {
  throw new Error(`ukuran UI tidak wajar: ${size} byte`);
}
const version = Number(args.version);
if (!Number.isSafeInteger(version) || version <= 0) {
  throw new Error(`versi UI tidak valid: ${args.version}`);
}
const minAppVersion = args.minAppVersion.trim().replace(/^v/, '');
if (!/^\d+(?:\.\d+){0,2}(?:[-+][0-9A-Za-z.-]+)?$/.test(minAppVersion)) {
  throw new Error(`min_app_version tidak valid: ${args.minAppVersion}`);
}
const commit = args.commit.trim();
if (!/^[0-9a-fA-F]{7,64}$/.test(commit)) {
  throw new Error(`commit tidak valid: ${args.commit}`);
}
const sha256 = createHash('sha256').update(bytes).digest('hex');

const manifest = {
  schema: 1,
  version,
  file: name,
  size,
  sha256,
  min_app_version: minAppVersion,
  commit,
};

const outPath = resolve(args.out);
writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`manifest: ${name}, versi ${version}, ${size} byte, sha256 ${sha256}`);
console.log(`min_app_version: ${minAppVersion}, commit: ${commit}`);
console.log(`ditulis: ${outPath}`);
