import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Cloud,
  Info,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  Unlink,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { useSync } from '../lib/syncContext';
import {
  clearMalSyncMap,
  disconnectMal,
  malUsesSystemBrowser,
  refreshMalStatus,
  startMalConnect,
  syncMalNow,
  useMalState,
} from '../lib/mal';
import { openExternallyUrl } from '../lib/externalLink';
import { SetupNotice } from '../components/auth/AuthFields';
import DiamondAvatar from '../components/DiamondAvatar';
import BackIcon from '../components/BackIcon';
import '../Auth.css';

const PHASE_LABEL = {
  idle: 'Siap',
  syncing: 'Menyinkronkan…',
  synced: 'Tersinkron',
  offline: 'Menunggu koneksi',
  error: 'Perlu perhatian',
};

const MAL_REASON_TEXT = {
  denied: 'Akses ke MyAnimeList dibatalkan.',
  oauth: 'MyAnimeList menolak permintaan otorisasi.',
  state: 'Sesi koneksi MyAnimeList sudah kedaluwarsa. Coba hubungkan ulang.',
  token: 'Gagal menyelesaikan token MyAnimeList. Coba lagi.',
  profile: 'Profil MyAnimeList tidak dapat dibaca. Coba lagi.',
  config: 'Integrasi MyAnimeList belum dikonfigurasi di server.',
  rate: 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.',
  server: 'Terjadi kesalahan saat menghubungkan MyAnimeList.',
};

function formatMalResult(result) {
  if (!result) return 'Belum ada';
  if (result.empty) return 'Tidak ada progres baru';
  const parts = [];
  if (result.synced) parts.push(`${result.synced} diperbarui`);
  if (result.skipped) parts.push(`${result.skipped} dilewati`);
  if (result.failed) parts.push(`${result.failed} gagal`);
  return parts.length ? parts.join(', ') : 'Tidak ada perubahan';
}

