// Sinkronkan kode PHP web reader ke cPanel lewat UAPI Fileman lalu purge
// cache URL publik yang berubah di Cloudflare. Kredensial hanya dibaca dari
// env GitHub Actions dan tidak pernah dicetak ke log.
// Folder frontend dan data runtime (storage/config.php, cache, katalog)
// sengaja tidak disentuh.

import fs from 'node:fs';
import path from 'node:path';

const required = ['CPANEL_HOST', 'CPANEL_USER', 'CPANEL_API_TOKEN'];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`::error::Secret ${key} belum diatur.`);
    process.exit(1);
  }
}

const sourceDir = path.resolve(process.env.PHP_SRC_DIR || 'php-web');
const remoteRoot = (process.env.REMOTE_PHP_DIR || '/home/omnitoon/public_html').replace(/\/+$/, '');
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
  const data = await cpanelFileman('list_files', { dir: remoteDir, show_hidden: '1' });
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

function shouldSkip(rel) {
  if (rel === 'frontend' || rel.startsWith('frontend/')) return true;
  if (rel === 'DEPLOY.md' || rel === 'config.example.php') return true;
  if (rel === 'storage') return false;
  if (rel.startsWith('storage/')) return rel !== 'storage/.htaccess';
  return false;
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

function walkLocal(dir, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (shouldSkip(rel)) continue;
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

if (!fs.existsSync(sourceDir)) {
  console.error(`::error::Folder sumber PHP tidak ditemukan di ${sourceDir}`);
  process.exit(1);
}

const localFiles = walkLocal(sourceDir);
const requiredFiles = ['index.php', 'api.php', 'app/bootstrap.php', 'app/Aliases.php'];
for (const rel of requiredFiles) {
  if (!localFiles.some((file) => file.rel === rel)) {
    console.error(`::error::Berkas wajib hilang: ${rel}`);
    process.exit(1);
  }
}

const dirs = new Map();
for (const file of localFiles) {
  if (!dirs.has(file.dir)) dirs.set(file.dir, []);
  dirs.get(file.dir).push(file);
}

const uploadByDir = new Map();
for (const [relDir, files] of [...dirs.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  const remoteDir = relDir ? `${remoteRoot}/${relDir}` : remoteRoot;
  const remote = await listDir(remoteDir);
  const remoteNames = new Set(remote.filter((entry) => entry.type === 'file').map((entry) => entry.file));
  if (relDir !== '' && remoteNames.size === 0) {
    throw new Error(`Folder remote kosong atau tidak ditemukan: ${remoteDir}`);
  }
  uploadByDir.set(relDir, { remoteDir, files });
}

// Upload isi folder lebih dulu, file root menyusul, dan .htaccess root paling
// akhir supaya aturan keamanan baru aktif setelah semua kode baru terpasang.
const orderedDirs = [...uploadByDir.entries()].sort(([a], [b]) => {
  if (a === b) return 0;
  if (a === '') return 1;
  if (b === '') return -1;
  return a.localeCompare(b);
});

let uploaded = 0;
for (const [relDir, group] of orderedDirs) {
  const rootHtaccess = relDir === '' ? group.files.filter((file) => file.rel === '.htaccess') : [];
  const regular = relDir === '' ? group.files.filter((file) => file.rel !== '.htaccess') : group.files;
  for (let i = 0; i < regular.length; i += 8) {
    const batch = regular.slice(i, i + 8);
    await uploadBatch(group.remoteDir, batch);
    uploaded += batch.length;
  }
  for (const file of rootHtaccess) {
    await uploadBatch(group.remoteDir, [file]);
    uploaded += 1;
  }
}

// Verifikasi ukuran file di remote setelah upload.
const remoteSizesByDir = new Map();
let verified = 0;
let mismatched = 0;
for (const file of localFiles) {
  const remoteDir = file.dir ? `${remoteRoot}/${file.dir}` : remoteRoot;
  if (!remoteSizesByDir.has(remoteDir)) {
    const remote = await listDir(remoteDir);
    remoteSizesByDir.set(
      remoteDir,
      new Map(remote.filter((entry) => entry.type === 'file').map((entry) => [entry.file, Number(entry.size)])),
    );
  }
  const remoteSize = remoteSizesByDir.get(remoteDir).get(file.name);
  if (remoteSize === file.size) {
    verified += 1;
    continue;
  }
  mismatched += 1;
  console.error(`::error::Ukuran remote tidak cocok untuk ${file.rel}: lokal=${file.size}, remote=${remoteSize ?? 'hilang'}`);
}

let purged = 0;
if (mismatched === 0) {
  const purgeUrls = localFiles.some((file) => file.rel === 'robots.txt') ? [`${siteUrl}/robots.txt`] : [];
  purged = await purgeCloudflare(purgeUrls);
}
console.log(
  `Deploy PHP cPanel selesai: upload=${uploaded} verifikasi=${verified}/${localFiles.length} mismatch=${mismatched} purge=${purged}`,
);
if (mismatched > 0) process.exit(1);
