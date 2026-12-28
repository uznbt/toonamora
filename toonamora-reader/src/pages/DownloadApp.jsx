import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import {
  ChevronDown,
  CircleAlert,
  Download,
  ExternalLink,
  Laptop,
  Loader2,
  Monitor,
  RefreshCw,
  Smartphone,
  Terminal,
} from 'lucide-react';
import RailDiamond from '../components/RailDiamond';
import HalftoneTerrain from '../components/HalftoneTerrain';
import useMediaQuery from '../lib/useMediaQuery';
import { supportsOfflineDownloads } from '../lib/mobileApp';
import {
  LINUX_DISTROS,
  archFromHints,
  detectDeviceProfile,
  pickRecommendedFile,
  readStoredLinuxDistro,
  storeLinuxDistro,
} from '../lib/downloadDevice';
import './DownloadApp.css';

const GITHUB_RELEASES = 'https://github.com/uznbt/toonamora/releases/latest';
const GITHUB_REPO = 'https://github.com/uznbt/toonamora';
const CHECKSUM_DESKTOP = `${GITHUB_RELEASES}/download/SHA256SUMS.txt`;
const CHECKSUM_ANDROID = `${GITHUB_RELEASES}/download/SHA256SUMS-apk.txt`;

const PLATFORM_ICONS = {
  windows: Monitor,
  macos: Laptop,
  linux: Terminal,
  android: Smartphone,
};

const NUMBER_FMT = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

function formatSize(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '';
  const mb = value / (1024 * 1024);
  return `${NUMBER_FMT.format(mb < 10 ? Math.round(mb * 10) / 10 : Math.round(mb))} MB`;
}

