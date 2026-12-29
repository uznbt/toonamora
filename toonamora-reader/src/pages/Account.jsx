import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Cloud,
  Download,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  Unlink,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { useSync } from '../lib/syncContext';
import {
  clearMalSyncMap,
  disconnectMal,
  importMalList,
  malUsesSystemBrowser,
  refreshMalItems,
  refreshMalStatus,
  saveMalMapping,
  startMalConnect,
  syncMalNow,
  useMalState,
} from '../lib/mal';
import { openExternallyUrl } from '../lib/externalLink';
import { PasswordField, SetupNotice } from '../components/auth/AuthFields';
import DiamondAvatar from '../components/DiamondAvatar';
import RailDiamond from '../components/RailDiamond';
import BackIcon from '../components/BackIcon';
import useMediaQuery from '../lib/useMediaQuery';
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
  if (result.imported) parts.push(`${result.imported} diimpor dari MAL`);
  if (result.skipped) parts.push(`${result.skipped} dilewati`);
  if (result.failed) parts.push(`${result.failed} gagal`);
  return parts.length ? parts.join(', ') : 'Tidak ada perubahan';
}

function malItemStatus(item) {
  if (item.mapping_status === 'unmatched' || item.reason === 'unmatched') {
    return { text: 'Tidak tersedia di MAL', tone: 'warn' };
  }
  if (item.mapping_status === 'ambiguous' || item.reason === 'ambiguous') {
    return { text: 'Ambigu — pilih judul', tone: 'warn' };
  }
  if (item.result === 'failed') return { text: 'Gagal disinkronkan', tone: 'error' };
  if (item.result === 'imported') return { text: 'Diimpor dari MAL', tone: 'ok' };
  if (item.result === 'synced') return { text: 'Tersinkron', tone: 'ok' };
  if (item.reason === 'completed') return { text: 'Selesai di MAL', tone: 'muted' };
  if (item.reason === 'status_preserved') return { text: 'Status MAL dipertahankan', tone: 'muted' };
  if (item.reason === 'up_to_date') return { text: 'Sudah sama', tone: 'muted' };
  if (item.reason === 'unknown_title') return { text: 'Judul katalog tidak ditemukan', tone: 'warn' };
  return { text: 'Dilewati', tone: 'muted' };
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

export default function Account({ embedded = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const isPhone = useMediaQuery('(max-width: 767px)');
  const redirectToSettings = !embedded && !isPhone;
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
    if (!user?.id || !mal.loaded || !mal.connected) return;
    refreshMalItems(user.id);
  }, [user?.id, mal.loaded, mal.connected]);

  useEffect(() => {
    if (redirectToSettings || loading || !searchParams.has('mal') || !user?.id) return;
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
    if (embedded) next.set('section', 'akun');
    const query = next.toString();
    const basePath = embedded ? '/pengaturan' : '/akun';
    navigate(`${basePath}${query ? `?${query}` : ''}`, { replace: true });
  }, [embedded, loading, navigate, redirectToSettings, searchParams, user?.id]);

  const memberSince = useMemo(() => {
    if (!user?.created_at) return '—';
    return new Date(user.created_at).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, [user?.created_at]);

  if (redirectToSettings) {
    const params = new URLSearchParams(location.search);
    params.set('section', 'akun');
    return <Navigate to={`/pengaturan?${params.toString()}`} replace />;
  }

  const Root = embedded ? 'div' : 'main';
  const rootClass = `account-page${embedded ? ' is-embedded' : ''}`;

  if (!configured) {
    return (
      <Root className={rootClass}>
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
      </Root>
    );
  }

  if (loading) {
    return (
      <Root className={rootClass} aria-busy="true">
        <div className="account-card account-setup-card">
          <p className="account-muted">Memeriksa sesi…</p>
        </div>
      </Root>
    );
  }

  if (!user) {
    const nextPath = embedded ? '/pengaturan?section=akun' : '/akun';
    return <Navigate to={`/masuk?next=${encodeURIComponent(nextPath)}`} replace />;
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
    malStatusLabel = 'Hubungkan ulang';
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

  async function handleMalImport() {
    setError('');
    setNotice('');
    setMalBusy('import');
    try {
      const result = await importMalList(user.id);
      const parts = [];
      if (result.imported) parts.push(`${result.imported} judul diimpor`);
      if (result.ambiguous) parts.push(`${result.ambiguous} ambigu`);
      if (result.unmatched) parts.push(`${result.unmatched} tidak ditemukan di katalog`);
      setNotice(parts.length ? `Impor MyAnimeList selesai: ${parts.join(', ')}.` : 'Daftar MyAnimeList selesai diperiksa.');
    } catch {
      // Pesan kesalahan ditampilkan di bagian MyAnimeList.
    } finally {
      setMalBusy('');
    }
  }

  async function handleMalMapping(slug, malId) {
    setError('');
    setNotice('');
    setMalBusy(`mapping:${slug}:${malId}`);
    try {
      await saveMalMapping(user.id, slug, malId);
      await syncMalNow(user.id, { forceAll: true });
      setNotice('Pilihan judul MyAnimeList disimpan dan progres disinkronkan.');
    } catch (mappingError) {
      if (mappingError?.message) setError(mappingError.message);
    } finally {
      setMalBusy('');
    }
  }

  async function handleImportMapping(candidateSlug, malId) {
    setError('');
    setNotice('');
    setMalBusy(`mapping:${candidateSlug}:${malId}`);
    try {
      await saveMalMapping(user.id, candidateSlug, malId);
      const result = await importMalList(user.id);
      setNotice(`Pilihan judul disimpan. ${result.imported} judul diimpor dari MyAnimeList.`);
    } catch (mappingError) {
      if (mappingError?.message) setError(mappingError.message);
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
    <Root className={rootClass}>
      {!embedded ? <h1 className="account-sr-only">Akun</h1> : null}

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
          <DiamondAvatar className="account-avatar" tone="solid">
            {initial}
          </DiamondAvatar>
          <h2 id="account-profile-name" className="account-name">
            {username ? `@${username}` : displayName}
          </h2>
          <p className="account-since">
            Sejak <strong>{memberSince}</strong>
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
              <dt>Chapter</dt>
              <dd>{sync.summary.chapters}</dd>
            </div>
          </dl>
        </aside>

        <div className="account-main">
          <section className="account-section" aria-labelledby="account-sync-title">
            <h2 id="account-sync-title" className="account-section-title">
              Sinkronisasi
            </h2>

            {mal.supported ? (
              <article
                className="account-service"
                aria-labelledby="account-mal"
                aria-busy={malSyncing || malBusy !== '' ? 'true' : undefined}
              >
                <header className="account-service-head">
                  <span className="account-diamond is-solid" aria-hidden="true">
                    <RailDiamond />
                    <Link2 />
                  </span>
                  <h3 id="account-mal">MyAnimeList</h3>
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
                  <p className="account-note account-loading">
                    <Loader2 className="auth-spin" aria-hidden="true" />
                    <span>Memeriksa koneksi…</span>
                  </p>
                ) : !mal.configured ? (
                  <p className="account-note">Belum tersedia di server ini.</p>
                ) : mal.connected ? (
                  <>
                    <div className="account-linked">
                      <DiamondAvatar className="account-linked-avatar">
                        {malInitial}
                      </DiamondAvatar>
                      <strong>{mal.malUsername || 'Terhubung'}</strong>
                    </div>

                    <dl className="account-meta">
                      <div>
                        <dt>Terhubung</dt>
                        <dd>{formatRelative(mal.connectedAt)}</dd>
                      </div>
                      <div>
                        <dt>Sinkron terakhir</dt>
                        <dd>{formatRelative(mal.lastSyncAt)}</dd>
                      </div>
                    </dl>

                    {mal.lastResult ? (
                      <p className="account-result">
                        Hasil terakhir: {formatMalResult(mal.lastResult)}
                      </p>
                    ) : null}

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
                        className="btn-primary"
                        onClick={handleMalSync}
                        disabled={malBusy !== '' || malSyncing}
                      >
                        <RefreshCw
                          className={malSyncing ? 'auth-spin' : undefined}
                          aria-hidden="true"
                        />
                        {malSyncing ? 'Menyinkronkan…' : 'Sinkronkan'}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={handleMalImport}
                        disabled={malBusy !== '' || malSyncing}
                      >
                        {malBusy === 'import' ? (
                          <Loader2 className="auth-spin" aria-hidden="true" />
                        ) : (
                          <Download aria-hidden="true" />
                        )}
                        {malBusy === 'import' ? 'Mengimpor…' : 'Impor daftar MAL'}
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

                    {mal.lastImportResult ? (
                      <p className="account-result">
                        Impor terakhir: {mal.lastImportResult.imported} diimpor
                        {mal.lastImportResult.ambiguous ? `, ${mal.lastImportResult.ambiguous} ambigu` : ''}
                        {mal.lastImportResult.unmatched ? `, ${mal.lastImportResult.unmatched} tak ada di katalog` : ''}
                      </p>
                    ) : null}

                    {mal.lastImportResult?.ambiguousItems?.length ? (
                      <div className="account-mal-issues">
                        <p className="account-mal-issues-title">Judul MAL yang ambigu saat impor</p>
                        <ul className="account-mal-issues-list">
                          {mal.lastImportResult.ambiguousItems.slice(0, 10).map((issue) => (
                            <li key={`import-${issue.mal_id}`}>
                              <span className="account-mal-issue-title">
                                {issue.title || `MAL #${issue.mal_id}`}
                              </span>
                              <div className="account-mal-candidates">
                                {(Array.isArray(issue.candidates) ? issue.candidates : []).map((candidate) => (
                                  <button
                                    key={candidate.slug || candidate.title}
                                    type="button"
                                    className="account-mal-candidate"
                                    onClick={() => handleImportMapping(candidate.slug, issue.mal_id)}
                                    disabled={malBusy !== '' || malSyncing}
                                  >
                                    {candidate.title || candidate.slug}
                                  </button>
                                ))}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {mal.lastImportResult?.unmatchedItems?.length ? (
                      <div className="account-mal-issues">
                        <p className="account-mal-issues-title">Judul MAL yang tidak ada di katalog ToonAmora</p>
                        <ul className="account-mal-issues-list">
                          {mal.lastImportResult.unmatchedItems.slice(0, 10).map((issue) => (
                            <li key={`unmatched-${issue.mal_id}`}>
                              <span className="account-mal-issue-title">
                                {issue.title || `MAL #${issue.mal_id}`}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {Array.isArray(mal.items) && mal.items.length > 0 ? (
                      <details
                        className="account-disclosure account-mal-items"
                        open={mal.items.some((item) => (
                          item.mapping_status === 'ambiguous'
                          || item.mapping_status === 'unmatched'
                          || item.reason === 'ambiguous'
                          || item.reason === 'unmatched'
                        ))}
                      >
                        <summary>
                          <span>Judul &amp; pemetaan MAL ({mal.items.length})</span>
                          <ChevronDown className="account-disclosure-chevron" aria-hidden="true" />
                        </summary>
                        <ul className="account-mal-list">
                          {mal.items.slice(0, 50).map((item) => {
                            const status = malItemStatus(item);
                            const candidates = Array.isArray(item.candidates) ? item.candidates : [];
                            const canMap = candidates.length > 0
                              && (item.mapping_status === 'ambiguous' || item.reason === 'ambiguous');
                            return (
                              <li key={item.slug} className="account-mal-item">
                                <div className="account-mal-item-head">
                                  <span className="account-mal-item-title">{item.title || item.slug}</span>
                                  <span className={`account-mal-badge is-${status.tone}`}>
                                    {status.text}
                                  </span>
                                </div>
                                {item.mal_title ? (
                                  <p className="account-mal-item-meta">MAL: {item.mal_title}</p>
                                ) : null}
                                {item.progress > 0 || item.bookmarked ? (
                                  <p className="account-mal-item-meta">
                                    {item.progress > 0 ? `Progres ${item.progress}` : 'Bookmark'}
                                    {item.list_status ? ` · ${item.list_status}` : ''}
                                    {item.imported_progress > 0 ? ` · impor ${item.imported_progress}` : ''}
                                  </p>
                                ) : null}
                                {canMap ? (
                                  <div className="account-mal-candidates">
                                    {candidates.map((candidate) => {
                                      const candidateId = Number(candidate.id);
                                      if (!Number.isFinite(candidateId) || candidateId <= 0) return null;
                                      const authors = Array.isArray(candidate.authors) && candidate.authors.length > 0
                                        ? ` — ${candidate.authors.join(', ')}`
                                        : '';
                                      return (
                                        <button
                                          key={`${item.slug}-${candidateId}`}
                                          type="button"
                                          className="account-mal-candidate"
                                          onClick={() => handleMalMapping(item.slug, candidateId)}
                                          disabled={malBusy !== '' || malSyncing}
                                        >
                                          {candidate.title || `MAL #${candidateId}`}
                                          {candidate.media_type ? ` (${candidate.media_type})` : ''}
                                          {authors}
                                        </button>
                                      );
                                    })}
                                  </div>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    ) : null}
                  </>
                ) : (
                  <>
                    <p className="account-note">
                      {mal.needsReauth
                        ? 'Koneksi berakhir. Hubungkan ulang.'
                        : 'Hubungkan untuk mengirim progres baca.'}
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
                        className="btn-primary"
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
                          className="btn-secondary"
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
                      <span>Cara kerja</span>
                      <ChevronDown className="account-disclosure-chevron" aria-hidden="true" />
                    </summary>
                    <p className="account-mal-note">
                      Progres baca dan bookmark dikirim dua arah dengan MyAnimeList.
                      Progres MAL yang lebih tinggi diimpor ke perangkat, status
                      selesai/on hold/dropped di MAL dipertahankan, dan judul yang
                      ambigu dapat dipilih manual. Judul yang tidak tersedia di MAL
                      ditandai di daftar judul.
                      {mal.connected
                        ? ' Memutuskan koneksi tidak menghapus progres di MyAnimeList.'
                        : ''}
                    </p>
                  </details>
                ) : null}
              </article>
            ) : null}

            <div className="account-sync">
              <span className="account-diamond account-sync-icon" aria-hidden="true">
                <RailDiamond />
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
                <p className="account-sync-line">
                  Terakhir sync <strong>{formatRelative(sync.lastSyncAt)}</strong>
                  {sync.pending > 0 ? (
                    <span className="account-sync-pending">
                      {' '}
                      · {sync.pending} menunggu
                    </span>
                  ) : null}
                </p>
                {sync.error ? (
                  <p className="account-inline-error" role="alert">
                    <CircleAlert aria-hidden="true" />
                    <span>{sync.error}</span>
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                className="btn-secondary account-sync-btn"
                onClick={handleSync}
                disabled={syncing}
                aria-label={syncing ? 'Menyinkronkan…' : 'Sinkronkan'}
                title={syncing ? 'Menyinkronkan…' : 'Sinkronkan'}
              >
                <RefreshCw className={syncing ? 'auth-spin' : undefined} aria-hidden="true" />
              </button>
            </div>
          </section>

          <section className="account-section" aria-labelledby="account-security">
            <h2 id="account-security" className="account-section-title">
              Keamanan
            </h2>

            <div className="account-settings">
              <div className="account-setting">
                <div className="account-setting-head">
                  <span className="account-diamond" aria-hidden="true">
                    <RailDiamond />
                    <KeyRound />
                  </span>
                  <div className="account-setting-copy">
                    <h3>Kata sandi</h3>
                    <p>Tanpa email pemulihan.</p>
                  </div>
                  {!passwordOpen ? (
                    <button
                      type="button"
                      className="account-row-btn"
                      onClick={() => {
                        setPasswordOpen(true);
                        setPasswordError('');
                        setPasswordNotice('');
                      }}
                      aria-label="Ubah kata sandi"
                    >
                      Ubah
                      <ChevronRight aria-hidden="true" />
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
                      <PasswordField
                        id="account-password"
                        label="Kata sandi baru"
                        value={password}
                        onChange={(event) => {
                          setPassword(event.target.value);
                          if (passwordError) setPasswordError('');
                        }}
                        autoComplete="new-password"
                        placeholder="Minimal 6 karakter"
                        disabled={busy === 'password'}
                      />
                      <PasswordField
                        id="account-confirm"
                        label="Ulangi kata sandi"
                        value={confirm}
                        onChange={(event) => {
                          setConfirm(event.target.value);
                          if (passwordError) setPasswordError('');
                        }}
                        autoComplete="new-password"
                        placeholder="Ketik ulang kata sandi"
                        disabled={busy === 'password'}
                      />
                    </div>
                    {passwordError ? (
                      <p className="account-inline-error" role="alert">
                        <CircleAlert aria-hidden="true" />
                        <span>{passwordError}</span>
                      </p>
                    ) : null}
                    <div className="account-form-actions">
                      <button type="submit" className="btn-primary" disabled={busy === 'password'}>
                        {busy === 'password' ? 'Menyimpan…' : 'Simpan'}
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
          </section>
        </div>
      </div>
    </Root>
  );
}
