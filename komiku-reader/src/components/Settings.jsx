import { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BatteryCharging,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Coffee,
  Copy,
  Database,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  Palette,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { useSync } from '../lib/syncContext';
import DiamondAvatar from './DiamondAvatar';
import RailDiamond from './RailDiamond';
import BackIcon from './BackIcon';
import { isDesktopShell, isNativeShell, isLocalServer, supportsOfflineDownloads } from '../lib/mobileApp';
import { readNotifyPrefs, writeNotifyPrefs } from '../lib/notifyPrefs';
import { notifyTest } from '../lib/systemNotify';
import {
  disableWebPush,
  enableWebPush,
  getWebPushStatus,
  isWebPushConfigured,
  isWebPushSupported,
  showWebPushTest,
  syncWebPush,
} from '../lib/webPush';
import { fetchGenres } from '../lib/catalogApi';
import { DEFAULT_HIDDEN_GENRES, STRICT_HIDDEN_GENRES } from '../lib/genreFilters';
import {
  tunnelStatus,
  setTunnelEnabled,
  installTunnelSupport,
  tunnelNodeUpdate,
} from '../lib/tunnel';
import {
  backgroundStatus as readBackgroundStatus,
  setKeepAliveEnabled,
  openBatterySettings,
  openNotificationSettings,
  openAutostartSettings,
  testNativeNotification,
  batteryHint,
  oemName,
} from '../lib/background';

const UPDATE_BUSY_STATES = new Set(['preparing', 'downloading', 'paused', 'verifying']);

const SETTINGS_SECTION_META = {
  tampilan: { title: 'Tampilan' },
  konten: { title: 'Konten & filter' },
  notifikasi: { title: 'Notifikasi' },
  penyimpanan: { title: 'Penyimpanan' },
  pembaruan: { title: 'Pembaruan' },
  'latar-belakang': { title: 'Latar belakang' },
  'mirror-node': { title: 'Mirror node' },
  tautan: { title: 'Buka tautan' },
  kopi: { title: 'Traktir kopi' },
};

function formatReleaseDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

function formatBytes(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(unit === 0 || size >= 10 ? 0 : 1)} ${units[unit]}`;
}

function UpdateCommand({ command, copied, onCopy }) {
  return (
    <div className="settings-update-command">
      <code>{command}</code>
      <button
        type="button"
        className="settings-update-check"
        onClick={() => onCopy(command)}
        aria-label="Salin perintah pembaruan"
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? 'Tersalin' : 'Salin'}
      </button>
    </div>
  );
}

function resolveInstallUrl(asset) {
  if (!asset) return '';
  if (asset.local_url) {
    try {
      return new URL(asset.local_url, window.location.href).href;
    } catch {
      return asset.local_url;
    }
  }
  return asset.url || '';
}

function deviceAbi() {
  try {
    return window.ToonAmoraNative?.deviceAbi?.() || '';
  } catch {
    return '';
  }
}

const PREPARE_TIMEOUT_MS = 30 * 60 * 1000;
const PREPARE_POLL_MS = 1500;

const genreEntry = (slug) => ({
  slug,
  name: slug.replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase()),
});

const DEFAULT_SENSITIVE_GENRES = DEFAULT_HIDDEN_GENRES.map(genreEntry);
const DEFAULT_OTHER_GENRES = ['action', 'adventure', 'comedy', 'drama', 'fantasy', 'historical', 'horror', 'isekai', 'josei', 'martial-arts', 'mecha', 'mystery', 'psychological', 'romance', 'school-life', 'sci-fi', 'seinen', 'shoujo', 'shounen', 'slice-of-life', 'sports', 'supernatural', 'thriller', 'tragedy'].map(genreEntry);
const GENRE_CACHE_KEY = 'toonamora_genre_catalog_v1';

function splitGenres(genres) {
  const sensitiveSet = new Set(DEFAULT_HIDDEN_GENRES);
  const sensitive = [];
  const other = [];
  for (const g of genres) {
    if (!g || typeof g.slug !== 'string') continue;
    const slug = g.slug.toLowerCase();
    const entry = { slug, name: g.name || genreEntry(slug).name };
    if (g.sensitive === true || sensitiveSet.has(slug)) sensitive.push(entry);
    else other.push(entry);
  }
  return { sensitive, other };
}

function readCachedGenreCatalog() {
  try {
    const cached = JSON.parse(localStorage.getItem(GENRE_CACHE_KEY) || 'null');
    if (cached && Array.isArray(cached.sensitive) && Array.isArray(cached.other)
      && (cached.sensitive.length > 0 || cached.other.length > 0)) {
      return { sensitive: cached.sensitive, other: cached.other };
    }
  } catch {
    /* cache rusak: pakai daftar bawaan */
  }
  return { sensitive: DEFAULT_SENSITIVE_GENRES, other: DEFAULT_OTHER_GENRES };
}

function writeCachedGenreCatalog(catalog) {
  try {
    localStorage.setItem(GENRE_CACHE_KEY, JSON.stringify(catalog));
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

export default function Settings({ layout = 'mobile' }) {
  const desktop = layout === 'desktop';
  const offlineDownloads = supportsOfflineDownloads();
  const { user, displayName, initial, configured: authConfigured } = useAuth();
  const sync = useSync();
  const location = useLocation();
  const navigate = useNavigate();
  const [genreCatalog, setGenreCatalog] = useState(readCachedGenreCatalog);
  const sensitiveGenres = genreCatalog.sensitive;
  const otherGenres = genreCatalog.other;
  
  const [inactiveGenres, setInactiveGenres] = useState([]);
  const [initialGenres, setInitialGenres] = useState(null);
  const [openGenreSections, setOpenGenreSections] = useState({ sensitive: false, general: false });
  const [isDark, setIsDark] = useState(document.documentElement.classList.contains('light') === false);
  const [initialDark, setInitialDark] = useState(document.documentElement.classList.contains('light') === false);
  const [smartRec, setSmartRec] = useState(true);
  const [initialSmartRec, setInitialSmartRec] = useState(true);
  const [age, setAge] = useState(18);
  const [initialAge, setInitialAge] = useState(18);
  const [retentionDays, setRetentionDays] = useState('0');
  const [initialRetentionDays, setInitialRetentionDays] = useState('0');
  const [autoDownloadNext, setAutoDownloadNext] = useState('0');
  const [initialAutoDownloadNext, setInitialAutoDownloadNext] = useState('0');
  const [cacheStats, setCacheStats] = useState(null);
  const [cacheBusy, setCacheBusy] = useState(false);
  const [cacheConfirm, setCacheConfirm] = useState(false);
  const [cacheNote, setCacheNote] = useState('');
  const [canOpenLinks, setCanOpenLinks] = useState(false);
  const [nodeStatus, setNodeStatus] = useState({
    supported: false,
    installed: false,
    helperVersion: '',
    unlocked: false,
    running: false,
    platform: '',
  });
  const [nodeNote, setNodeNote] = useState('');
  const [nodeInstalling, setNodeInstalling] = useState(false);
  const [nodeUpdate, setNodeUpdate] = useState(null);
  const [nodeUpdateChecked, setNodeUpdateChecked] = useState(false);
  const [background, setBackground] = useState({
    supported: false,
    keepAlive: false,
    serviceActive: false,
    batteryOptimized: true,
    notificationsBlocked: false,
    notificationVisible: true,
    chapterNotificationsBlocked: false,
    newSeriesNotificationsBlocked: false,
    releaseNotificationsBlocked: false,
    reminderNotificationsBlocked: false,
    oem: 'other',
  });
  const [backgroundNote, setBackgroundNote] = useState('');
  const [updateInfo, setUpdateInfo] = useState(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateStatus, setUpdateStatus] = useState({ state: 'idle', progress: 0, message: '' });
  const [copiedCommand, setCopiedCommand] = useState('');
  const [notifyNote, setNotifyNote] = useState('');
  const [webPushStatus, setWebPushStatus] = useState(() => getWebPushStatus());
  const [webPushBusy, setWebPushBusy] = useState(false);
  const [webPushNote, setWebPushNote] = useState('');
  const [notifyPrefs, setNotifyPrefs] = useState(() => readNotifyPrefs());
  const [initialNotifyPrefs] = useState(() => readNotifyPrefs());
  const prepareAbort = useRef(null);
  const [appVersion, setAppVersion] = useState(() => {
    try {
      return window.ToonAmoraNative?.appVersion?.() || '';
    } catch {
      return '';
    }
  });

  const nativeUpdate = Boolean(window.ToonAmoraNative);
  const updateSupported = nativeUpdate || isLocalServer();
  const updateBusy = UPDATE_BUSY_STATES.has(updateStatus.state);
  // Prefer the local server's resumable copy so a reset connection cannot
  // leave a truncated APK. Fall back to the GitHub asset on older servers.
  // Checksum files and stray placeholders can also end in `.apk`; only offer
  // an install when the release actually ships an APK-sized download.
  const installableAsset = updateInfo?.asset;
  const installUrl = resolveInstallUrl(installableAsset);
  const hasInstallableAsset = Boolean(
    installUrl
    && installableAsset?.size > 1_000_000
    && (
      installableAsset?.local_url
      || installUrl.split('?')[0].toLowerCase().endsWith('.apk')
    )
  );
  
  useEffect(() => {
    let cancelled = false;
    let retryTimer = null;
    let retryIndex = 0;
    let requestSeq = 0;
    const defaultTotal = DEFAULT_SENSITIVE_GENRES.length + DEFAULT_OTHER_GENRES.length;

    const scheduleRetry = () => {
      if (cancelled || retryTimer) return;
      const delays = [3000, 8000, 20000];
      const delay = delays[Math.min(retryIndex, delays.length - 1)];
      retryIndex += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        loadGenres(true);
      }, delay);
    };

    const loadGenres = (force = false) => {
      if (cancelled) return;
      const seq = ++requestSeq;
      fetchGenres({ force })
        .then((data) => {
          if (cancelled || seq !== requestSeq || !data || !Array.isArray(data.genres)) return;
          const next = splitGenres(data.genres);
          const nextTotal = next.sensitive.length + next.other.length;
          if (!nextTotal) {
            scheduleRetry();
            return;
          }
          // Jangan menimpa katalog lengkap dengan respons sementara yang hanya
          // berisi daftar bawaan server (misalnya saat indeks belum siap).
          let cachedRaw = null;
          try {
            cachedRaw = JSON.parse(localStorage.getItem(GENRE_CACHE_KEY) || 'null');
          } catch {
            cachedRaw = null;
          }
          const cachedTotal = cachedRaw
            ? (cachedRaw.sensitive?.length || 0) + (cachedRaw.other?.length || 0)
            : 0;
          const knownTotal = Math.max(cachedTotal, defaultTotal);
          if (knownTotal >= 20 && (nextTotal * 2 < knownTotal || next.other.length === 0)) {
            scheduleRetry();
            return;
          }
          retryIndex = 0;
          setGenreCatalog(next);
          writeCachedGenreCatalog(next);
        })
        .catch((err) => {
          console.error('Error fetching genres:', err);
          if (typeof navigator === 'undefined' || navigator.onLine !== false) scheduleRetry();
        });
    };
    const reloadGenres = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      retryIndex = 0;
      loadGenres(true);
    };
    loadGenres();
    window.addEventListener('online', reloadGenres);

    const saved = JSON.parse(localStorage.getItem('hidden_genres') || JSON.stringify(DEFAULT_HIDDEN_GENRES));
    setInactiveGenres(saved);
    setInitialGenres(saved);
    setInitialDark(document.documentElement.classList.contains('light') === false);
    setIsDark(document.documentElement.classList.contains('light') === false);
    const recSaved = localStorage.getItem('komiku_smart_recommendation') !== 'false';
    setSmartRec(recSaved);
    setInitialSmartRec(recSaved);
    const savedAge = parseInt(localStorage.getItem('komiku_user_age') || '18');
    setAge(savedAge);
    setInitialAge(savedAge);
    const savedRetention = localStorage.getItem('toonamora_download_retention_days') || '0';
    setRetentionDays(savedRetention);
    setInitialRetentionDays(savedRetention);
    const savedAutoDownload = localStorage.getItem('toonamora_auto_download_next') || '0';
    setAutoDownloadNext(savedAutoDownload);
    setInitialAutoDownloadNext(savedAutoDownload);
    setCanOpenLinks(
      Boolean(window.ToonAmoraNative && typeof window.ToonAmoraNative.openLinkSettings === 'function')
    );
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      window.removeEventListener('online', reloadGenres);
    };
  }, []);

  useEffect(() => {
    if (!cacheConfirm) return undefined;
    const timer = setTimeout(() => {
      setCacheConfirm(false);
      setCacheNote('');
    }, 5000);
    return () => clearTimeout(timer);
  }, [cacheConfirm]);

  useEffect(() => {
    if (!offlineDownloads) return undefined;
    let cancelled = false;
    const loadCacheStats = async () => {
      try {
        const response = await fetch('/api/image_cache');
        if (!response.ok) return;
        const data = await response.json();
        if (cancelled) return;
        setCacheStats({
          bytes: Number(data.bytes) || 0,
          files: Number(data.files) || 0,
        });
      } catch {
        /* Older servers do not expose cache stats; the rest of Settings still works. */
      }
    };
    loadCacheStats();
    return () => {
      cancelled = true;
    };
  }, [offlineDownloads]);

  useEffect(() => {
    let cancelled = false;
    const readNodeStatus = async () => {
      const status = await tunnelStatus();
      if (cancelled) return;
      const next = {
        supported: status.supported,
        installed: status.installed,
        helperVersion: status.helperVersion,
        unlocked: status.unlocked,
        running: status.running,
        platform: status.platform,
      };
      setNodeStatus((current) => (
        current.supported === next.supported
          && current.installed === next.installed
          && current.helperVersion === next.helperVersion
          && current.unlocked === next.unlocked
          && current.running === next.running
          && current.platform === next.platform
          ? current
          : next
      ));
    };
    readNodeStatus();
    const timer = setInterval(readNodeStatus, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!isNativeShell()) return undefined;
    let cancelled = false;
    const readBackground = () => {
      const next = readBackgroundStatus();
      if (cancelled) return;
      setBackground((current) => (
        current.supported === next.supported
          && current.keepAlive === next.keepAlive
          && current.serviceActive === next.serviceActive
          && current.batteryOptimized === next.batteryOptimized
          && current.notificationsBlocked === next.notificationsBlocked
          && current.notificationVisible === next.notificationVisible
          && current.chapterNotificationsBlocked === next.chapterNotificationsBlocked
          && current.newSeriesNotificationsBlocked === next.newSeriesNotificationsBlocked
          && current.releaseNotificationsBlocked === next.releaseNotificationsBlocked
          && current.reminderNotificationsBlocked === next.reminderNotificationsBlocked
          && current.oem === next.oem
          ? current
          : next
      ));
    };
    readBackground();
    const timer = setInterval(readBackground, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (isNativeShell() || isDesktopShell()) return undefined;
    const refresh = () => setWebPushStatus(getWebPushStatus());
    refresh();
    window.addEventListener('toonamora:webpush', refresh);
    window.addEventListener('toonamora:notify-prefs', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('toonamora:webpush', refresh);
      window.removeEventListener('toonamora:notify-prefs', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  useEffect(() => {
    if (nodeStatus.platform !== 'android' || !nodeStatus.installed) {
      setNodeUpdate(null);
      setNodeUpdateChecked(false);
      return undefined;
    }
    let cancelled = false;
    setNodeUpdateChecked(false);
    // Give the first paint a chance before the synchronous bridge call reads
    // the cached node-data manifest.
    const timer = window.setTimeout(() => {
      const info = tunnelNodeUpdate();
      if (cancelled) return;
      setNodeUpdate(info);
      setNodeUpdateChecked(true);
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [nodeStatus.platform, nodeStatus.installed, nodeStatus.helperVersion]);

  useEffect(() => {
    if (!nodeNote) return;
    const timer = setTimeout(() => setNodeNote(''), 5000);
    return () => clearTimeout(timer);
  }, [nodeNote]);

  useEffect(() => {
    const handler = (payload) => {
      let data = payload;
      if (typeof payload === 'string') {
        try {
          data = JSON.parse(payload);
        } catch {
          return;
        }
      }
      if (!data || !data.state) return;
      setUpdateStatus({
        state: data.state,
        progress: Number(data.progress) || 0,
        message: data.message || '',
      });
    };
    window.__toonamoraUpdate = handler;
    return () => {
      if (window.__toonamoraUpdate === handler) delete window.__toonamoraUpdate;
      prepareAbort.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!updateSupported) return;
    checkUpdate();
    // Only the first render should call GitHub; the check button refreshes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasChanges = initialGenres !== null && (
    JSON.stringify([...inactiveGenres].sort()) !== JSON.stringify([...initialGenres].sort()) || 
    isDark !== initialDark ||
    smartRec !== initialSmartRec ||
    age !== initialAge ||
    retentionDays !== initialRetentionDays ||
    autoDownloadNext !== initialAutoDownloadNext ||
    JSON.stringify(notifyPrefs) !== JSON.stringify(initialNotifyPrefs)
  );

  const toggleGenre = (genre) => {
    let updated;
    if (inactiveGenres.includes(genre)) {
      updated = inactiveGenres.filter(g => g !== genre);
    } else {
      updated = [...inactiveGenres, genre];
    }
    setInactiveGenres(updated);
  };

  const toggleSection = (key) => {
    setOpenGenreSections((open) => ({ ...open, [key]: !open[key] }));
  };

  const activeGenreCount = (genres) => genres.filter((g) => !inactiveGenres.includes(g.slug)).length;

  const toggleTheme = () => {
    const newIsDark = !isDark;
    setIsDark(newIsDark);
  };

  const toggleNotifyPref = (key) => {
    setNotifyPrefs((current) => ({ ...current, [key]: !current[key] }));
  };

  const Switch = ({ checked, onChange, label }) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onChange();
      }}
      className="settings-switch"
    >
      <span></span>
    </button>
  );

  const ageValid = Number(age) >= 5 && Number(age) <= 100;

  const openLinkSettings = () => {
    try {
      window.ToonAmoraNative?.openLinkSettings?.();
    } catch (error) {
      console.error('Gagal membuka pengaturan tautan', error);
    }
  };

  const toggleNode = async () => {
    if (!nodeStatus.supported) return;
    const next = !nodeStatus.running;
    if (next && !nodeStatus.unlocked) {
      setNodeNote('Mirror node belum siap.');
      return;
    }
    if (next && !nodeStatus.installed) {
      setNodeNote('Pasang aplikasi dukungan dulu; tunnel akan menyala otomatis setelah terpasang.');
      await installNode();
      return;
    }
    setNodeNote('');
    const result = await setTunnelEnabled(next);
    if (!result.ok) {
      setNodeNote(`Gagal mengubah mirror node: ${result.error}`);
      return;
    }
    setNodeStatus((current) => ({ ...current, running: next }));
  };

  const toggleKeepAlive = async () => {
    const next = !background.keepAlive;
    setBackgroundNote('');
    const result = await setKeepAliveEnabled(next);
    if (!result.ok) {
      setBackgroundNote(`Gagal mengubah mode latar belakang: ${result.error}`);
      return;
    }
    setBackground((current) => ({
      ...current,
      keepAlive: next,
      serviceActive: next || current.serviceActive,
    }));
  };

  const openBattery = () => {
    openBatterySettings();
    setBackgroundNote(
      background.oem === 'xiaomi'
        ? 'Pilih Tanpa batasan atau izinkan di dialog sistem, lalu kembali ke ToonAmora.'
        : 'Ikuti dialog sistem, lalu kembali ke ToonAmora.',
    );
  };

  const openAutostart = () => {
    openAutostartSettings();
    setBackgroundNote('Aktifkan Autostart untuk ToonAmora, lalu kembali ke aplikasi.');
  };

  const restoreBackground = async () => {
    setBackgroundNote('');
    const result = await setKeepAliveEnabled(true);
    if (!result.ok) {
      setBackgroundNote(`Gagal menyalakan layanan latar belakang: ${result.error}`);
      return;
    }
    setBackground((current) => ({
      ...current,
      keepAlive: true,
      serviceActive: true,
    }));
    setBackgroundNote('Layanan latar belakang dinyalakan ulang.');
  };

  const installNode = async () => {
    if (nodeInstalling) return;
    setNodeInstalling(true);
    setNodeNote('');
    try {
      const result = await installTunnelSupport();
      if (!result.ok) {
        setNodeNote(`Gagal memasang dukungan: ${result.error}`);
        return;
      }
      if (result.upToDate) {
        setNodeUpdate({
          updateAvailable: false,
          current: result.versionName || '',
          version: result.versionName || '',
        });
        setNodeUpdateChecked(true);
      }
      setNodeNote(
        result.upToDate
          ? `Aplikasi dukungan v${result.versionName} sudah versi terbaru.`
          : 'Unduhan aplikasi dukungan dimulai. Setelah terpasang, tunnel menyala otomatis saat kembali ke ToonAmora.'
      );
    } catch (error) {
      setNodeNote(`Gagal memasang dukungan: ${String(error)}`);
    } finally {
      setNodeInstalling(false);
    }
  };

  const copyCommand = async (command) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedCommand(command);
      window.setTimeout(() => {
        setCopiedCommand((current) => (current === command ? '' : current));
      }, 2000);
    } catch {
      setUpdateStatus({
        state: 'error',
        progress: 0,
        message: 'Gagal menyalin perintah pembaruan.',
      });
    }
  };

  const clearImageCache = async () => {
    if (cacheBusy || !cacheStats || cacheStats.files === 0) return;
    if (!cacheConfirm) {
      setCacheConfirm(true);
      setCacheNote('Tekan sekali lagi untuk menghapus cache baca.');
      return;
    }
    setCacheConfirm(false);
    setCacheBusy(true);
    setCacheNote('');
    try {
      const response = await fetch('/api/image_cache', { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Server membalas ${response.status}.`);
      }
      setCacheStats({
        bytes: Number(data.bytes) || 0,
        files: Number(data.files) || 0,
      });
      const deleted = Number(data.deleted) || 0;
      setCacheNote(
        deleted > 0
          ? `Cache ${deleted.toLocaleString('id-ID')} gambar (${formatBytes(data.freed_bytes)}) dihapus.`
          : 'Cache baca sudah kosong.'
      );
    } catch (error) {
      setCacheNote(`Gagal menghapus cache: ${error.message || 'tidak diketahui'}`);
    } finally {
      setCacheBusy(false);
    }
  };

  const checkUpdate = async () => {
    if (!updateSupported) return;
    setUpdateChecking(true);
    setUpdateStatus((current) => (
      current.state === 'error' ? { state: 'idle', progress: 0, message: '' } : current
    ));
    try {
      const abi = deviceAbi();
      const response = await fetch(`/api/update?abi=${encodeURIComponent(abi)}`, {
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Gagal memeriksa pembaruan');
      }
      setUpdateInfo(data);
      if (data.current) setAppVersion((current) => current || data.current);
    } catch (error) {
      setUpdateStatus({
        state: 'error',
        progress: 0,
        message: error.message || 'Gagal memeriksa pembaruan',
      });
    } finally {
      setUpdateChecking(false);
    }
  };

  const toggleWebPush = async () => {
    if (webPushBusy) return;
    setWebPushBusy(true);
    setWebPushNote('');
    try {
      if (webPushStatus.active) {
        await disableWebPush();
        setWebPushNote('Notifikasi latar belakang dimatikan.');
        return;
      }
      const result = await enableWebPush(notifyPrefs);
      if (result.ok) {
        setWebPushNote('Notifikasi latar belakang aktif.');
      } else if (result.reason === 'denied') {
        setWebPushNote('Izin notifikasi diblokir. Izinkan lewat pengaturan situs di browser.');
      } else if (result.reason === 'unsupported') {
        setWebPushNote('Browser ini belum mendukung notifikasi latar belakang.');
      } else if (result.reason === 'unconfigured') {
        setWebPushNote('Notifikasi latar belakang belum tersedia di build ini.');
      } else {
        setWebPushNote(result.message || 'Gagal mengaktifkan notifikasi latar belakang.');
      }
    } finally {
      setWebPushBusy(false);
      setWebPushStatus(getWebPushStatus());
    }
  };

  const testNotification = async () => {
    if (isNativeShell()) {
      const result = testNativeNotification();
      setNotifyNote(result.ok
        ? 'Notifikasi uji dikirim. Cek panel notifikasi.'
        : result.blocked
          ? 'Notifikasi diblokir. Izinkan lewat pengaturan notifikasi.'
          : 'Gagal mengirim notifikasi uji.');
      return;
    }
    if (webPushStatus.active) {
      const shown = await showWebPushTest();
      setNotifyNote(shown
        ? 'Notifikasi uji dikirim lewat service worker.'
        : 'Gagal mengirim notifikasi uji.');
      return;
    }
    const shown = await notifyTest();
    setNotifyNote(shown ? 'Notifikasi uji dikirim.' : 'Izin notifikasi belum diberikan.');
    setWebPushStatus(getWebPushStatus());
  };

  // DownloadManager gives up after 20 seconds without a response. Let the
  // local server fetch and verify the APK first, then hand over a loopback URL
  // that answers immediately.
  const waitForPreparedUpdate = async () => {
    const query = `abi=${encodeURIComponent(deviceAbi())}`;
    const controller = new AbortController();
    prepareAbort.current = controller;
    try {
      const start = await fetch(`/api/update/prepare?${query}`, {
        method: 'POST',
        cache: 'no-store',
        signal: controller.signal,
      });
      const started = await start.json().catch(() => ({}));
      if (!start.ok) throw new Error(started.error || 'Gagal menyiapkan pembaruan');
      if (started.error) throw new Error(started.error);
      if (started.ready) return;

      const deadline = Date.now() + PREPARE_TIMEOUT_MS;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, PREPARE_POLL_MS));
        const response = await fetch(`/api/update/status?${query}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Gagal menyiapkan pembaruan');
        if (data.error) throw new Error(data.error);
        const progress = data.total > 0
          ? Math.min(100, Math.floor((Number(data.downloaded) * 100) / data.total))
          : 0;
        setUpdateStatus({ state: 'preparing', progress, message: '' });
        if (data.ready) return;
      }
      throw new Error('Unduhan pembaruan terlalu lama, coba lagi');
    } finally {
      if (prepareAbort.current === controller) prepareAbort.current = null;
    }
  };

  const installUpdate = async () => {
    const bridge = window.ToonAmoraNative;
    const url = installUrl;
    if (!bridge || typeof bridge.installUpdate !== 'function' || !url || !hasInstallableAsset) return;
    setUpdateStatus({ state: 'preparing', progress: 0, message: '' });
    try {
      if (installableAsset?.local_url) {
        await waitForPreparedUpdate();
      }
      bridge.installUpdate(url, JSON.stringify({
        kind: 'reader',
        size: Number(updateInfo?.asset?.size) || 0,
        digest: updateInfo?.asset?.digest || '',
      }));
    } catch (error) {
      if (error?.name === 'AbortError') return;
      setUpdateStatus({
        state: 'error',
        progress: 0,
        message: error.message || 'Gagal memulai pembaruan',
      });
    }
  };

  const updateStatusText = () => {
    const { state, progress, message } = updateStatus;
    if (state === 'preparing') {
      return progress > 0 ? `Menyiapkan pembaruan — ${progress}%` : 'Menyiapkan pembaruan…';
    }
    if (state === 'downloading') {
      return progress > 0 ? `Mengunduh pembaruan — ${progress}%` : 'Mengunduh pembaruan…';
    }
    if (state === 'paused') return 'Unduhan tertunda, menunggu koneksi…';
    if (state === 'verifying') return 'Memeriksa berkas pembaruan…';
    if (state === 'installing') return 'Membuka pemasang Android…';
    if (state === 'permission') {
      return message || 'Izinkan pemasangan dari ToonAmora, lalu kembali ke aplikasi.';
    }
    if (state === 'error') return message || 'Terjadi kesalahan.';
    return '';
  };

  const handleApplyChanges = () => {
    const ageNum = parseInt(age);
    if (!ageNum || ageNum < 5 || ageNum > 100) return;

    localStorage.setItem('komiku_user_age', ageNum.toString());

    // Auto-block sensitive content strictly if age is under 18
    if (ageNum < 18) {
      const union = Array.from(new Set([...inactiveGenres, ...STRICT_HIDDEN_GENRES]));
      localStorage.setItem('hidden_genres', JSON.stringify(union));
    } else {
      localStorage.setItem('hidden_genres', JSON.stringify(inactiveGenres));
    }

    localStorage.setItem('komiku_smart_recommendation', smartRec.toString());
    localStorage.setItem('toonamora_download_retention_days', retentionDays);
    localStorage.setItem('toonamora_auto_download_next', autoDownloadNext);
    writeNotifyPrefs(notifyPrefs);

    const html = document.documentElement;
    if (isDark) {
      html.classList.remove('light');
      localStorage.setItem('komiku-theme', 'dark');
    } else {
      html.classList.add('light');
      localStorage.setItem('komiku-theme', 'light');
    }
    html.style.colorScheme = isDark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark ? '#0f0d0a' : '#f2ece1');

    // Simpan perubahan ke antrean sync secara sinkron sebelum reload, supaya
    // edit saat offline tetap terkirim ketika aplikasi dibuka lagi.
    window.dispatchEvent(new Event('toonamora:settings'));
    sessionStorage.clear(); // Clear cached manga items
    window.location.reload();
  };

  const nodeActionLabel = nodeInstalling
    ? 'Menyiapkan…'
    : !nodeStatus.installed
      ? 'Pasang'
      : !nodeUpdateChecked
        ? 'Memeriksa…'
        : nodeUpdate?.updateAvailable
          ? 'Perbarui'
          : nodeUpdate
            ? 'Terbaru'
            : 'Periksa';

  const oemLabel = oemName(background.oem);
  const activeBackground = background.keepAlive || nodeStatus.running;
  const oemHint = activeBackground ? batteryHint(background.oem) : '';

  const partialNotifyBlocked = isNativeShell() && !background.notificationsBlocked
    && (background.chapterNotificationsBlocked
      || background.newSeriesNotificationsBlocked
      || background.releaseNotificationsBlocked
      || background.reminderNotificationsBlocked);

  const preferensiItems = [
    {
      key: 'tampilan',
      label: 'Tampilan',
      description: 'Tema, mode gelap, rekomendasi pintar',
      icon: Palette,
    },
    {
      key: 'konten',
      label: 'Konten & filter',
      description: 'Umur, konten sensitif, genre umum',
      icon: ShieldCheck,
    },
    {
      key: 'notifikasi',
      label: 'Notifikasi',
      description: partialNotifyBlocked
        ? 'Sebagian kanal diblokir di pengaturan Android'
        : 'Rilis aplikasi, chapter baru, pengingat',
      icon: Bell,
    },
  ];
  if (offlineDownloads) {
    preferensiItems.push({
      key: 'penyimpanan',
      label: 'Penyimpanan',
      description: 'Unduh otomatis, batas unduhan, cache baca',
      icon: Database,
    });
  }

  const aplikasiItems = [];
  if (updateSupported) {
    aplikasiItems.push({
      key: 'pembaruan',
      label: 'Pembaruan',
      description: updateInfo?.update_available
        ? `Versi v${updateInfo.latest} sudah tersedia`
        : appVersion
          ? `ToonAmora v${appVersion} · periksa rilis baru`
          : 'Periksa rilis terbaru di GitHub',
      icon: RefreshCw,
    });
  }
  if (nodeStatus.platform === 'android' && nodeStatus.unlocked && background.supported) {
    aplikasiItems.push({
      key: 'latar-belakang',
      label: 'Latar belakang',
      description: 'Tetap berjalan, baterai, autostart',
      icon: BatteryCharging,
    });
  }
  if (nodeStatus.supported && nodeStatus.unlocked) {
    aplikasiItems.push({
      key: 'mirror-node',
      label: 'Mirror node',
      description: 'Cloudflare Tunnel untuk toonamora.my.id',
      icon: Cloud,
    });
  }
  if (canOpenLinks) {
    aplikasiItems.push({
      key: 'tautan',
      label: 'Buka tautan',
      description: 'Link ToonAmora dan sumber komik',
      icon: Link2,
    });
  }

  const menuGroups = [
    { id: 'preferensi', label: 'Preferensi', items: preferensiItems },
    { id: 'aplikasi', label: 'Aplikasi', items: aplikasiItems },
    {
      id: 'dukungan',
      label: 'Dukungan',
      items: [{
        key: 'kopi',
        label: 'Traktir kopi',
        description: 'Dukung pengembangan ToonAmora lewat QRIS',
        icon: Coffee,
      }],
    },
  ].filter((group) => group.items.length > 0);

  const requestedSection = new URLSearchParams(location.search).get('section') || '';
  const currentSection = menuGroups.some((group) => (
    group.items.some((item) => item.key === requestedSection)
  )) ? requestedSection : '';
  const desktopSection = desktop
    ? (currentSection || menuGroups[0]?.items[0]?.key || '')
    : currentSection;
  const sectionMeta = desktopSection
    ? (SETTINGS_SECTION_META[desktopSection] || { title: 'Pengaturan' })
    : null;

  const menuScrollRef = useRef(0);
  const previousSectionRef = useRef(currentSection);
  useEffect(() => {
    if (desktop) return;
    const previous = previousSectionRef.current;
    previousSectionRef.current = currentSection;
    if (currentSection) {
      if (!previous) menuScrollRef.current = window.scrollY;
      window.scrollTo(0, 0);
    } else if (previous) {
      window.scrollTo(0, menuScrollRef.current);
    }
  }, [currentSection, desktop]);

  useEffect(() => {
    if (!desktop) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [desktop, desktopSection]);

  const backToMenu = () => {
    const idx = window.history.state?.idx;
    if (typeof idx === 'number' && idx > 0) {
      navigate(-1);
      return;
    }
    navigate('/?mobile_view=settings', { replace: true });
  };

  const accountTitle = user ? displayName : 'Masuk atau daftar';
  const accountHint = !authConfigured
    ? 'Login belum dikonfigurasi pada build ini'
    : user
      ? `@${displayName} · ${sync.phase === 'synced' ? 'tersinkron' : 'kelola akun'}`
      : 'Masuk dengan username & kata sandi';

  const applyBar = hasChanges ? (
    <div className="settings-apply animate-fade-in-up">
      <button type="button" onClick={handleApplyChanges} disabled={!ageValid}>
        <Check className="h-4 w-4 stroke-[3]" />
        Terapkan perubahan
      </button>
    </div>
  ) : null;

  const desktopApplyBar = hasChanges ? (
    <div className="settings-apply is-desktop animate-fade-in-up" role="status">
      <span className="settings-apply-copy">Perubahan belum disimpan</span>
      <button type="button" onClick={handleApplyChanges} disabled={!ageValid}>
        <Check className="h-4 w-4 stroke-[3]" />
        Terapkan perubahan
      </button>
    </div>
  ) : null;

  const renderSectionBody = (sectionKey) => (
    <>
      {sectionKey === 'tampilan' && (
          <section className="settings-detail-body" aria-label="Tampilan">
            <div className="settings-list">
              <div className="settings-row" onClick={toggleTheme}>
                <div>
                  <p className="font-semibold">Mode gelap</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Ink hitam pekat, nyaman untuk membaca malam.</p>
                </div>
                <Switch checked={isDark} onChange={toggleTheme} label="Mode gelap" />
              </div>
              <div className="settings-row" onClick={() => setSmartRec(value => !value)}>
                <div>
                  <p className="font-semibold">Rekomendasi pintar</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Sesuaikan saran dengan judul yang pernah dibuka.</p>
                </div>
                <Switch checked={smartRec} onChange={() => setSmartRec(value => !value)} label="Rekomendasi pintar" />
              </div>
            </div>
          </section>
        )}

        {sectionKey === 'konten' && (
          <section className="settings-detail-body" aria-label="Konten & filter">
            <div className="settings-list">
              <div className="settings-row">
                <div>
                  <label htmlFor="settings-age" className="font-semibold">Umur kamu</label>
                  <p className="mt-0.5 text-[11px] text-slate-500">Di bawah 18 otomatis menyaring genre sensitif.</p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="settings-age"
                    type="number"
                    inputMode="numeric"
                    aria-label="Umur Anda"
                    value={age}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '') {
                        setAge('');
                      } else {
                        const parsed = parseInt(val);
                        if (!isNaN(parsed)) setAge(parsed);
                      }
                    }}
                    onBlur={() => {
                      const val = parseInt(age);
                      if (isNaN(val) || val < 5) setAge(5);
                      else if (val > 100) setAge(100);
                      else setAge(val);
                    }}
                    className="settings-age-input"
                  />
                  <span className="text-xs text-slate-500">tahun</span>
                </div>
              </div>
            </div>

            <section className="settings-group settings-group--tight" aria-labelledby="settings-sensitif">
              <h2 className="settings-disclosure-heading">
                <button
                  type="button"
                  id="settings-sensitif"
                  className="settings-disclosure"
                  aria-expanded={openGenreSections.sensitive}
                  aria-controls="settings-sensitif-body"
                  onClick={() => toggleSection('sensitive')}
                >
                  <span>Konten sensitif</span>
                  <span className="settings-disclosure-count">{activeGenreCount(sensitiveGenres)}/{sensitiveGenres.length} aktif</span>
                  <ChevronDown aria-hidden="true" />
                </button>
              </h2>
              <div
                id="settings-sensitif-body"
                className="settings-disclosure-body"
                hidden={!openGenreSections.sensitive}
              >
                <p className="mb-2 text-[11px] leading-relaxed text-slate-500">
                  Nyalakan hanya jika kamu ingin genre ini muncul di beranda dan pencarian.
                </p>
                <div className="settings-list">
                  {sensitiveGenres.map((g) => (
                    <div key={g.slug} className="settings-row" onClick={() => toggleGenre(g.slug)}>
                      <span className="settings-row-danger">{g.name}</span>
                      <Switch checked={!inactiveGenres.includes(g.slug)} onChange={() => toggleGenre(g.slug)} label={`Tampilkan genre ${g.name}`} />
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="settings-group settings-group--tight" aria-labelledby="settings-umum">
              <h2 className="settings-disclosure-heading">
                <button
                  type="button"
                  id="settings-umum"
                  className="settings-disclosure"
                  aria-expanded={openGenreSections.general}
                  aria-controls="settings-umum-body"
                  onClick={() => toggleSection('general')}
                >
                  <span>Genre umum</span>
                  <span className="settings-disclosure-count">{activeGenreCount(otherGenres)}/{otherGenres.length} aktif</span>
                  <ChevronDown aria-hidden="true" />
                </button>
              </h2>
              <div
                id="settings-umum-body"
                className="settings-disclosure-body"
                hidden={!openGenreSections.general}
              >
                <div className="settings-list">
                  {otherGenres.map((g) => (
                    <div key={g.slug} className="settings-row" onClick={() => toggleGenre(g.slug)}>
                      <span>{g.name}</span>
                      <Switch checked={!inactiveGenres.includes(g.slug)} onChange={() => toggleGenre(g.slug)} label={`Tampilkan genre ${g.name}`} />
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </section>
        )}

        {sectionKey === 'notifikasi' && (
          <section className="settings-detail-body" aria-label="Notifikasi">
            <div className="settings-list">
              <div className="settings-row" onClick={() => toggleNotifyPref('release')}>
                <div>
                  <p className="font-semibold">Rilis aplikasi</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Kabar versi baru ToonAmora.</p>
                </div>
                <Switch
                  checked={notifyPrefs.release}
                  onChange={() => toggleNotifyPref('release')}
                  label="Rilis aplikasi"
                />
              </div>
              <div className="settings-row" onClick={() => toggleNotifyPref('chapters')}>
                <div>
                  <p className="font-semibold">Chapter baru di Pustaka</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Hanya untuk judul yang kamu simpan.</p>
                </div>
                <Switch
                  checked={notifyPrefs.chapters}
                  onChange={() => toggleNotifyPref('chapters')}
                  label="Chapter baru di Pustaka"
                />
              </div>
              <div className="settings-row" onClick={() => toggleNotifyPref('newSeries')}>
                <div>
                  <p className="font-semibold">Judul baru</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Satu ringkasan per hari, sekitar jam 10.00.</p>
                </div>
                <Switch
                  checked={notifyPrefs.newSeries}
                  onChange={() => toggleNotifyPref('newSeries')}
                  label="Judul baru"
                />
              </div>
              <div className="settings-row" onClick={() => toggleNotifyPref('reminder')}>
                <div>
                  <p className="font-semibold">Pengingat kunjungan</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Setelah 7 hari tidak membuka aplikasi. Khusus Android.</p>
                </div>
                <Switch
                  checked={notifyPrefs.reminder}
                  onChange={() => toggleNotifyPref('reminder')}
                  label="Pengingat kunjungan"
                />
              </div>
            </div>
            {webPushStatus.supported && (
              <div className="settings-webpush">
                <div className="settings-webpush-head">
                  <div>
                    <p className="font-semibold">Notifikasi latar belakang browser</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {webPushStatus.active
                        ? 'Aktif. Kabar chapter dan rilis baru tetap masuk walau tab ditutup.'
                        : webPushStatus.configured
                          ? 'Aktifkan agar notifikasi tetap masuk walau tab ditutup.'
                          : 'Belum tersedia di build ini.'}
                    </p>
                  </div>
                  <span className={`settings-webpush-badge${webPushStatus.active ? ' is-active' : ''}`}>
                    {webPushStatus.active
                      ? 'Aktif'
                      : webPushStatus.permission === 'denied'
                        ? 'Diblokir'
                        : webPushStatus.configured
                          ? 'Nonaktif'
                          : 'Belum siap'}
                  </span>
                </div>
                {webPushStatus.configured && webPushStatus.permission !== 'denied' && (
                  <div className="settings-webpush-actions">
                    <button
                      type="button"
                      className="settings-update-check"
                      onClick={toggleWebPush}
                      disabled={webPushBusy}
                    >
                      {webPushBusy
                        ? <Loader2 className="animate-spin" aria-hidden="true" />
                        : <Bell aria-hidden="true" />}
                      {webPushBusy
                        ? 'Memproses…'
                        : webPushStatus.active
                          ? 'Nonaktifkan latar belakang'
                          : 'Aktifkan latar belakang'}
                    </button>
                  </div>
                )}
                {webPushStatus.permission === 'denied' && (
                  <p className="settings-links-hint">
                    Izin notifikasi situs sedang diblokir. Izinkan lewat pengaturan situs di browser, lalu muat ulang halaman.
                  </p>
                )}
                {webPushNote && <p className="settings-links-hint">{webPushNote}</p>}
              </div>
            )}
            <div className="settings-notify-test">
              <Link to="/notifikasi" className="settings-links-btn">
                <Bell aria-hidden="true" />
                Buka pusat notifikasi
              </Link>
              <button
                type="button"
                className="settings-update-check"
                onClick={testNotification}
              >
                <Bell aria-hidden="true" />
                Tes notifikasi
              </button>
              {notifyNote && <p className="settings-links-hint">{notifyNote}</p>}
            </div>
            {partialNotifyBlocked && (
              <div className="settings-row" onClick={openNotificationSettings}>
                <div>
                  <p className="font-semibold text-amber-400">Kanal notifikasi diblokir</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Sebagian jenis notifikasi dimatikan di pengaturan notifikasi Android. Ketuk untuk membuka.
                  </p>
                </div>
                <button
                  type="button"
                  className="settings-links-btn"
                  onClick={(event) => {
                    event.stopPropagation();
                    openNotificationSettings();
                  }}
                >
                  Buka
                </button>
              </div>
            )}
            <p className="settings-links-hint">
              Di aplikasi desktop notifikasi muncul selama aplikasi terbuka. Di
              browser, aktifkan notifikasi latar belakang agar tetap masuk walau
              tab ditutup. Di Android chapter dan judul baru juga diperiksa
              langsung di HP secara berkala, jadi tetap masuk walau aplikasi
              ditutup atau di-swipe.
            </p>
          </section>
        )}

        {sectionKey === 'penyimpanan' && (
          <section className="settings-detail-body" aria-label="Penyimpanan">
            <div className="settings-list">
              <div className="settings-row">
                <div>
                  <label htmlFor="settings-auto-download" className="font-semibold">Unduh otomatis</label>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Saat mulai membaca, chapter berikutnya masuk antrean unduhan. Berguna untuk bacaan bersambung tanpa internet.
                  </p>
                </div>
                <select
                  id="settings-auto-download"
                  className="settings-select"
                  value={autoDownloadNext}
                  onChange={(event) => setAutoDownloadNext(event.target.value)}
                  aria-label="Jumlah chapter yang diunduh otomatis"
                >
                  <option value="0">Nonaktif</option>
                  <option value="1">1 chapter</option>
                  <option value="2">2 chapter</option>
                  <option value="3">3 chapter</option>
                </select>
              </div>
              <div className="settings-row">
                <div>
                  <label htmlFor="settings-retention" className="font-semibold">Batas unduhan</label>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Chapter yang lebih lama dihapus otomatis saat membuka Unduhan. Khusus aplikasi HP/desktop; versi web tidak menyimpan unduhan.
                  </p>
                </div>
                <select
                  id="settings-retention"
                  className="settings-select"
                  value={retentionDays}
                  onChange={(event) => setRetentionDays(event.target.value)}
                  aria-label="Batas penyimpanan unduhan"
                >
                  <option value="0">Selamanya</option>
                  <option value="7">7 hari</option>
                  <option value="30">30 hari</option>
                  <option value="90">90 hari</option>
                </select>
              </div>
              <div className="settings-row">
                <div>
                  <p className="font-semibold">Cache baca</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {cacheStats
                      ? `${formatBytes(cacheStats.bytes)} · ${cacheStats.files.toLocaleString('id-ID')} gambar. Gambar chapter yang sudah dibuka tetap bisa dibaca saat offline.`
                      : 'Gambar chapter yang sudah dibuka disimpan agar tetap bisa dibaca saat offline.'}
                  </p>
                </div>
                <button
                  type="button"
                  className={`settings-cache-clear${cacheConfirm ? ' is-danger' : ''}`}
                  onClick={clearImageCache}
                  disabled={cacheBusy || !cacheStats || cacheStats.files === 0}
                  aria-label="Hapus cache gambar chapter"
                >
                  {cacheBusy
                    ? <Loader2 className="animate-spin" aria-hidden="true" />
                    : <Trash2 aria-hidden="true" />}
                  {cacheConfirm ? 'Yakin?' : 'Bersihkan'}
                </button>
              </div>
            </div>
            {cacheNote && (
              <p className="settings-links-hint mt-2" role="status">{cacheNote}</p>
            )}
          </section>
        )}

        {sectionKey === 'pembaruan' && (
          <section className="settings-detail-body" aria-label="Pembaruan">
            <div className="settings-update">
              <div className="settings-update-head">
                <div>
                  <p className="settings-update-title">
                    ToonAmora {appVersion ? `v${appVersion}` : ''}
                  </p>
                  <p className="settings-update-copy">
                    {updateInfo?.update_available
                      ? `Versi v${updateInfo.latest} sudah tersedia.`
                      : 'Periksa rilis terbaru langsung dari GitHub.'}
                  </p>
                </div>
                <button
                  type="button"
                  className="settings-update-check"
                  onClick={checkUpdate}
                  disabled={updateChecking || updateBusy}
                >
                  {updateChecking
                    ? <Loader2 className="animate-spin" aria-hidden="true" />
                    : <RefreshCw aria-hidden="true" />}
                  {updateChecking ? 'Memeriksa' : 'Periksa'}
                </button>
              </div>

              {updateInfo?.update_available && (
                <>
                  <div className="settings-update-meta">
                    <span>Terbaru v{updateInfo.latest}</span>
                    {formatReleaseDate(updateInfo.published_at) && (
                      <span>{formatReleaseDate(updateInfo.published_at)}</span>
                    )}
                  </div>
                  {updateInfo.notes && (
                    <details className="settings-update-details">
                      <summary>
                        Catatan rilis v{updateInfo.latest}
                        <ChevronDown aria-hidden="true" />
                      </summary>
                      <div className="settings-update-notes">{updateInfo.notes}</div>
                    </details>
                  )}
                  {!nativeUpdate && updateInfo.install && (
                    <div className="settings-update-install">
                      <p className="settings-update-channel">
                        <strong>{updateInfo.install.label}</strong>
                        <span>{updateInfo.install.detail}</span>
                      </p>
                      {updateInfo.install.command && (
                        <UpdateCommand
                          command={updateInfo.install.command}
                          copied={copiedCommand === updateInfo.install.command}
                          onCopy={copyCommand}
                        />
                      )}
                      {updateInfo.install_asset?.url && (
                        <a
                          className="settings-links-btn"
                          href={updateInfo.install_asset.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Download aria-hidden="true" />
                          Unduh {updateInfo.install_asset.name}
                        </a>
                      )}
                      {updateInfo.install.file_command && (
                        <UpdateCommand
                          command={updateInfo.install.file_command}
                          copied={copiedCommand === updateInfo.install.file_command}
                          onCopy={copyCommand}
                        />
                      )}
                    </div>
                  )}
                  {nativeUpdate && hasInstallableAsset ? (
                    <button
                      type="button"
                      className="settings-links-btn"
                      onClick={installUpdate}
                      disabled={updateBusy}
                    >
                      <Download aria-hidden="true" />
                      {updateBusy ? 'Memproses…' : 'Perbarui sekarang'}
                    </button>
                  ) : (
                    <a
                      className="settings-links-btn"
                      href={updateInfo.page_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink aria-hidden="true" />
                      Buka halaman rilis
                    </a>
                  )}
                </>
              )}

              {updateInfo && !updateInfo.update_available && (
                <p className="settings-update-ok">
                  <CheckCircle2 aria-hidden="true" />
                  Kamu sudah memakai versi terbaru.
                </p>
              )}

              {updateStatus.state !== 'idle' && (
                <p className={`settings-update-status${updateStatus.state === 'error' ? ' is-error' : ''}`}>
                  {updateStatus.state === 'error' && <AlertCircle aria-hidden="true" />}
                  {updateStatusText()}
                </p>
              )}

              {(updateStatus.state === 'downloading' || updateStatus.state === 'preparing') && (
                <div
                  className="settings-update-progress"
                  role="progressbar"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow={updateStatus.progress}
                >
                  <span style={{ width: `${updateStatus.progress}%` }} />
                </div>
              )}
            </div>
          </section>
        )}

        {sectionKey === 'latar-belakang' && (
          <section className="settings-detail-body" aria-label="Latar belakang">
            <div className="settings-list">
              <div className="settings-row" onClick={toggleKeepAlive}>
                <div>
                  <p className="font-semibold">Tetap berjalan di latar belakang</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {background.keepAlive
                      ? background.serviceActive
                        ? 'Aktif — notifikasi permanen menjaga aplikasi tetap hidup setelah keluar atau di-swipe dari Recent Apps.'
                        : 'Menunggu layanan aktif — izinkan notifikasi, lalu buka ulang aplikasi bila notifikasi permanen belum muncul.'
                      : nodeStatus.running
                        ? 'Mati — mode ini off, tetapi tunnel masih menjaga proses tetap hidup.'
                        : 'Mati — Android boleh mematikan aplikasi setelah kamu keluar.'}
                  </p>
                </div>
                <Switch
                  checked={background.keepAlive}
                  onChange={toggleKeepAlive}
                  label="Tetap berjalan di latar belakang"
                />
              </div>
              {background.keepAlive && !background.serviceActive && (
                <div className="settings-row" onClick={restoreBackground}>
                  <div>
                    <p className="font-semibold text-amber-400">Layanan latar belakang belum aktif</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Notifikasi permanen belum terpasang. Tekan Aktifkan untuk menyalakannya ulang.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="settings-links-btn"
                    onClick={(event) => {
                      event.stopPropagation();
                      restoreBackground();
                    }}
                  >
                    Aktifkan
                  </button>
                </div>
              )}
              {background.keepAlive && background.serviceActive
                && !background.notificationsBlocked && !background.notificationVisible && (
                <div className="settings-row" onClick={restoreBackground}>
                  <div>
                    <p className="font-semibold text-amber-400">Notifikasi layanan hilang</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Sistem menyembunyikan notifikasi permanen. Tekan Pasang ulang, lalu pastikan Autostart dan kunci Recent Apps aktif.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="settings-links-btn"
                    onClick={(event) => {
                      event.stopPropagation();
                      restoreBackground();
                    }}
                  >
                    Pasang ulang
                  </button>
                </div>
              )}
              {background.notificationsBlocked && (
                <div className="settings-row" onClick={openNotificationSettings}>
                  <div>
                    <p className="font-semibold text-amber-400">Notifikasi diblokir</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Izinkan notifikasi ToonAmora agar notifikasi layanan latar belakang tampil di panel atas.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="settings-links-btn"
                    onClick={(event) => {
                      event.stopPropagation();
                      openNotificationSettings();
                    }}
                  >
                    Buka
                  </button>
                </div>
              )}
              {activeBackground && (
                <div className="settings-row" onClick={openBattery}>
                  <div>
                    <p className="font-semibold">Izinkan di latar belakang</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {background.batteryOptimized
                        ? `Optimasi baterai masih aktif. Izinkan ToonAmora agar tidak dimatikan saat layar mati.${background.oem === 'xiaomi' ? ' Di MIUI/HyperOS pilih Tanpa batasan.' : ''}`
                        : background.oem === 'xiaomi'
                          ? 'Aktif — pastikan Battery saver untuk ToonAmora disetel Tanpa batasan.'
                          : 'Aktif — ToonAmora dikecualikan dari optimasi baterai.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="settings-links-btn"
                    onClick={(event) => {
                      event.stopPropagation();
                      openBattery();
                    }}
                  >
                    {background.batteryOptimized ? 'Izinkan' : 'Buka'}
                  </button>
                </div>
              )}
              {activeBackground && oemLabel && (
                <div className="settings-row" onClick={openAutostart}>
                  <div>
                    <p className="font-semibold">Autostart {oemLabel}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Aktifkan Autostart untuk ToonAmora agar layanan boleh hidup lagi setelah di-swipe.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="settings-links-btn"
                    onClick={(event) => {
                      event.stopPropagation();
                      openAutostart();
                    }}
                  >
                    Buka
                  </button>
                </div>
              )}
              {activeBackground && oemLabel && (
                <div className="settings-row">
                  <div>
                    <p className="font-semibold">Kunci kartu di Recent Apps</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Buka Recent Apps, tahan kartu ToonAmora, lalu ketuk ikon kunci. {oemLabel} menghentikan paksa aplikasi yang kartunya tidak dikunci saat di-swipe.
                    </p>
                  </div>
                </div>
              )}
            </div>
            {backgroundNote && (
              <p className="settings-links-hint mt-2 text-amber-400" role="status">{backgroundNote}</p>
            )}
            <p className="settings-links-hint mt-2">
              Notifikasi permanen dipasang ulang otomatis saat layanan aktif,
              setelah HP reboot, atau setelah aplikasi diperbarui. Bila tetap
              hilang setelah di-swipe, ikuti langkah Autostart, baterai, dan
              kunci Recent Apps di atas. Tombol "Matikan sementara" di notifikasi
              hanya menghentikan sesi itu dan notifikasi kembali saat aplikasi
              dibuka lagi. Wake lock hanya dipakai saat tunnel aktif, jadi mode
              ini tidak menguras baterai saat idle.
            </p>
            {oemHint && (
              <p className="settings-links-hint mt-2">{oemHint}</p>
            )}
          </section>
        )}

        {sectionKey === 'mirror-node' && (
          <section className="settings-detail-body" aria-label="Mirror node">
            <div className="settings-list">
              {nodeStatus.platform === 'android' && (
                <div className="settings-row">
                  <div>
                    <p className="font-semibold">Aplikasi dukungan</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {nodeStatus.installed
                        ? `Terpasang${nodeStatus.helperVersion ? ` v${nodeStatus.helperVersion}` : ''}. Hanya berisi cloudflared, tanpa ikon peluncur.`
                        : 'Belum terpasang. Tekan Pasang dulu; aplikasi terpisah ini hanya berisi cloudflared tanpa ikon peluncur.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="settings-links-btn"
                    onClick={installNode}
                    disabled={nodeInstalling}
                  >
                    {nodeActionLabel}
                  </button>
                </div>
              )}
              <div className="settings-row" onClick={toggleNode}>
                <div>
                  <p className="font-semibold">Aktifkan Cloudflare Tunnel</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {nodeStatus.running
                      ? 'Aktif — HP ini sedang membagikan ToonAmora ke internet.'
                      : nodeStatus.platform === 'android' && !nodeStatus.installed
                        ? 'Mati — pasang aplikasi dukungan dulu; tunnel menyala otomatis setelah terpasang.'
                        : 'Mati — tunnel tidak berjalan dan tidak menyala otomatis.'}
                  </p>
                </div>
                <Switch
                  checked={nodeStatus.running}
                  onChange={toggleNode}
                  label="Aktifkan mirror node"
                />
              </div>
            </div>
            {nodeNote && (
              <p className="settings-links-hint mt-2 text-amber-400" role="status">{nodeNote}</p>
            )}
            {nodeStatus.platform === 'android' && !nodeStatus.installed && (
              <p className="settings-links-hint mt-2" role="status">
                Langkah 1: tekan Pasang untuk memasang aplikasi dukungan. Setelah
                terpasang, kembali ke ToonAmora dan tunnel menyala otomatis.
              </p>
            )}
            <p className="settings-links-hint mt-2">
              Nyalakan hanya saat HP ini mau dipakai sebagai mirror toonamora.my.id.
              Kalau layanan berhenti atau HP baru dinyalakan, buka lagi aplikasi
              ini agar mirror menyala otomatis. Mirror memakai kuota internet.
            </p>
            <p className="settings-links-hint mt-2">
              Saat mirror aktif, ToonAmora tetap berjalan di latar belakang dan
              kartunya selalu tampil di Recent Apps.
            </p>
          </section>
        )}

        {sectionKey === 'tautan' && (
          <section className="settings-detail-body" aria-label="Buka tautan">
            <div className="settings-links">
              <div>
                <p className="settings-links-title">Link ToonAmora bisa terbuka langsung di aplikasi.</p>
                <p className="settings-links-copy">
                  Kalau link toonamora.my.id masih membuka browser, buka pengaturan
                  di bawah, pilih ToonAmora, lalu aktifkan tautan toonamora.my.id.
                  Untuk link dari Komiku, Wurmz, dan CGBUM, centang juga ketiga
                  situs itu.
                </p>
              </div>
              <button type="button" className="settings-links-btn" onClick={openLinkSettings}>
                <ExternalLink aria-hidden="true" />
                Buka pengaturan tautan
              </button>
              <p className="settings-links-hint">
                Bisa juga dari WhatsApp: tahan pesan berisi link, pilih Bagikan, lalu pilih ToonAmora.
              </p>
            </div>
          </section>
        )}

        {sectionKey === 'kopi' && (
          <section className="settings-detail-body" aria-label="Traktir kopi">
            <div className="settings-coffee">
              <div className="settings-coffee-copy">
                <p className="settings-coffee-title">ToonAmora tetap gratis.</p>
                <p>
                  Kalau mau mendukung, pindai QRIS ini pakai e-wallet atau m-banking.
                  Sekali scan, secangkir kopi untuk pengembang.
                </p>
              </div>
              <img
                className="settings-coffee-qr"
                src="/qris-kopi.webp"
                alt="QRIS untuk traktir kopi pengembang ToonAmora"
                width="640"
                height="901"
                loading="lazy"
              />
            </div>
          </section>
        )}

    </>
  );

  if (desktop) {
    const group = menuGroups.find((entry) => (
      entry.items.some((item) => item.key === desktopSection)
    ));
    const item = group?.items.find((entry) => entry.key === desktopSection);
    return (
      <main className="settings-desktop-main">
        <div className="settings-desktop-layout">
          <aside className="settings-desktop-side" aria-label="Navigasi pengaturan">
            <section className="settings-desktop-group" aria-labelledby="settings-desktop-akun">
              <h2 id="settings-desktop-akun" className="settings-label">Akun</h2>
              <Link to="/akun" className="settings-desktop-account">
                <DiamondAvatar className="settings-account-avatar">
                  {user ? initial : <UserRound />}
                </DiamondAvatar>
                <span className="settings-desktop-account-copy">
                  <strong>{accountTitle}</strong>
                  <small>{accountHint}</small>
                </span>
                <ChevronRight aria-hidden="true" />
              </Link>
            </section>

            {menuGroups.map((entry) => (
              <section
                key={entry.id}
                className="settings-desktop-group"
                aria-labelledby={`settings-desktop-${entry.id}`}
              >
                <h2 id={`settings-desktop-${entry.id}`} className="settings-label">
                  {entry.label}
                </h2>
                <nav className="settings-desktop-nav" aria-label={entry.label}>
                  {entry.items.map((menuItem) => {
                    const Icon = menuItem.icon;
                    const active = desktopSection === menuItem.key;
                    return (
                      <Link
                        key={menuItem.key}
                        to={`/pengaturan?section=${menuItem.key}`}
                        className={`settings-desktop-link${active ? ' is-active' : ''}`}
                        aria-current={active ? 'page' : undefined}
                        title={menuItem.description}
                      >
                        <span className="settings-desktop-link-icon" aria-hidden="true">
                          <RailDiamond />
                          <Icon />
                        </span>
                        <span>{menuItem.label}</span>
                      </Link>
                    );
                  })}
                </nav>
              </section>
            ))}
          </aside>

          <section
            className="settings-desktop-panel"
            aria-labelledby="settings-desktop-title"
          >
            <header className="settings-desktop-panel-head">
              <p className="settings-desktop-panel-kicker">
                {group?.label || 'Pengaturan'}
              </p>
              <h2 id="settings-desktop-title">{sectionMeta?.title || 'Pengaturan'}</h2>
              {item?.description && (
                <p className="settings-desktop-panel-desc">{item.description}</p>
              )}
            </header>
            {renderSectionBody(desktopSection)}
          </section>
        </div>

        {desktopApplyBar}
      </main>
    );
  }

  if (currentSection) {
    return (
      <div className="settings-page settings-detail animate-fade-in">
        <header className="settings-detail-head">
          <button
            type="button"
            className="settings-back"
            onClick={backToMenu}
            aria-label="Kembali ke Pengaturan"
          >
            <BackIcon />
          </button>
          <div className="settings-detail-title">
            <h1>{sectionMeta?.title}</h1>
          </div>
        </header>
        {renderSectionBody(currentSection)}
        {applyBar}
      </div>
    );
  }

  return (
    <div className="settings-page settings-menu animate-fade-in">
      <header className="settings-menu-head">
        <p className="kicker">ToonAmora</p>
        <h1>Pengaturan</h1>
      </header>

      <section className="settings-group" aria-labelledby="settings-akun">
        <h2 id="settings-akun" className="settings-label">Akun</h2>
        <Link to="/akun" className="settings-account-row">
          <span className="settings-account-main">
            <DiamondAvatar className="settings-account-avatar">
              {user ? initial : <UserRound />}
            </DiamondAvatar>
            <span>
              <strong>{accountTitle}</strong>
              <small>{accountHint}</small>
            </span>
          </span>
          <ChevronRight aria-hidden="true" />
        </Link>
      </section>

      {menuGroups.map((group) => (
        <section
          key={group.id}
          className="settings-group"
          aria-labelledby={`settings-group-${group.id}`}
        >
          <h2 id={`settings-group-${group.id}`} className="settings-label">{group.label}</h2>
          <div className="settings-menu-list">
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.key}
                  to={`/?mobile_view=settings&section=${item.key}`}
                  className="settings-menu-row"
                >
                  <DiamondAvatar className="settings-menu-icon">
                    <Icon />
                  </DiamondAvatar>
                  <span className="settings-menu-copy">
                    <strong>{item.label}</strong>
                    <small>{item.description}</small>
                  </span>
                  <ChevronRight className="settings-menu-chevron" aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        </section>
      ))}

      {applyBar}
    </div>
  );
}