function useDeviceProfile() {
  const [profile, setProfile] = useState(() => detectDeviceProfile());

  useEffect(() => {
    const uad = navigator.userAgentData;
    if (!uad?.getHighEntropyValues) return undefined;
    let cancelled = false;
    uad
      .getHighEntropyValues(['architecture', 'bitness'])
      .then((hints) => {
        if (cancelled) return;
        const arch = archFromHints(hints);
        if (!arch) return;
        setProfile((prev) => (prev.arch === arch ? prev : { ...prev, arch }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return profile;
}

function useReleases() {
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const controllerRef = useRef(null);

  const reload = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 10000);

    setState({ status: 'loading', data: null, error: '' });

    try {
      const response = await fetch('/api/releases', {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(body?.error || 'Server tidak mengembalikan daftar rilis.');
      }
      if (!body || !Array.isArray(body.platforms)) {
        throw new Error('Format data rilis tidak dikenali.');
      }
      if (controllerRef.current === controller) {
        setState({ status: 'ready', data: body, error: '' });
      }
    } catch (error) {
      if (controllerRef.current !== controller) return;
      if (error?.name === 'AbortError' && !timedOut) return;
      const message = timedOut
        ? 'GitHub terlalu lama merespons. Coba lagi beberapa saat lagi.'
        : error instanceof SyntaxError
          ? 'Jawaban server tidak bisa dibaca. Coba lagi.'
          : error?.message || 'Daftar rilis tidak bisa dimuat.';
      setState({ status: 'error', data: null, error: message });
    } finally {
      window.clearTimeout(timeout);
    }
  }, []);

  useEffect(() => {
    reload();
    return () => controllerRef.current?.abort();
  }, [reload]);

  return { ...state, reload };
}

function ReleaseError({ title, message, onRetry }) {
  return (
    <div className="dl-error" role="alert">
      <span className="dl-error-icon" aria-hidden="true">
        <CircleAlert className="h-5 w-5" />
      </span>
      <div>
        <strong>{title}</strong>
        <p>{message}</p>
        <div className="dl-error-actions">
          <button type="button" className="btn-secondary" onClick={onRetry}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Coba lagi
          </button>
          <a
            className="dl-inline-link"
            href={GITHUB_RELEASES}
            target="_blank"
            rel="noopener noreferrer"
          >
            Buka rilis di GitHub <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}

function AccordionItem({ index, title, children }) {
  return (
    <details>
      <summary>
        <span className="dl-acc-heading">
          <span className="dl-acc-index">{index}</span>
          <span>{title}</span>
        </span>
        <ChevronDown className="dl-acc-chevron" aria-hidden="true" />
      </summary>
      <div className="dl-details-body">{children}</div>
    </details>
  );
}

function DownloadPage() {
  const location = useLocation();
  const releases = useReleases();
  const deviceProfile = useDeviceProfile();
  const desktopHero = useMediaQuery('(min-width: 960px)');
  const [linuxDistroPref, setLinuxDistroPref] = useState(() => readStoredLinuxDistro());
  const platforms = useMemo(() => {
    const raw = releases.data?.platforms;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((platform) => Array.isArray(platform.files) && platform.files.length > 0)
      .map((platform) => ({
        ...platform,
        icon: PLATFORM_ICONS[platform.id] || Download,
      }));
  }, [releases.data]);

  const device = useMemo(() => ({
    ...deviceProfile,
    linuxDistro: linuxDistroPref || deviceProfile.distro || 'arch',
  }), [deviceProfile, linuxDistroPref]);

  const detectedPlatform = deviceProfile.os === 'ios' ? null : deviceProfile.os;
  const recommendedFiles = useMemo(() => {
    const map = new Map();
    for (const platform of platforms) {
      map.set(platform.id, pickRecommendedFile(platform, device));
    }
    return map;
  }, [platforms, device]);

  const chooseLinuxDistro = useCallback((id) => {
    setLinuxDistroPref(id);
    storeLinuxDistro(id);
  }, []);

  const primaryPlatform = useMemo(() => {
    if (!platforms.length || !detectedPlatform) return null;
    return platforms.find((platform) => platform.id === detectedPlatform) || null;
  }, [detectedPlatform, platforms]);
  const primaryFile = useMemo(() => {
    if (!primaryPlatform) return null;
    return (
      recommendedFiles.get(primaryPlatform.id)
      || primaryPlatform.files.find((file) => file.primary)
      || primaryPlatform.files[0]
    );
  }, [primaryPlatform, recommendedFiles]);

  const totalPackages = useMemo(
    () => platforms.reduce((total, platform) => total + platform.files.length, 0),
    [platforms],
  );

  const loading = releases.status === 'loading';
  const statVersion = releases.data?.version
    ? `v${releases.data.version}`
    : loading ? '…' : '—';
  const statPackages = totalPackages > 0
    ? String(totalPackages)
    : loading ? '…' : '—';
  const statPlatforms = platforms.length > 0
    ? String(platforms.length)
    : loading ? '…' : '—';

  useEffect(() => {
    if (!location.hash) return undefined;
    let id = location.hash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      /* hash tidak valid; biarkan apa adanya */
    }
    let cancelled = false;
    let frame = 0;
    let attempts = 0;
    const scroll = () => {
      if (cancelled) return;
      const target = document.getElementById(id);
      if (target) {
        target.scrollIntoView({ block: 'start' });
        return;
      }
      if (attempts++ < 30) {
        frame = window.requestAnimationFrame(scroll);
      }
    };
    frame = window.requestAnimationFrame(scroll);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [location.hash, releases.status]);

  const releaseUrl = releases.data?.releaseUrl || GITHUB_RELEASES;
  const checksums = releases.data?.checksums || {};
  const sourceLinks = useMemo(() => [
    {
      label: 'Rilis terbaru',
      meta: releases.data?.version ? `v${releases.data.version}` : 'GitHub',
      href: releaseUrl,
    },
    { label: 'Checksum paket desktop', meta: 'SHA256SUMS.txt', href: checksums.all || CHECKSUM_DESKTOP },
    { label: 'Checksum paket Android', meta: 'SHA256SUMS-apk.txt', href: checksums.apk || CHECKSUM_ANDROID },
    { label: 'Kode sumber', meta: 'GitHub', href: GITHUB_REPO },
    { label: 'Laporkan masalah', meta: 'Issues', href: `${GITHUB_REPO}/issues` },
    { label: 'Lisensi', meta: 'GPL-3.0', href: `${GITHUB_REPO}/blob/main/LICENSE` },
    { label: 'Data rilis halaman ini', meta: 'JSON', href: '/api/releases' },
  ], [checksums.all, checksums.apk, releaseUrl, releases.data?.version]);

  return (
    <main className="download-main">
      <section className="dl-hero" aria-labelledby="download-hero-title">
        <HalftoneTerrain className="dl-hero-dots" />
        <div className="dl-hero-inner">
        <div className="dl-hero-copy">
          <p className="kicker">Aplikasi ToonAmora</p>
          <h1 id="download-hero-title" className="dl-hero-title">
            Baca manga di layar yang kamu punya<span className="dl-title-dot" aria-hidden="true">.</span>
          </h1>
          <p className="dl-hero-lede">
            Katalog manga, manhwa, dan manhua bahasa Indonesia dalam satu aplikasi.
            Tersedia untuk Android, Windows, macOS, dan Linux.
          </p>

          <div className="dl-hero-actions">
            <a
              className="btn-primary dl-primary-btn"
              href={primaryFile?.url || '#unduh'}
              aria-label={
                primaryFile
                  ? `Unduh untuk ${primaryPlatform.name}: ${primaryFile.label}, ${primaryFile.detail}`
                  : 'Lihat paket unduhan'
              }
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{primaryFile ? `Unduh untuk ${primaryPlatform.name}` : 'Lihat paket unduhan'}</span>
            </a>
            <a className="btn-secondary" href="#unduh">
              Semua paket
            </a>
          </div>
        </div>

        {desktopHero ? (
          <figure className="dl-qr-panel">
            <div className="dl-qr-code">
              <img
                src="/download/qr-android.png?v=2"
                width="464"
                height="464"
                alt="QR untuk mengunduh APK Android ToonAmora"
                fetchPriority="high"
                decoding="async"
              />
            </div>
            <figcaption className="dl-qr-caption">Scan untuk unduh di Android.</figcaption>
          </figure>
        ) : (
          <figure className="dl-hero-visual">
            <div className="dl-shot-stage">
              <div className="dl-shot dl-shot-desktop">
                <img
                  src="/download/shot-desktop.webp"
                  width="1428"
                  height="896"
                  alt="Beranda ToonAmora di desktop: pilihan hari ini, pembaruan chapter, dan peringkat mingguan."
                  fetchPriority="high"
                  decoding="async"
                />
              </div>
              <div className="dl-shot dl-shot-mobile">
                <img
                  src="/download/shot-mobile.webp"
                  width="378"
                  height="840"
                  alt="Beranda ToonAmora di Android dengan pilihan hari ini dan daftar pembaruan."
                  loading="lazy"
                  decoding="async"
                />
              </div>
            </div>
          </figure>
        )}
        </div>
      </section>

      <div className="dl-stats" role="list" aria-label="Ringkasan rilis">
        <div className="dl-stat" role="listitem">
          <strong>{statVersion}</strong>
          <span>Versi terbaru</span>
        </div>
        <div className="dl-stat" role="listitem">
          <strong>{statPackages}</strong>
          <span>Paket tersedia</span>
        </div>
        <div className="dl-stat" role="listitem">
          <strong>{statPlatforms}</strong>
          <span>Platform</span>
        </div>
        <div className="dl-stat" role="listitem">
          <strong>GPL-3.0</strong>
          <span>Lisensi terbuka</span>
        </div>
      </div>

      <div className="dl-inner">
      <section className="dl-section" id="unduh" aria-labelledby="download-packages-title">
        <div className="dl-section-head">
          <h2 id="download-packages-title">Pilih paket.</h2>
          <p>
            Semua tautan menuju rilis GitHub terbaru. Pilih sesuai sistem operasi
            dan arsitektur perangkatmu.
          </p>
        </div>

        {loading && (
          <>
            <p className="dl-state" role="status">
              <Loader2 className="dl-spinner h-4 w-4" aria-hidden="true" />
              Memuat daftar rilis dari GitHub…
            </p>
            <div className="dl-platforms dl-platforms-skeleton" aria-hidden="true">
              {[0, 1].map((card) => (
                <div className="dl-skeleton-card" key={card}>
                  <div className="dl-skeleton-head">
                    <span className="dl-skeleton-icon" />
                    <div className="dl-skeleton-copy">
                      <span className="dl-skeleton-line dl-skeleton-title" />
                      <span className="dl-skeleton-line dl-skeleton-sub" />
                    </div>
                  </div>
                  <div className="dl-skeleton-rows">
                    {[0, 1, 2, 3].map((row) => (
                      <div className="dl-skeleton-row" key={row}>
                        <div className="dl-skeleton-copy">
                          <span className="dl-skeleton-line dl-skeleton-label" />
                          <span className="dl-skeleton-line dl-skeleton-detail" />
                        </div>
                        <span className="dl-skeleton-pill" />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {releases.status === 'error' && (
          <ReleaseError
            title="Daftar rilis tidak bisa dimuat."
            message={releases.error}
            onRetry={releases.reload}
          />
        )}

        {releases.status === 'ready' && platforms.length === 0 && (
          <ReleaseError
            title="Rilis terbaru belum memuat paket yang dikenali."
            message="Buka halaman rilis GitHub untuk mengambil berkas terbaru."
            onRetry={releases.reload}
          />
        )}

        {releases.status === 'ready' && platforms.length > 0 && (
          <>
            <div className="dl-platforms">
              {platforms.map((platform) => {
                const Icon = platform.icon;
                const recommended = recommendedFiles.get(platform.id);
                const recommendedName = recommended?.name;
                return (
                  <section
                    key={platform.id}
                    id={platform.id}
                    className="dl-platform"
                    aria-labelledby={`platform-${platform.id}-title`}
                  >
                    <header className="dl-platform-head">
                      <span className="dl-platform-icon" aria-hidden="true">
                        <RailDiamond />
                        <Icon />
                      </span>
                      <div>
                        <h3 id={`platform-${platform.id}-title`}>{platform.name}</h3>
                        {platform.note && <p>{platform.note}</p>}
                        {platform.source && (
                          <p className="dl-platform-source">
                            Paket dari rilis{' '}
                            {platform.source.releaseUrl ? (
                              <a
                                href={platform.source.releaseUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {platform.source.tag || (platform.source.version ? `v${platform.source.version}` : 'sebelumnya')}
                              </a>
                            ) : (
                              platform.source.tag || (platform.source.version ? `v${platform.source.version}` : 'sebelumnya')
                            )}
                            {platform.source.checksums?.all && (
                              <>
                                {' · '}
                                <a
                                  href={platform.source.checksums.all}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  checksum
                                </a>
                              </>
                            )}
                          </p>
                        )}
                      </div>
                      <span className="dl-platform-count">{platform.files.length} paket</span>
                    </header>

                    {platform.id === 'linux' && detectedPlatform === 'linux' && (
                      <div className="dl-distro" role="group" aria-label="Pilih distro Linux">
                        <span className="dl-distro-label">Distro</span>
                        <div className="dl-distro-options">
                          {LINUX_DISTROS.map((distro) => {
                            const active = device.linuxDistro === distro.id;
                            return (
                              <button
                                key={distro.id}
                                type="button"
                                className={`dl-distro-btn${active ? ' is-active' : ''}`}
                                aria-pressed={active}
                                onClick={() => chooseLinuxDistro(distro.id)}
                              >
                                {distro.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="dl-files">
                      {platform.files.map((file) => {
                        const isRecommended = recommendedName === file.name;
                        return (
                          <a
                            key={file.name}
                            className={`dl-file${isRecommended ? ' is-primary' : ''}`}
                            href={file.url}
                          >
                            <span className="dl-file-main">
                              <span className="dl-file-label">
                                {file.label}
                                {isRecommended && <em>Disarankan</em>}
                              </span>
                              {file.detail && <span className="dl-file-detail">{file.detail}</span>}
                            </span>
                            <span className="dl-file-side">
                              {formatSize(file.size) && (
                                <span className="dl-file-size">{formatSize(file.size)}</span>
                              )}
                              <span className="dl-file-action">
                                <Download className="h-3 w-3" aria-hidden="true" />
                                Unduh
                              </span>
                            </span>
                          </a>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </>
        )}

        <p className="dl-hint">
          Kalau tombol unduhan tidak berjalan, buka{' '}
          <a href={releaseUrl} target="_blank" rel="noopener noreferrer">
            halaman rilis di GitHub
          </a>
          .
        </p>
      </section>

      <section className="dl-section dl-split" id="pasang" aria-labelledby="download-install-title">
        <div className="dl-split-intro">
          <div className="dl-section-head">
            <p className="kicker">Panduan</p>
            <h2 id="download-install-title">Sebelum memasang.</h2>
            <p>
              Paket desktop belum ditandatangani. Windows dan macOS akan menampilkan
              peringatan saat pertama dibuka; ini normal untuk rilis ini.
            </p>
          </div>
          <p className="dl-hint">
            Cocokkan SHA-256 file dengan{' '}
            <a href={checksums.all || CHECKSUM_DESKTOP} target="_blank" rel="noopener noreferrer">
              checksum desktop
            </a>{' '}
            atau{' '}
            <a href={checksums.apk || CHECKSUM_ANDROID} target="_blank" rel="noopener noreferrer">
              checksum Android
            </a>{' '}
            sebelum memasang.
          </p>
        </div>

        <div className="dl-accordion">
          <AccordionItem index="01" title="Windows">
            <p>
              <strong>Installer .exe</strong> adalah pilihan termudah. Jalankan file,
              ikuti wizard, lalu buka ToonAmora dari Start Menu. Kalau SmartScreen
              muncul, pilih <strong>More info</strong>, lalu <strong>Run anyway</strong>.
            </p>
            <p>
              <strong>MSI</strong> juga memakai wizard installer. <strong>Zip portable</strong>{' '}
              tidak perlu instalasi: ekstrak ke folder biasa, lalu jalankan{' '}
              <code>toonamora-desktop.exe</code>. <strong>Exe langsung</strong> bisa
              dijalankan tanpa installer, tetapi tetap memicu peringatan yang sama.
            </p>
            <p>Dibutuhkan Windows 10 atau 11 64-bit. Kalau ragu, pakai installer .exe.</p>
          </AccordionItem>

          <AccordionItem index="02" title="macOS">
            <p>
              Cek chip lewat menu Apple → <strong>About This Mac</strong>. Pilih DMG
              universal kalau kamu tidak yakin; DMG Apple Silicon dan Intel lebih kecil
              dan hanya jalan di arsitektur yang sesuai.
            </p>
            <p>
              Buka DMG, seret ToonAmora ke folder Applications, lalu keluarkan DMG.
              Saat pertama dibuka, klik kanan ToonAmora di Finder, pilih{' '}
              <strong>Open</strong>, lalu <strong>Open</strong> sekali lagi. Kalau
              peringatan muncul lagi, buka System Settings → Privacy &amp; Security,
              lalu pilih <strong>Open Anyway</strong>.
            </p>
            <p>
              Untuk paket zip, ekstrak dulu, pindahkan <code>.app</code> ke Applications,
              lalu ikuti langkah pertama tadi. Kalau macOS bilang aplikasi rusak padahal
              checksum cocok, hapus tanda karantina:
            </p>
            <pre><code>{`xattr -dr com.apple.quarantine \\
  /Applications/ToonAmora.app`}</code></pre>
          </AccordionItem>

          <AccordionItem index="03" title="Linux">
            <p>
              <strong>AppImage</strong> paling praktis dan jalan di semua distro x86_64.
              Beri izin eksekusi, lalu jalankan:
            </p>
            <pre><code>{`chmod +x ToonAmora_*.AppImage
./ToonAmora_*.AppImage`}</code></pre>
            <p>
              Kalau muncul error FUSE, pasang paket FUSE 2 dari repo distro atau jalankan
              dengan <code>--appimage-extract-and-run</code>.
            </p>
            <p>Paket distro dipasang lewat package manager masing-masing:</p>
            <pre><code>{`# Debian, Ubuntu, Mint
sudo apt install ./ToonAmora_*.deb

# Fedora, openSUSE
sudo dnf install ./ToonAmora-*.rpm

# Arch, Manjaro
sudo pacman -U \\
  toonamora-bin-*.pkg.tar.zst`}</code></pre>
            <p>
              Tar.gz portable cukup diekstrak lalu dijalankan. Semua paket Linux butuh
              WebKitGTK 4.1 dan GTK 3; deb, rpm, dan paket Arch menariknya otomatis,
              sedangkan tar.gz perlu dipastikan sendiri.
            </p>
          </AccordionItem>

          <AccordionItem index="04" title="Android">
            <p>
              Butuh Android 7.0 atau lebih baru. Pilih universal kalau ragu; arm64-v8a
              untuk HP 64-bit modern, armeabi-v7a untuk HP 32-bit lama, dan x86_64 hanya
              untuk emulator. Versi x86_64 masih eksperimental.
            </p>
            <p>
              Buka APK dari browser atau file manager. Di Android 8 ke atas, izinkan
              aplikasi itu memasang dari sumber tidak dikenal, lalu tekan{' '}
              <strong>Install</strong>. Kalau Play Protect memperingatkan, lanjutkan hanya
              setelah checksum cocok.
            </p>
            <p>
              Pembaruan berikutnya lewat <strong>Pengaturan → Periksa pembaruan</strong>{' '}
              di aplikasi. Kalau kamu masih memakai v0.1.8 atau lebih lama, uninstall dulu
              karena tanda tangannya berbeda. Bookmark, riwayat, dan unduhan lokal ikut
              terhapus, jadi cadangkan dulu.
            </p>
          </AccordionItem>
        </div>
      </section>

      <section className="dl-section dl-split" id="faq" aria-labelledby="download-faq-title">
        <div className="dl-split-intro">
          <div className="dl-section-head">
            <p className="kicker">Pertanyaan</p>
            <h2 id="download-faq-title">Yang sering ditanyakan.</h2>
            <p>Hal yang sering ditanyakan sebelum memasang ToonAmora.</p>
          </div>
        </div>

        <div className="dl-accordion">
          <AccordionItem index="01" title="APK mana yang harus saya pilih?">
            <p>
              Pilih APK universal kalau ragu. Arm64-v8a untuk HP 64-bit modern,
              armeabi-v7a untuk HP 32-bit, dan x86_64 hanya untuk emulator.
            </p>
          </AccordionItem>
          <AccordionItem index="02" title="Kenapa aplikasi desktop memicu peringatan?">
            <p>
              Paket desktop belum ditandatangani dengan sertifikat Windows atau Apple
              Developer. SmartScreen dan Gatekeeper akan memperingatkan file yang belum
              dikenal. Unduh dari halaman rilis resmi dan cocokkan checksum sebelum
              menjalankannya.
            </p>
          </AccordionItem>
          <AccordionItem index="03" title="Apakah katalog manga diunduh terpisah?">
            <p>
              Ya. Katalog manga, manhwa, dan manhua tidak tertanam di paket agar APK dan
              aplikasi desktop lebih kecil. Saat pertama jalan, aplikasi mengunduh
              play.db.omz sekali dari rilis catalog-data dengan progres dan verifikasi
              SHA-256, lalu menyimpannya di folder data. Setelah itu aplikasi bisa dibuka
              tanpa internet; instalasi lama yang sudah punya katalog tidak mengunduh
              ulang.
            </p>
          </AccordionItem>
          <AccordionItem index="04" title="Apakah halaman ini mengumpulkan data?">
            <p>
              Tidak ada analytics atau cookie pelacak. Hanya pilihan tema yang disimpan
              di localStorage browser kamu.
            </p>
          </AccordionItem>
        </div>
      </section>

      <section className="dl-section dl-split" id="sumber" aria-labelledby="download-source-title">
        <div className="dl-split-intro">
          <div className="dl-section-head">
            <p className="kicker">Sumber</p>
            <h2 id="download-source-title">Rilis dan kode.</h2>
            <p>
              ToonAmora adalah perangkat lunak bebas. Kode sumber, catatan rilis, dan
              checksum tersedia di GitHub.
            </p>
          </div>
        </div>

        <ul className="dl-source-list">
          {sourceLinks.map((link) => {
            const external = link.href.startsWith('http');
            return (
              <li key={link.label}>
                <a
                  href={link.href}
                  {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                >
                  <span className="dl-source-label">{link.label}</span>
                  <span className="dl-source-meta">
                    {link.meta}
                    {external && <ExternalLink aria-hidden="true" />}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </section>
      </div>
    </main>
  );
}

export default function DownloadApp() {
  // Halaman ini hanya untuk web publik. Di aplikasi native/desktop halaman
  // unduh tidak relevan karena aplikasinya sudah terpasang.
  if (supportsOfflineDownloads()) {
    return <Navigate to="/" replace />;
  }
  return <DownloadPage />;
}
