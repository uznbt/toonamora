// Perbaiki judul section di tabel web_home_cache produksi lewat skrip PHP
// sementara. Kredensial cPanel hanya dibaca dari env GitHub Actions dan tidak
// pernah dicetak ke log. Berkas sementara memakai token acak sekali pakai dan
// selalu dihapus setelah selesai.

import { createHash, randomBytes } from 'node:crypto';

const required = ['CPANEL_HOST', 'CPANEL_USER', 'CPANEL_API_TOKEN'];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`::error::Secret ${key} belum diatur.`);
    process.exit(1);
  }
}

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

async function uploadScript(remoteName, content) {
  const data = await cpanelFileman(
    'upload_files',
    { dir: remoteRoot, overwrite: '1' },
    {
      method: 'POST',
      body: () => {
        const form = new FormData();
        form.append('file-0', new Blob([content]), remoteName);
        return form;
      },
    },
  );
  if (data && data.failed) {
    throw new Error(`cPanel upload_files: gagal mengunggah ${remoteName}`);
  }
}

const token = randomBytes(32).toString('hex');
const tokenHash = createHash('sha256').update(token).digest('hex');
console.log(`::add-mask::${token}`);
const remoteName = `_home_title_fix_${randomBytes(10).toString('hex')}.php`;
const remotePath = `${remoteRoot}/${remoteName}`;
const php = `<?php
declare(strict_types=1);
$expected = '${tokenHash}';
$provided = (string)($_SERVER['HTTP_X_HOME_CACHE_FIX_TOKEN'] ?? '');
if (!hash_equals($expected, hash('sha256', $provided))) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo "Forbidden\\n";
    exit;
}
require_once __DIR__ . '/app/bootstrap.php';
@set_time_limit(60);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
try {
    Config::load();
    $cached = Catalog::readHome();
    if ($cached === null) {
        throw new RuntimeException('Cache beranda tidak ditemukan');
    }
    $sections = is_array($cached[0] ?? null) ? $cached[0] : [];
    $changed = [];
    foreach ($sections as &$section) {
        if (!is_array($section)) {
            continue;
        }
        $title = $section['title'] ?? null;
        if (!is_string($title) || !str_contains($title, 'Komiku')) {
            continue;
        }
        $newTitle = str_replace('Komiku', 'ToonAmora', $title);
        if ($newTitle !== $title) {
            $section['title'] = $newTitle;
            $changed[] = ['old' => $title, 'new' => $newTitle];
        }
    }
    unset($section);
    if ($changed !== []) {
        Catalog::writeHome($sections);
    }
    echo json_encode([
        'ok' => true,
        'changed' => $changed,
        'sections' => count($sections),
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    error_log('[TOONAMORA] home-title-fix: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Perbaikan cache beranda gagal']);
}
`;

let uploaded = false;
try {
  await uploadScript(remoteName, php);
  uploaded = true;
  const res = await fetch(`${siteUrl}/${remoteName}`, {
    method: 'POST',
    headers: { 'X-Home-Cache-Fix-Token': token },
    signal: AbortSignal.timeout(120000),
  });
  const text = await res.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = null;
  }
  if (!res.ok || !payload || payload.ok !== true) {
    const reason = payload && typeof payload.error === 'string' ? payload.error : `HTTP ${res.status}`;
    throw new Error(`Perbaikan judul cache beranda gagal: ${reason}`);
  }
  const changed = Array.isArray(payload.changed) ? payload.changed : [];
  console.log(
    `Perbaikan cache beranda selesai: sections=${Number(payload.sections || 0)} changed=${changed.length}`,
  );
  for (const item of changed) {
    console.log(`- ${item.old} -> ${item.new}`);
  }
} finally {
  if (uploaded) {
    await cpanelFileman('delete_file', { path: remotePath });
    console.log('Skrip sementara dihapus.');
  }
}
