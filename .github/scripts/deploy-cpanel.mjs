// Sinkronkan hasil build frontend ke cPanel lewat UAPI Fileman lalu purge
// cache URL yang berubah di Cloudflare. Semua kredensial dibaca dari env
// GitHub Actions dan tidak pernah dicetak ke log.

import fs from 'node:fs';
import path from 'node:path';

const required = ['CPANEL_HOST', 'CPANEL_USER', 'CPANEL_API_TOKEN'];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`::error::Secret ${key} belum diatur.`);
    process.exit(1);
  }
}

const distDir = path.resolve(process.env.DIST_DIR || 'toonamora-reader/dist');
const remoteRoot = (process.env.REMOTE_FRONTEND_DIR || '/home/omnitoon/public_html/frontend').replace(/\/+$/, '');
const siteUrl = (process.env.SITE_URL || 'https://toonamora.my.id').replace(/\/+$/, '');

let hostUrl;
try {
  const raw = process.env.CPANEL_HOST.trim().replace(/\/+$/, '');
  const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  if (!parsed.port) parsed.port = '2083';
  hostUrl = parsed.origin;
} catch {
  console.error('::error::CPANEL_HOST tidak valid.');
  process.exit(1);
}

const authHeader = `cpanel ${process.env.CPANEL_USER}:${process.env.CPANEL_API_TOKEN}`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function cpanelFileman(fn, params = {}, init = {}) {
  const url = `${hostUrl}/execute/Fileman/${fn}?${new URLSearchParams(params).toString()}`;
  let lastError;
  for (let attempt = 1; attempt <= 5; attempt++) {
    let res;
    let text;
    try {
      res = await fetch(url, {
        ...init,
        body: typeof init.body === 'function' ? init.body() : init.body,
        headers: {
          ...(init.headers || {}),
          Authorization: authHeader,
          Connection: 'close',
        },
        redirect: 'manual',
      });
      text = await res.text();
    } catch {
      lastError = new Error(`cPanel ${fn}: koneksi gagal`);
      if (attempt < 5) await sleep(attempt * 1500);
      continue;
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error(`cPanel ${fn}: respons tidak valid (HTTP ${res.status})`);
    }
    if (!res.ok || !body || body.status !== 1) {
      throw new Error(`cPanel ${fn}: gagal (HTTP ${res.status})`);
    }
    return body.data;
  }
  throw lastError;
}

async function listDir(remoteDir) {
  const data = await cpanelFileman('list_files', { dir: remoteDir, include_hidden: '1' });
  return Array.isArray(data) ? data : [];
}

async function uploadBatch(remoteDir, entries) {
  const data = await cpanelFileman(
    'upload_files',
    { dir: remoteDir, overwrite: '1' },
    {
      method: 'POST',
      body: () => {
        const form = new FormData();
        entries.forEach((entry, index) => {
          form.append(`file-${index}`, new Blob([fs.readFileSync(entry.abs)]), entry.name);
        });
        return form;
      },
    },
  );
  if (data && data.failed) {
    throw new Error(`cPanel upload_files: sebagian file gagal di ${remoteDir}`);
  }
}

async function deleteRemote(filePath) {
  await cpanelFileman('delete_file', { path: filePath });
}

function walkLocal(dir, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkLocal(abs, rel));
    } else if (entry.isFile()) {
      files.push({
        abs,
        rel,
        dir: path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel),
        name: entry.name,
        size: fs.statSync(abs).size,
      });
    }
  }
  return files;
}

function remoteDirFor(relDir) {
  return relDir ? `${remoteRoot}/${relDir}` : remoteRoot;
}

function siteUrlFor(rel) {
  if (rel === 'index.html') return `${siteUrl}/`;
  return `${siteUrl}/${rel.split('/').map(encodeURIComponent).join('/')}`;
}

async function purgeCloudflare(files) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const zone = process.env.CLOUDFLARE_ZONE_ID;
  if (!token || !zone) {
    console.log('::warning::CLOUDFLARE_API_TOKEN/CLOUDFLARE_ZONE_ID belum diatur; purge cache Cloudflare dilewati.');
    return 0;
  }
  const urls = [...new Set(files)].sort();
  let purged = 0;
  for (let i = 0; i < urls.length; i += 30) {
    const chunk = urls.slice(i, i + 30);
    let body = null;
    for (let attempt = 1; attempt <= 4; attempt++) {
      let res;
      try {
        res = await fetch(
          `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zone)}/purge_cache`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ files: chunk }),
          },
        );
        body = await res.json().catch(() => null);
      } catch {
        res = null;
        body = null;
      }
      if (res?.ok && body?.success) break;
      if (attempt === 4) {
        const status = res ? `HTTP ${res.status}` : 'koneksi gagal';
        throw new Error(
          body ? `Cloudflare purge_cache: gagal (${status})` : `Cloudflare purge_cache: respons tidak valid (${status})`,
        );
      }
      await sleep(attempt * 1500);
    }
    purged += chunk.length;
  }
  return purged;
}

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error(`::error::Hasil build tidak ditemukan di ${distDir}`);
  process.exit(1);
}

const localFiles = walkLocal(distDir);
const indexFile = localFiles.find((file) => file.rel === 'index.html');
if (!indexFile) {
  console.error('::error::index.html hasil build tidak ditemukan.');
  process.exit(1);
}

const dirs = new Map();
for (const file of localFiles) {
  if (!dirs.has(file.dir)) dirs.set(file.dir, []);
  dirs.get(file.dir).push(file);
}

const changed = [];
for (const [relDir, files] of [...dirs.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  const remoteDir = remoteDirFor(relDir);
  const remote = await listDir(remoteDir);
  const remoteSizes = new Map(
    remote.filter((entry) => entry.type === 'file').map((entry) => [entry.file, Number(entry.size)]),
  );
  for (const file of files) {
    if (file.rel === 'index.html') continue;
    if (!remoteSizes.has(file.name) || remoteSizes.get(file.name) !== file.size) {
      changed.push(file);
    }
  }
}

const uploadByDir = new Map();
for (const file of changed) {
  if (!uploadByDir.has(file.dir)) uploadByDir.set(file.dir, []);
  uploadByDir.get(file.dir).push(file);
}

let uploaded = 0;
for (const [relDir, files] of uploadByDir) {
  const remoteDir = remoteDirFor(relDir);
  for (let i = 0; i < files.length; i += 8) {
    const batch = files.slice(i, i + 8);
    await uploadBatch(remoteDir, batch);
    uploaded += batch.length;
  }
}

// index.html selalu ditulis ulang paling akhir agar tidak menunjuk aset yang
// belum ada.
await uploadBatch(remoteRoot, [indexFile]);

const localTopAssets = new Set(
  localFiles.filter((file) => file.dir === 'assets').map((file) => file.name),
);
const remoteAssets = await listDir(`${remoteRoot}/assets`);
const deleted = [];
for (const entry of remoteAssets) {
  if (entry.type !== 'file' || localTopAssets.has(entry.file)) continue;
  await deleteRemote(`${remoteRoot}/assets/${entry.file}`);
  deleted.push(`assets/${entry.file}`);
}

const touched = [
  ...changed.map((file) => siteUrlFor(file.rel)),
  ...deleted.map((rel) => siteUrlFor(rel)),
  siteUrlFor('index.html'),
];
const purged = await purgeCloudflare(touched);

console.log(
  `Deploy cPanel selesai: upload=${uploaded + 1} hapus=${deleted.length} purge=${purged}`,
);
