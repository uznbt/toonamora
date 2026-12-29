import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  CircleAlert,
  Cloud,
  Info,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  ShieldCheck,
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

      <div className="account-stack">
        <section className="account-card account-profile-card" aria-labelledby="account-profile-name">
          <div className="account-profile">
            <DiamondAvatar className="account-avatar">{initial}</DiamondAvatar>
            <div className="account-identity">
              <h2 id="account-profile-name">{displayName}</h2>
              <p className="account-email">@{username}</p>
            </div>
            <span className="account-status is-synced account-active">
              <span className="account-status-mark" aria-hidden="true" />
              Akun aktif
            </span>
          </div>

          <dl className="account-facts">
            <div>
              <dt>Anggota sejak</dt>
              <dd>{memberSince}</dd>
            </div>
            <div>
              <dt>Perangkat ini</dt>
              <dd>{sync.deviceId ? sync.deviceId.slice(0, 8) : '—'}</dd>
            </div>
          </dl>

          <div className="account-profile-foot">
            <button
              type="button"
              className="account-logout"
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
          </div>
        </section>

        <section className="account-card" aria-labelledby="account-sync">
          <div className="account-card-head">
            <span className="account-card-icon" aria-hidden="true">
              <Cloud />
            </span>
            <div className="account-card-title">
              <h2 id="account-sync">Sinkronisasi akun</h2>
              <p>Bookmark, riwayat, dan pengaturan</p>
            </div>
            <span
              className={`account-status is-${sync.phase}`}
              role="status"
              aria-live="polite"
            >
              <span className="account-status-mark" aria-hidden="true" />
              {PHASE_LABEL[sync.phase] || 'Siap'}
            </span>
          </div>

          <div className="account-stats" role="group" aria-label="Ringkasan data tersinkron">
            <div>
              <strong>{sync.summary.bookmarks}</strong>
              <span>Bookmark</span>
            </div>
            <div>
              <strong>{sync.summary.history}</strong>
              <span>Riwayat</span>
            </div>
            <div>
              <strong>{sync.summary.chapters}</strong>
              <span>Chapter terbaca</span>
            </div>
          </div>

          <div className="account-sync-meta">
            <p>
              <Cloud aria-hidden="true" />
              <span>
                Terakhir sync: <strong>{formatRelative(sync.lastSyncAt)}</strong>
              </span>
            </p>
            {sync.pending > 0 ? (
              <p className="is-pending">{sync.pending} perubahan menunggu dikirim</p>
            ) : (
              <p>Semua perubahan lokal sudah terkirim.</p>
            )}
            {sync.error ? (
              <p className="is-error" role="alert">
                <CircleAlert aria-hidden="true" />
                <span>{sync.error}</span>
              </p>
            ) : null}
          </div>

          <div className="account-actions">
            <button
              type="button"
              className="btn-secondary account-btn"
              onClick={handleSync}
              disabled={syncing}
            >
              <RefreshCw className={syncing ? 'auth-spin' : undefined} aria-hidden="true" />
              {syncing ? 'Menyinkronkan…' : 'Sinkronkan data akun'}
            </button>
          </div>
        </section>


        {mal.supported ? (
          <section
            className="account-card"
            aria-labelledby="account-mal"
            aria-busy={malSyncing || malBusy !== '' ? 'true' : undefined}
          >
            <div className="account-card-head">
              <span className="account-card-icon" aria-hidden="true">
                <Link2 />
              </span>
              <div className="account-card-title">
                <h2 id="account-mal">MyAnimeList</h2>
                <p>Progres baca</p>
              </div>
              <span
                className={`account-status is-${malStatusClass}`}
                role="status"
                aria-live="polite"
              >
                <span className="account-status-mark" aria-hidden="true" />
                {malStatusLabel}
              </span>
            </div>

            {!mal.loaded ? (
              <p className="account-muted account-inline-loading">
                <Loader2 className="auth-spin" aria-hidden="true" />
                <span>Memeriksa koneksi MyAnimeList…</span>
              </p>
            ) : !mal.configured ? (
              <p className="account-muted">
                Integrasi MyAnimeList belum tersedia di server ini.
              </p>
            ) : mal.connected ? (
              <>
                <div className="account-connected">
                  <DiamondAvatar className="account-connected-avatar">
                    {malInitial}
                  </DiamondAvatar>
                  <div className="account-connected-copy">
                    <span>Akun MyAnimeList</span>
                    <strong>{mal.malUsername || 'Terhubung'}</strong>
                  </div>
                </div>

                <dl className="account-meta-list">
                  <div>
                    <dt>Terhubung</dt>
                    <dd>{formatRelative(mal.connectedAt)}</dd>
                  </div>
                  <div>
                    <dt>Terakhir sinkron</dt>
                    <dd>{formatRelative(mal.lastSyncAt)}</dd>
                  </div>
                  <div>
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

                <div className="account-actions">
                  <button
                    type="button"
                    className="btn-primary account-btn"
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
                    className="account-danger-btn"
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
                <p className="account-muted">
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
                <div className="account-actions">
                  <button
                    type="button"
                    className="btn-primary account-btn"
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
                      className="btn-secondary account-btn"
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
              <p className="account-fine account-mal-note">
                <Info aria-hidden="true" />
                <span>
                  Hanya judul dengan progres baca yang dikirim ke MyAnimeList dengan
                  status reading atau completed. Judul yang belum cocok atau sudah
                  selesai di MyAnimeList dilewati, dan progres di MyAnimeList tidak
                  pernah diturunkan.
                  {mal.connected
                    ? ' Memutuskan koneksi tidak menghapus progres di MyAnimeList.'
                    : ''}
                </span>
              </p>
            ) : null}
          </section>
        ) : null}

        <section className="account-card" aria-labelledby="account-security">
          <div className="account-card-head">
            <span className="account-card-icon" aria-hidden="true">
              <ShieldCheck />
            </span>
            <div className="account-card-title">
              <h2 id="account-security">Keamanan</h2>
              <p>Kata sandi</p>
            </div>
          </div>

          {passwordOpen ? (
            <form className="account-form" onSubmit={handlePassword} noValidate>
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
          ) : (
            <>
              <p className="account-muted">
                Ganti kata sandi kapan saja. Akun ini tidak memakai email,
                jadi tidak ada pemulihan otomatis kalau kata sandi lupa.
              </p>
              {passwordNotice ? (
                <p className="account-inline-success" role="status">
                  <CheckCircle2 aria-hidden="true" />
                  <span>{passwordNotice}</span>
                </p>
              ) : null}
              <div className="account-actions">
                <button
                  type="button"
                  className="btn-secondary account-btn"
                  onClick={() => {
                    setPasswordOpen(true);
                    setPasswordError('');
                    setPasswordNotice('');
                  }}
                >
                  <KeyRound aria-hidden="true" />
                  Ubah kata sandi
                </button>
              </div>
            </>
          )}
        </section>

        <section className="account-card" aria-labelledby="account-device">
          <div className="account-card-head">
            <span className="account-card-icon" aria-hidden="true">
              <MonitorSmartphone />
            </span>
            <div className="account-card-title">
              <h2 id="account-device">Perangkat</h2>
              <p>Data lokal</p>
            </div>
          </div>
          <p className="account-muted">
            Bookmark dan riwayat tetap bisa dibaca tanpa internet. Perubahan
            disimpan lokal dulu, lalu dikirim ke akun saat online. File
            chapter offline tidak ikut disinkronkan.
          </p>
          <p className="account-fine">
            {sync.summary.settings} pengaturan ikut disinkronkan. Cache gambar
            dan unduhan chapter tetap di perangkat ini.
          </p>
        </section>
      </div>
    </main>
  );
}