function formatRelative(timestamp) {
  if (!timestamp) return 'Belum pernah';
  const diff = Math.max(0, Date.now() - timestamp);
  if (diff < 60_000) return 'Baru saja';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return new Date(timestamp).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function Account() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    user,
    loading,
    configured,
    username,
    displayName,
    initial,
    signOut,
    updatePassword,
  } = useAuth();
  const sync = useSync();
  const mal = useMalState();

  const [busy, setBusy] = useState('');
  const [malBusy, setMalBusy] = useState('');
  const [error, setError] = useState(() => {
    if (searchParams.get('mal') !== 'error') return '';
    const reason = searchParams.get('reason') || '';
    return MAL_REASON_TEXT[reason] || 'Gagal menghubungkan MyAnimeList. Coba lagi.';
  });
  const [notice, setNotice] = useState(() => {
    if (searchParams.get('mal') === 'connected') {
      return 'MyAnimeList berhasil dihubungkan. Progres baca akan disinkronkan otomatis.';
    }
    return searchParams.get('welcome') === '1' ? 'Akun dibuat. Data lokalmu mulai disinkronkan.' : '';
  });
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');
  const [, setTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (loading || !searchParams.has('mal') || !user?.id) return;
    const malParam = searchParams.get('mal');
    if (malParam === 'connected') {
      setError('');
      setNotice('MyAnimeList berhasil dihubungkan. Progres baca akan disinkronkan otomatis.');
      clearMalSyncMap(user.id);
      refreshMalStatus(user.id, { silent: true }).then(() => {
        if (malUsesSystemBrowser()) {
          return syncMalNow(user.id, { forceAll: true });
        }
        return null;
      }).catch(() => {});
    } else if (malParam === 'error') {
      const reason = searchParams.get('reason') || '';
      setNotice('');
      setError(MAL_REASON_TEXT[reason] || 'Gagal menghubungkan MyAnimeList. Coba lagi.');
    }
    const next = new URLSearchParams(searchParams);
    next.delete('mal');
    next.delete('reason');
    const query = next.toString();
    navigate(`/akun${query ? `?${query}` : ''}`, { replace: true });
  }, [loading, navigate, searchParams, user?.id]);

  const memberSince = useMemo(() => {
    if (!user?.created_at) return '—';
    return new Date(user.created_at).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, [user?.created_at]);

  if (!configured) {
    return (
      <main className="account-page">
        <div className="account-card account-setup-card">
          <p className="kicker">Akun</p>
          <h1 className="page-title">Login belum dikonfigurasi</h1>
          <SetupNotice />
          <p className="account-muted">
            Reader tetap bisa dipakai tanpa akun. Setelah kredensial Supabase
            diisi dan build ulang, halaman masuk dan sinkronisasi akan aktif.
          </p>
          <Link to="/" className="btn-primary"><BackIcon /> Kembali ke beranda</Link>
        </div>
      </main>
    );
  }

  if (loading) {
    return (
      <main className="account-page" aria-busy="true">
        <div className="account-card account-setup-card">
          <p className="account-muted">Memeriksa sesi…</p>
        </div>
      </main>
    );
  }

  if (!user) {
    return <Navigate to="/masuk?next=/akun" replace />;
  }

  const syncing = sync.phase === 'syncing';
  const malSyncing = mal.phase === 'syncing';
  const malInitial = (mal.malUsername || 'M').trim().slice(0, 1).toUpperCase();

  let malStatusClass = 'idle';
  let malStatusLabel = 'Belum terhubung';
  if (!mal.loaded) {
    malStatusClass = 'checking';
    malStatusLabel = 'Memeriksa…';
  } else if (!mal.configured) {
    malStatusLabel = 'Tidak tersedia';
  } else if (malSyncing) {
    malStatusClass = 'syncing';
    malStatusLabel = 'Menyinkronkan…';
  } else if (mal.phase === 'checking') {
    malStatusClass = 'checking';
    malStatusLabel = 'Memeriksa…';
  } else if (mal.needsReauth) {
    malStatusClass = 'error';
    malStatusLabel = 'Perlu dihubungkan ulang';
  } else if (mal.error || mal.lastSyncError) {
    malStatusClass = 'error';
    malStatusLabel = 'Perlu perhatian';
  } else if (mal.connected) {
    malStatusClass = 'synced';
    malStatusLabel = 'Terhubung';
  }

  async function handleSync() {
    setError('');
    setNotice('');
    await sync.syncNow();
  }

  async function handleLogout() {
    setError('');
    if (sync.pending > 0) {
      const ok = window.confirm(
        `${sync.pending} perubahan belum terkirim. Keluar sekarang? Data tetap tersimpan di perangkat dan dikirim saat kamu masuk lagi.`,
      );
      if (!ok) return;
    }

    setBusy('logout');
    try {
      // Jangan menahan logout kalau jaringan lambat. Sisa perubahan tetap di
      // perangkat dan akan dikirim saat akun ini masuk lagi.
      await Promise.race([
        sync.syncNow(),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]);
      await signOut();
      navigate('/', { replace: true });
    } catch (logoutError) {
      setError(logoutError.message);
    } finally {
      setBusy('');
    }
  }

  async function handleMalConnect() {
    setError('');
    setNotice('');
    setMalBusy('connect');
    try {
      const url = await startMalConnect(user.id);
      if (malUsesSystemBrowser()) {
        if (!(await openExternallyUrl(url))) {
          setError('Tidak dapat membuka browser untuk menghubungkan MyAnimeList.');
        }
      } else {
        window.location.assign(url);
      }
    } catch {
      // Pesan kesalahan ditampilkan di bagian MyAnimeList.
    } finally {
      setMalBusy('');
    }
  }

  async function handleMalSync() {
    setError('');
    setNotice('');
    setMalBusy('sync');
    try {
      await syncMalNow(user.id, { forceAll: true });
    } catch {
      // Status error sudah ditampilkan di bagian MyAnimeList.
    } finally {
      setMalBusy('');
    }
  }

  async function handleMalDisconnect() {
    const ok = window.confirm(
      'Putuskan koneksi MyAnimeList? Progres yang sudah ada di MyAnimeList tidak dihapus.',
    );
    if (!ok) return;
    setError('');
    setNotice('');
    setMalBusy('disconnect');
    try {
      await disconnectMal(user.id);
      setNotice('Koneksi MyAnimeList diputuskan.');
    } catch {
      // Pesan kesalahan ditampilkan di bagian MyAnimeList.
    } finally {
      setMalBusy('');
    }
  }

  async function handleMalRefresh() {
    setError('');
    setMalBusy('refresh');
    try {
      await refreshMalStatus(user.id);
    } finally {
      setMalBusy('');
    }
  }

  async function handlePassword(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setPasswordError('');
    setPasswordNotice('');

    if (password.length < 6) {
      setPasswordError('Kata sandi minimal 6 karakter.');
      return;
    }
    if (password !== confirm) {
      setPasswordError('Konfirmasi kata sandi belum sama.');
      return;
    }

    setBusy('password');
    try {
      await updatePassword(password);
      setPassword('');
      setConfirm('');
      setPasswordOpen(false);
      setPasswordNotice('Kata sandi diperbarui. Gunakan kata sandi baru saat masuk berikutnya.');
    } catch (err) {
      setPasswordError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <main className="account-page">
      <header className="account-head">
        <p className="kicker">Akun</p>
        <h1 className="page-title">Profil &amp; sinkronisasi</h1>
        <p className="page-lede">
          Atur akun dan pantau data yang ikut pindah perangkat.
        </p>
      </header>

      {notice ? (
        <div className="account-alert is-success" role="status">
          <CheckCircle2 aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}
      {error ? (
        <div className="account-alert is-error" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="account-layout">
        <aside className="account-aside" aria-labelledby="account-profile-name">
          <div className="account-profile">
            <DiamondAvatar className="account-avatar" tone="solid">
              {initial}
            </DiamondAvatar>
            <div className="account-identity">
              <h2 id="account-profile-name">
                {username ? `@${username}` : displayName}
              </h2>
            </div>
          </div>
          <p className="account-since">
            Anggota sejak <strong>{memberSince}</strong>
          </p>

          <dl className="account-stats" aria-label="Ringkasan data tersinkron">
            <div>
              <dt>Bookmark</dt>
              <dd>{sync.summary.bookmarks}</dd>
            </div>
            <div>
              <dt>Riwayat</dt>
              <dd>{sync.summary.history}</dd>
            </div>
            <div>
              <dt>Chapter dibaca</dt>
              <dd>{sync.summary.chapters}</dd>
            </div>
          </dl>
        </aside>

        <div className="account-main">
          <section className="account-section" aria-labelledby="account-sync-title">
            <div className="account-section-head">
              <h2 id="account-sync-title">Sinkronisasi</h2>
            </div>

            {mal.supported ? (
              <article
                className="account-service"
                aria-labelledby="account-mal"
                aria-busy={malSyncing || malBusy !== '' ? 'true' : undefined}
              >
                <header className="account-service-head">
                  <span className="account-service-icon" aria-hidden="true">
                    <Link2 />
                  </span>
                  <div className="account-service-name">
                    <h3 id="account-mal">MyAnimeList</h3>
                    <p>Sinkronisasi progres baca</p>
                  </div>
                  <span
                    className={`account-status is-${malStatusClass}`}
                    role="status"
                    aria-live="polite"
                  >
                    <span className="account-status-mark" aria-hidden="true" />
                    {malStatusLabel}
                  </span>
                </header>

                {!mal.loaded ? (
                  <p className="account-muted account-inline-loading">
                    <Loader2 className="auth-spin" aria-hidden="true" />
                    <span>Memeriksa koneksi MyAnimeList…</span>
                  </p>
                ) : !mal.configured ? (
                  <p className="account-muted account-service-copy">
                    Integrasi MyAnimeList belum tersedia di server ini.
                  </p>
                ) : mal.connected ? (
                  <>
                    <div className="account-linked">
                      <DiamondAvatar className="account-linked-avatar">
                        {malInitial}
                      </DiamondAvatar>
                      <div className="account-linked-copy">
                        <span>Akun MyAnimeList</span>
                        <strong>{mal.malUsername || 'Terhubung'}</strong>
                      </div>
                    </div>

                    <dl className="account-meta-grid">
                      <div>
                        <dt>Terhubung</dt>
                        <dd>{formatRelative(mal.connectedAt)}</dd>
                      </div>
                      <div>
                        <dt>Terakhir sinkron</dt>
                        <dd>{formatRelative(mal.lastSyncAt)}</dd>
                      </div>
                      <div className="account-meta-wide">
                        <dt>Hasil sinkron terakhir</dt>
                        <dd>{formatMalResult(mal.lastResult)}</dd>
                      </div>
                    </dl>

                    {mal.lastSyncError || mal.error ? (
                      <div className="account-inline-errors">
                        {mal.lastSyncError ? (
                          <p className="account-inline-error">
                            <CircleAlert aria-hidden="true" />
                            <span>{mal.lastSyncError}</span>
                          </p>
                        ) : null}
                        {mal.error ? (
                          <p className="account-inline-error" role="alert">
                            <CircleAlert aria-hidden="true" />
                            <span>{mal.error}</span>
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="account-service-actions">
                      <button
                        type="button"
                        className="btn-primary account-primary"
                        onClick={handleMalSync}
                        disabled={malBusy !== '' || malSyncing}
                      >
                        <RefreshCw
                          className={malSyncing ? 'auth-spin' : undefined}
                          aria-hidden="true"
                        />
                        {malSyncing ? 'Menyinkronkan…' : 'Sinkronkan ke MyAnimeList'}
                      </button>
                      <button
                        type="button"
                        className="account-link-danger"
                        onClick={handleMalDisconnect}
                        disabled={malBusy !== '' || malSyncing}
                      >
                        {malBusy === 'disconnect' ? (
                          <Loader2 className="auth-spin" aria-hidden="true" />
                        ) : (
                          <Unlink aria-hidden="true" />
                        )}
                        {malBusy === 'disconnect' ? 'Memutuskan…' : 'Putuskan koneksi'}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="account-muted account-service-copy">
                      {mal.needsReauth
                        ? 'Koneksi MyAnimeList sudah tidak berlaku. Hubungkan ulang untuk melanjutkan sinkronisasi.'
                        : 'Hubungkan akun MyAnimeList untuk mengirim progres chapter dari judul yang sudah kamu baca. Sinkronisasi berjalan otomatis setelah chapter ditandai terbaca.'}
                    </p>
                    {mal.error ? (
                      <p className="account-inline-error" role="alert">
                        <CircleAlert aria-hidden="true" />
                        <span>{mal.error}</span>
                      </p>
                    ) : null}
                    <div className="account-service-actions">
                      <button
                        type="button"
                        className="btn-primary account-primary"
                        onClick={handleMalConnect}
                        disabled={malBusy !== ''}
                      >
                        {malBusy === 'connect' ? (
                          <Loader2 className="auth-spin" aria-hidden="true" />
                        ) : (
                          <Link2 aria-hidden="true" />
                        )}
                        {malBusy === 'connect'
                          ? 'Mengarahkan…'
                          : mal.needsReauth
                            ? 'Hubungkan ulang'
                            : 'Hubungkan MyAnimeList'}
                      </button>
                      {mal.error ? (
                        <button
                          type="button"
                          className="btn-secondary account-secondary"
                          onClick={handleMalRefresh}
                          disabled={malBusy !== ''}
                        >
                          <RefreshCw
                            className={malBusy === 'refresh' ? 'auth-spin' : undefined}
                            aria-hidden="true"
                          />
                          Periksa lagi
                        </button>
                      ) : null}
                    </div>
                  </>
                )}

                {mal.loaded && mal.configured ? (
                  <details className="account-disclosure">
                    <summary>
                      <Info aria-hidden="true" />
                      <span>Cara kerja &amp; batas sinkronisasi</span>
                      <ChevronDown className="account-disclosure-chevron" aria-hidden="true" />
                    </summary>
                    <p className="account-mal-note">
                      Hanya judul dengan progres baca yang dikirim ke MyAnimeList dengan
                      status reading atau completed. Judul yang belum cocok atau sudah
                      selesai di MyAnimeList dilewati, dan progres di MyAnimeList tidak
                      pernah diturunkan.
                      {mal.connected
                        ? ' Memutuskan koneksi tidak menghapus progres di MyAnimeList.'
                        : ''}
                    </p>
                  </details>
                ) : null}
              </article>
            ) : null}

            <div className="account-sync">
              <span className="account-row-icon account-sync-icon" aria-hidden="true">
                <Cloud />
              </span>
              <div className="account-sync-copy">
                <div className="account-sync-title">
                  <h3>Akun ToonAmora</h3>
                  <span
                    className={`account-status is-${sync.phase}`}
                    role="status"
                    aria-live="polite"
                  >
                    <span className="account-status-mark" aria-hidden="true" />
                    {PHASE_LABEL[sync.phase] || 'Siap'}
                  </span>
                </div>
                <p className="account-sync-desc">Bookmark, riwayat, dan pengaturan</p>
                <div className="account-sync-meta">
                  <p className="account-sync-line">
                    <span>
                      Terakhir sync: <strong>{formatRelative(sync.lastSyncAt)}</strong>
                    </span>
                  </p>
                  {sync.pending > 0 ? (
                    <p className="account-sync-line is-pending">
                      {sync.pending} perubahan menunggu dikirim
                    </p>
                  ) : (
                    <p className="account-sync-line">Semua perubahan lokal sudah terkirim.</p>
                  )}
                  {sync.error ? (
                    <p className="account-inline-error" role="alert">
                      <CircleAlert aria-hidden="true" />
                      <span>{sync.error}</span>
                    </p>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                className="btn-secondary account-sync-btn"
                onClick={handleSync}
                disabled={syncing}
              >
                <RefreshCw className={syncing ? 'auth-spin' : undefined} aria-hidden="true" />
                {syncing ? 'Menyinkronkan…' : 'Sinkronkan data akun'}
              </button>
            </div>
          </section>

          <section className="account-section" aria-labelledby="account-security">
            <div className="account-section-head">
              <h2 id="account-security">Keamanan &amp; perangkat</h2>
            </div>

            <div className="account-settings">
              <div className="account-setting">
                <div className="account-setting-head">
                  <span className="account-row-icon" aria-hidden="true">
                    <KeyRound />
                  </span>
                  <div className="account-setting-copy">
                    <h3>Kata sandi</h3>
                    <p>
                      Tanpa email pemulihan. Kalau lupa, kata sandi tidak bisa
                      dipulihkan otomatis.
                    </p>
                  </div>
                  {!passwordOpen ? (
                    <button
                      type="button"
                      className="btn-secondary account-setting-action"
                      onClick={() => {
                        setPasswordOpen(true);
                        setPasswordError('');
                        setPasswordNotice('');
                      }}
                    >
                      Ubah kata sandi
                    </button>
                  ) : null}
                </div>

                {passwordNotice ? (
                  <p className="account-inline-success" role="status">
                    <CheckCircle2 aria-hidden="true" />
                    <span>{passwordNotice}</span>
                  </p>
                ) : null}

                {passwordOpen ? (
                  <form className="account-form" onSubmit={handlePassword} noValidate>
                    <div className="account-form-fields">
                      <label className="account-label" htmlFor="account-password">
                        Kata sandi baru
                        <input
                          id="account-password"
                          type="password"
                          className="account-input"
                          value={password}
                          onChange={(event) => {
                            setPassword(event.target.value);
                            if (passwordError) setPasswordError('');
                          }}
                          autoComplete="new-password"
                          placeholder="Minimal 6 karakter"
                          aria-invalid={passwordError ? 'true' : undefined}
                          disabled={busy === 'password'}
                        />
                      </label>
                      <label className="account-label" htmlFor="account-confirm">
                        Ulangi kata sandi baru
                        <input
                          id="account-confirm"
                          type="password"
                          className="account-input"
                          value={confirm}
                          onChange={(event) => {
                            setConfirm(event.target.value);
                            if (passwordError) setPasswordError('');
                          }}
                          autoComplete="new-password"
                          placeholder="Ketik ulang"
                          aria-invalid={passwordError ? 'true' : undefined}
                          disabled={busy === 'password'}
                        />
                      </label>
                    </div>
                    {passwordError ? (
                      <p className="account-inline-error" role="alert">
                        <CircleAlert aria-hidden="true" />
                        <span>{passwordError}</span>
                      </p>
                    ) : null}
                    <div className="account-form-actions">
                      <button type="submit" className="btn-primary" disabled={busy === 'password'}>
                        <KeyRound aria-hidden="true" />
                        {busy === 'password' ? 'Menyimpan…' : 'Simpan kata sandi'}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          setPasswordOpen(false);
                          setPassword('');
                          setConfirm('');
                          setPasswordError('');
                        }}
                        disabled={busy === 'password'}
                      >
                        Batal
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>

              <details className="account-setting account-setting--device">
                <summary>
                  <span className="account-row-icon" aria-hidden="true">
                    <MonitorSmartphone />
                  </span>
                  <span className="account-setting-copy">
                    <span className="account-setting-title">Perangkat ini</span>
                    <span className="account-setting-sub">Mode offline &amp; data lokal</span>
                  </span>
                  <ChevronDown className="account-disclosure-chevron" aria-hidden="true" />
                </summary>
                <div className="account-setting-body">
                  <p>
                    Bookmark dan riwayat tetap bisa dibaca tanpa internet. Perubahan
                    disimpan lokal dulu, lalu dikirim ke akun saat online.
                  </p>
                  <p className="account-fine">
                    {sync.summary.settings} pengaturan ikut tersinkron. File chapter
                    offline dan cache gambar tetap di perangkat ini.
                  </p>
                </div>
              </details>
            </div>
          </section>

          <section className="account-signout" aria-label="Keluar dari perangkat">
            <button
              type="button"
              className="account-signout-btn"
              onClick={handleLogout}
              disabled={busy === 'logout'}
            >
              <LogOut aria-hidden="true" />
              <span>{busy === 'logout' ? 'Menyimpan…' : 'Keluar dari perangkat ini'}</span>
            </button>
            <p className="account-fine">
              Hanya perangkat ini yang keluar. Sesi di HP lain tetap aktif dan data
              lokal tidak dihapus.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
