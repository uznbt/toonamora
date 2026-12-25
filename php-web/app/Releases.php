<?php
declare(strict_types=1);

final class Releases
{
    private const REPO = 'uznbt/toonamora';
    private const API_URL = 'https://api.github.com/repos/' . self::REPO . '/releases/latest';
    private const RELEASES_API_URL = 'https://api.github.com/repos/' . self::REPO . '/releases?per_page=100';
    private const REPO_URL = 'https://github.com/' . self::REPO;
    private const RELEASES_URL = self::REPO_URL . '/releases';
    private const CACHE_TTL = 600;
    private const STALE_TTL = 7 * 86400;

    private const PLATFORMS = [
        [
            'id' => 'windows',
            'name' => 'Windows',
            'note' => 'Windows 10 dan 11, 64-bit',
            'files' => [
                ['test' => '/setup\.exe$/i', 'label' => 'Installer', 'detail' => 'NSIS, 64-bit', 'primary' => true],
                ['test' => '/\.msi$/i', 'label' => 'MSI', 'detail' => 'Paket Windows Installer'],
                ['test' => '/windows-x64-portable\.zip$/i', 'label' => 'Portable', 'detail' => 'Zip, tanpa instalasi'],
                ['test' => '/^toonamora-desktop\.exe$/i', 'label' => 'Exe langsung', 'detail' => 'Binary tanpa installer'],
            ],
        ],
        [
            'id' => 'macos',
            'name' => 'macOS',
            'note' => 'Pilih sesuai chip Mac. Universal berjalan di keduanya.',
            'files' => [
                ['test' => '/macos-universal\.dmg$/i', 'label' => 'Universal', 'detail' => 'Intel + Apple Silicon', 'primary' => true],
                ['test' => '/macos-apple-silicon\.dmg$/i', 'label' => 'Apple Silicon', 'detail' => 'arm64, M1 ke atas'],
                ['test' => '/macos-intel\.dmg$/i', 'label' => 'Intel', 'detail' => 'x86_64'],
                ['test' => '/macos-universal\.zip$/i', 'label' => 'Zip universal', 'detail' => 'App bundle untuk dipasang manual'],
                ['test' => '/macos-apple-silicon\.zip$/i', 'label' => 'Zip Apple Silicon', 'detail' => 'App bundle untuk dipasang manual'],
                ['test' => '/macos-intel\.zip$/i', 'label' => 'Zip Intel', 'detail' => 'App bundle untuk dipasang manual'],
            ],
        ],
        [
            'id' => 'linux',
            'name' => 'Linux',
            'note' => 'Paket 64-bit untuk Debian, Fedora, Arch, dan distro lain.',
            'files' => [
                ['test' => '/\.AppImage$/i', 'label' => 'AppImage', 'detail' => 'Jalan di sebagian besar distro', 'primary' => true],
                ['test' => '/\.deb$/i', 'label' => 'Debian, Ubuntu', 'detail' => '.deb, 64-bit'],
                ['test' => '/\.rpm$/i', 'label' => 'Fedora, openSUSE', 'detail' => '.rpm, 64-bit'],
                ['test' => '/\.pkg\.tar\.zst$/i', 'label' => 'Arch', 'detail' => 'Paket pacman'],
                ['test' => '/linux-x86_64-portable\.tar\.gz$/i', 'label' => 'Portable', 'detail' => 'tar.gz, tanpa instalasi'],
            ],
        ],
        [
            'id' => 'android',
            'name' => 'Android',
            'note' => 'Android 7.0 ke atas. Pasang lewat file APK.',
            'files' => [
                ['test' => '/ToonAmora-universal\.apk$/i', 'label' => 'Universal', 'detail' => 'arm64-v8a + armeabi-v7a', 'primary' => true],
                ['test' => '/ToonAmora-arm64-v8a\.apk$/i', 'label' => 'arm64-v8a', 'detail' => 'HP 64-bit modern'],
                ['test' => '/ToonAmora-armeabi-v7a\.apk$/i', 'label' => 'armeabi-v7a', 'detail' => 'HP 32-bit'],
                ['test' => '/ToonAmora-x86_64\.apk$/i', 'label' => 'x86_64', 'detail' => 'Emulator, eksperimental'],
            ],
        ],
    ];

    /** @return array<string,mixed> */
    public static function latest(): array
    {
        $cachePath = Config::storageDir('cache/releases.json');
        $cached = self::readCache($cachePath);
        if ($cached !== null && (time() - $cached['mtime']) < self::CACHE_TTL) {
            return $cached['data'];
        }

        try {
            $data = self::fetchLatest();
            self::writeCache($cachePath, $data);
            return $data;
        } catch (Throwable $e) {
            if ($cached !== null && (time() - $cached['mtime']) < self::STALE_TTL) {
                return $cached['data'];
            }
            throw $e;
        }
    }

    /**
     * Pilih APK Android terbaru untuk arsitektur yang diminta. Kalau paket
     * khusus arsitektur tidak tersedia, paket universal dipakai supaya
     * perangkat lama tetap mendapat berkas yang bisa dipasang.
     *
     * @param string $arch arm64, arm32, x86_64, atau universal
     * @return array<string,mixed>|null
     */
    public static function androidDownload(string $arch): ?array
    {
        $release = self::latest();
        $arch = strtolower(trim($arch));
        $patterns = match ($arch) {
            'arm64' => ['/ToonAmora-arm64-v8a\.apk$/i', '/ToonAmora-universal\.apk$/i'],
            'arm32' => ['/ToonAmora-armeabi-v7a\.apk$/i', '/ToonAmora-universal\.apk$/i'],
            'x86_64' => ['/ToonAmora-x86_64\.apk$/i', '/ToonAmora-universal\.apk$/i'],
            default => ['/ToonAmora-universal\.apk$/i'],
        };

        foreach (($release['platforms'] ?? []) as $platform) {
            if (!is_array($platform) || ($platform['id'] ?? '') !== 'android') {
                continue;
            }
            $files = is_array($platform['files'] ?? null) ? $platform['files'] : [];
            foreach ($patterns as $pattern) {
                foreach ($files as $file) {
                    if (is_array($file) && preg_match($pattern, (string)($file['name'] ?? '')) === 1 && !empty($file['url'])) {
                        return $file;
                    }
                }
            }
            foreach ($files as $file) {
                if (is_array($file) && !empty($file['url']) && !empty($file['primary'])) {
                    return $file;
                }
            }
            foreach ($files as $file) {
                if (is_array($file) && !empty($file['url'])) {
                    return $file;
                }
            }
        }

        return null;
    }

    /** @return array{data:array<string,mixed>,mtime:int}|null */
    private static function readCache(string $path): ?array
    {
        if (!is_file($path)) {
            return null;
        }
        $raw = @file_get_contents($path);
        if (!is_string($raw) || $raw === '') {
            return null;
        }
        $data = json_decode($raw, true);
        if (!is_array($data) || !isset($data['platforms']) || !is_array($data['platforms'])) {
            return null;
        }
        return ['data' => $data, 'mtime' => (int)@filemtime($path)];
    }

    /** @param array<string,mixed> $data */
    private static function writeCache(string $path, array $data): void
    {
        $dir = dirname($path);
        if (!Config::ensureDir($dir)) {
            return;
        }
        $tmp = $path . '.tmp-' . getmypid();
        $encoded = Util::jsonEncode($data);
        if (@file_put_contents($tmp, $encoded, LOCK_EX) !== false) {
            @rename($tmp, $path);
        } else {
            @unlink($tmp);
        }
    }

    /** @return array<string,mixed> */
    private static function fetchLatest(): array
    {
        $release = self::githubJson(self::API_URL);
        $assets = self::normalizeAssets($release);
        $platforms = self::buildPlatforms($assets);
        self::applyFallbackPlatforms($release, $platforms);

        $tag = (string)($release['tag_name'] ?? '');
        $name = trim((string)($release['name'] ?? ''));
        if ($name === '') {
            $name = $tag;
        }

        return [
            'version' => preg_replace('/^v/i', '', $tag) ?? $tag,
            'tag' => $tag,
            'name' => $name,
            'publishedAt' => (string)($release['published_at'] ?? ''),
            'releaseUrl' => self::releaseUrl($release),
            'repoUrl' => self::REPO_URL,
            'releasesUrl' => self::RELEASES_URL,
            'checksums' => self::checksumUrls($assets),
            'platforms' => $platforms,
        ];
    }

    /** @return array<int|string,mixed> */
    private static function githubJson(string $url): array
    {
        $ch = curl_init($url);
        if ($ch === false) {
            throw new RuntimeException('GitHub tidak bisa dihubungi dari server.');
        }

        $headers = [
            'Accept: application/vnd.github+json',
            'User-Agent: toonamora-download-page',
            'X-GitHub-Api-Version: 2022-11-28',
        ];
        $token = trim((string)Config::get('github_token', ''));
        if ($token === '') {
            $env = getenv('TOONAMORA_GITHUB_TOKEN');
            if ($env === false || trim($env) === '') {
                $env = getenv('GITHUB_TOKEN');
            }
            $token = $env === false ? '' : trim($env);
        }
        if ($token !== '') {
            $headers[] = 'Authorization: Bearer ' . $token;
        }

        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 5,
            CURLOPT_TIMEOUT => 8,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_ENCODING => '',
        ]);

        $raw = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $errno = curl_errno($ch);

        if (!is_string($raw) || $errno !== 0) {
            throw new RuntimeException('GitHub tidak bisa dihubungi dari server.');
        }
        if ($status === 403) {
            throw new RuntimeException('Batas permintaan GitHub tercapai. Coba lagi beberapa saat lagi.');
        }
        if ($status < 200 || $status >= 300) {
            throw new RuntimeException('GitHub mengembalikan status ' . $status . '.');
        }

        $data = json_decode($raw, true);
        if (!is_array($data)) {
            throw new RuntimeException('Format rilis GitHub tidak dikenali.');
        }
        return $data;
    }

    /**
     * @param array<string,mixed> $release
     * @return array<int,array{name:string,size:int,url:string}>
     */
    private static function normalizeAssets(array $release): array
    {
        $assets = [];
        foreach (($release['assets'] ?? []) as $asset) {
            if (!is_array($asset)) {
                continue;
            }
            $assetName = (string)($asset['name'] ?? '');
            $url = (string)($asset['browser_download_url'] ?? '');
            if ($assetName === '' || $url === '') {
                continue;
            }
            $assets[] = [
                'name' => $assetName,
                'size' => (int)($asset['size'] ?? 0),
                'url' => $url,
            ];
        }
        return $assets;
    }

    /** @param array<string,mixed> $release */
    private static function releaseUrl(array $release): string
    {
        $url = trim((string)($release['html_url'] ?? ''));
        if ($url !== '') {
            return $url;
        }
        $tag = trim((string)($release['tag_name'] ?? ''));
        return $tag !== ''
            ? self::RELEASES_URL . '/tag/' . rawurlencode($tag)
            : self::RELEASES_URL;
    }

    /**
     * Paket yang tidak ikut di-build di rilis terbaru diambil dari rilis
     * stabil sebelumnya yang masih memilikinya.
     *
     * @param array<string,mixed> $latestRelease
     * @param array<int,array<string,mixed>> $platforms
     */
    private static function applyFallbackPlatforms(array $latestRelease, array &$platforms): void
    {
        $missing = [];
        foreach ($platforms as $index => $platform) {
            $files = $platform['files'] ?? [];
            if (!is_array($files) || $files === []) {
                $missing[(string)($platform['id'] ?? '')] = $index;
            }
        }
        if ($missing === []) {
            return;
        }

        try {
            $releases = self::githubJson(self::RELEASES_API_URL);
        } catch (Throwable $e) {
            return;
        }

        $latestId = $latestRelease['id'] ?? null;
        $latestTag = (string)($latestRelease['tag_name'] ?? '');

        foreach ($releases as $release) {
            if (!is_array($release) || !empty($release['draft']) || !empty($release['prerelease'])) {
                continue;
            }
            $tag = (string)($release['tag_name'] ?? '');
            if (($latestId !== null && ($release['id'] ?? null) === $latestId) || $tag === $latestTag) {
                continue;
            }

            $assets = self::normalizeAssets($release);
            if ($assets === []) {
                continue;
            }

            $candidatePlatforms = self::buildPlatforms($assets);
            foreach ($candidatePlatforms as $candidate) {
                $id = (string)($candidate['id'] ?? '');
                if (!isset($missing[$id]) || ($candidate['files'] ?? []) === []) {
                    continue;
                }

                $index = $missing[$id];
                $platforms[$index]['files'] = $candidate['files'];
                $platforms[$index]['source'] = [
                    'tag' => $tag,
                    'version' => preg_replace('/^v/i', '', $tag) ?? $tag,
                    'publishedAt' => (string)($release['published_at'] ?? ''),
                    'releaseUrl' => self::releaseUrl($release),
                    'checksums' => self::checksumUrls($assets),
                ];
                unset($missing[$id]);
            }

            if ($missing === []) {
                break;
            }
        }
    }

    /** @param array<int,array{name:string,size:int,url:string}> $assets */
    private static function buildPlatforms(array $assets): array
    {
        $claimed = [];
        $platforms = [];

        foreach (self::PLATFORMS as $platform) {
            $files = [];
            foreach ($platform['files'] as $definition) {
                foreach ($assets as $asset) {
                    if (isset($claimed[$asset['name']])) {
                        continue;
                    }
                    if (!preg_match($definition['test'], $asset['name'])) {
                        continue;
                    }
                    $claimed[$asset['name']] = true;
                    $files[] = [
                        'name' => $asset['name'],
                        'label' => $definition['label'],
                        'detail' => $definition['detail'],
                        'size' => $asset['size'],
                        'url' => $asset['url'],
                        'primary' => !empty($definition['primary']),
                    ];
                    break;
                }
            }

            $platforms[] = [
                'id' => $platform['id'],
                'name' => $platform['name'],
                'note' => $platform['note'],
                'files' => $files,
            ];
        }

        return $platforms;
    }

    /** @param array<int,array{name:string,size:int,url:string}> $assets */
    private static function checksumUrls(array $assets): array
    {
        $find = static function (string $name) use ($assets): ?string {
            foreach ($assets as $asset) {
                if ($asset['name'] === $name) {
                    return $asset['url'];
                }
            }
            return null;
        };

        return [
            'all' => $find('SHA256SUMS.txt'),
            'apk' => $find('SHA256SUMS-apk.txt'),
        ];
    }
}
