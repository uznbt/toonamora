import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  Check,
  CheckCheck,
  MessageCircle,
  Settings,
  Trash2,
  UserRound,
} from 'lucide-react';
import BackIcon from '../components/BackIcon';
import {
  NOTIFICATION_TABS,
  NOTIFICATION_TYPE_LABELS,
  clearNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  removeNotification,
  unreadNotificationCount,
  useNotifications,
} from '../lib/notifications';
import './Notifications.css';

const CATEGORY_META = {
  komik: { label: 'Komik', Icon: BookOpen },
  komunitas: { label: 'Komunitas', Icon: MessageCircle },
  akun: { label: 'Akun', Icon: UserRound },
};

const EMPTY_STATES = {
  all: {
    Icon: Bell,
    title: 'Belum ada notifikasi',
    body: 'Kabar chapter baru, judul baru, dan rilis aplikasi bakal muncul di sini.',
  },
  komik: {
    Icon: BookOpen,
    title: 'Belum ada kabar komik',
    body: 'Simpan judul ke Pustaka supaya chapter barunya masuk ke sini.',
  },
  komunitas: {
    Icon: MessageCircle,
    title: 'Belum ada aktivitas komunitas',
    body: 'Fitur komunitas belum tersedia. Notifikasi komentar dan aktivitas lain akan muncul di sini nanti.',
  },
  akun: {
    Icon: UserRound,
    title: 'Belum ada aktivitas akun',
    body: 'Info rilis aplikasi dan kabar akun bakal tampil di sini.',
  },
};

function formatRelativeTime(timestamp) {
  const time = Number(timestamp) || 0;
  const diff = Date.now() - time;
  if (!Number.isFinite(diff) || diff < 60_000) return 'Baru saja';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Kemarin';
  if (days < 7) return `${days} hari lalu`;
  return new Date(time).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatFullDate(timestamp) {
  return new Date(Number(timestamp) || Date.now()).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function tabFromSearchParams(searchParams) {
  const raw = searchParams.get('tab');
  return NOTIFICATION_TABS.some((tab) => tab.key === raw) ? raw : 'all';
}

function startOfDay(timestamp) {
  const date = new Date(Number(timestamp) || 0);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

const DAY_GROUPS = [
  { key: 'today', label: 'Hari ini' },
  { key: 'yesterday', label: 'Kemarin' },
  { key: 'earlier', label: 'Lebih lama' },
];

function dayGroupFor(timestamp, now) {
  const day = startOfDay(timestamp);
  const today = startOfDay(now);
  if (day >= today) return 'today';
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === yesterday.getTime()) return 'yesterday';
  return 'earlier';
}

function formatBadgeCount(count) {
  return count > 99 ? '99+' : String(count);
}

export default function Notifications() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const items = useNotifications();
  const activeTab = tabFromSearchParams(searchParams);
  const unreadOnly = searchParams.get('unread') === '1';

  const unreadTotal = unreadNotificationCount(items);
  const unreadByTab = useMemo(() => {
    const counts = { all: 0, komik: 0, komunitas: 0, akun: 0 };
    for (const item of items) {
      if (item.read) continue;
      counts.all += 1;
      if (counts[item.category] !== undefined) counts[item.category] += 1;
    }
    return counts;
  }, [items]);

  const tabItems = activeTab === 'all'
    ? items
    : items.filter((item) => item.category === activeTab);
  const visibleItems = unreadOnly
    ? tabItems.filter((item) => !item.read)
    : tabItems;
  const activeUnread = unreadByTab[activeTab] || 0;

  const dayGroups = useMemo(() => {
    const now = Date.now();
    const buckets = new Map(DAY_GROUPS.map((group) => [group.key, { ...group, items: [] }]));
    for (const item of visibleItems) {
      const key = dayGroupFor(item.createdAt, now);
      buckets.get(key)?.items.push(item);
    }
    return DAY_GROUPS
      .map((group) => buckets.get(group.key))
      .filter((group) => group.items.length > 0);
  }, [visibleItems]);

  const setTab = (key) => {
    const next = new URLSearchParams(searchParams);
    if (key === 'all') next.delete('tab');
    else next.set('tab', key);
    setSearchParams(next, { replace: true });
  };

  const toggleUnreadOnly = () => {
    const next = new URLSearchParams(searchParams);
    if (unreadOnly) next.delete('unread');
    else next.set('unread', '1');
    setSearchParams(next, { replace: true });
  };

  const goBack = () => {
    const idx = window.history.state?.idx;
    if (typeof idx === 'number' && idx > 0) {
      navigate(-1);
      return;
    }
    navigate('/');
  };

  const handleClearAll = () => {
    if (!items.length) return;
    if (window.confirm('Hapus semua notifikasi?')) clearNotifications();
  };

  const activeTabLabel = NOTIFICATION_TABS.find((tab) => tab.key === activeTab)?.label || 'Semua';
  const hasReadHiddenByFilter = unreadOnly && tabItems.length > visibleItems.length;
  const empty = hasReadHiddenByFilter
    ? {
        Icon: CheckCheck,
        title: 'Semua sudah dibaca',
        body: activeTab === 'all'
          ? 'Tidak ada notifikasi yang belum dibaca.'
          : `Tidak ada notifikasi di tab ${activeTabLabel} yang belum dibaca.`,
      }
    : EMPTY_STATES[activeTab] || EMPTY_STATES.all;
  const EmptyIcon = empty.Icon;

  return (
    <main className="notifications-page">
      <header className="notifications-head">
        <div className="notifications-title-row">
          <button
            type="button"
            className="notifications-back"
            onClick={goBack}
            aria-label="Kembali"
            title="Kembali"
          >
            <BackIcon />
          </button>
          <div>
            <p className="kicker">Pusat notifikasi</p>
            <h1 className="page-title">Notifikasi</h1>
          </div>
        </div>
        <p className="page-lede">
          Kabar chapter baru, judul baru, dan rilis aplikasi tersimpan di sini
          walau notifikasi sistem sedang dimatikan.
        </p>
      </header>

      <div className="notifications-toolbar">
        <div className="segmented notifications-tabs" role="group" aria-label="Filter notifikasi">
          {NOTIFICATION_TABS.map((tab) => {
            const count = unreadByTab[tab.key] || 0;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={activeTab === tab.key}
                aria-label={count > 0 ? `${tab.label}, ${count} belum dibaca` : tab.label}
                onClick={() => setTab(tab.key)}
              >
                {tab.label}
                {count > 0 && (
                  <span className="notif-tab-count" aria-hidden="true">
                    {formatBadgeCount(count)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      {items.length > 0 && (
        <div className="notifications-controls">
          <button
            type="button"
            className={`notif-unread-filter${unreadOnly ? ' is-active' : ''}`}
            aria-pressed={unreadOnly}
            aria-label={activeUnread > 0 ? `Belum dibaca, ${activeUnread} notifikasi` : 'Belum dibaca'}
            onClick={toggleUnreadOnly}
          >
            <span className="notif-unread-filter-dot" aria-hidden="true" />
            Belum dibaca
            {activeUnread > 0 && (
              <span className="notif-filter-count" aria-hidden="true">
                {formatBadgeCount(activeUnread)}
              </span>
            )}
          </button>
          <div className="notifications-actions">
            <button
              type="button"
              className="notifications-action-btn"
              onClick={markAllNotificationsRead}
              disabled={unreadTotal === 0}
            >
              <CheckCheck aria-hidden="true" />
              Tandai semua dibaca
            </button>
            <button
              type="button"
              className="notifications-action-btn is-danger"
              onClick={handleClearAll}
            >
              <Trash2 aria-hidden="true" />
              Hapus semua
            </button>
          </div>
        </div>
      )}

      {visibleItems.length === 0 ? (
        <section className="notifications-empty" role="status" aria-live="polite">
          <span className="notifications-empty-icon" aria-hidden="true">
            <EmptyIcon />
          </span>
          <h2>{empty.title}</h2>
          <p>{empty.body}</p>
          {hasReadHiddenByFilter && (
            <button
              type="button"
              className="notif-empty-action"
              onClick={toggleUnreadOnly}
            >
              Tampilkan semua
            </button>
          )}
        </section>
      ) : (
        <div className="notifications-groups">
          {dayGroups.map((group) => (
            <section
              key={group.key}
              className="notif-group"
              aria-labelledby={`notif-group-${group.key}`}
            >
              <h2 id={`notif-group-${group.key}`} className="notif-group-title">
                {group.label}
              </h2>
              <ul className="notifications-list">
                {group.items.map((item) => {
                  const meta = CATEGORY_META[item.category] || CATEGORY_META.akun;
                  const Icon = meta.Icon;
                  const typeLabel = NOTIFICATION_TYPE_LABELS[item.type] || 'Info';
                  const isUnread = !item.read;
                  return (
                    <li key={item.id} className={`notif-item${isUnread ? ' is-unread' : ''}`}>
                      {isUnread && <span className="notif-unread-dot" aria-hidden="true" />}
                      <Link
                        to={item.url || '/notifikasi'}
                        className="notif-item-main"
                        onClick={() => {
                          if (isUnread) markNotificationRead(item.id);
                        }}
                      >
                        <span className="notif-icon" aria-hidden="true">
                          <Icon />
                        </span>
                        <span className="notif-copy">
                          <span className="notif-meta">
                            <span>{meta.label}</span>
                            <span aria-hidden="true">·</span>
                            <span>{typeLabel}</span>
                            {isUnread && <span className="sr-only">Belum dibaca</span>}
                          </span>
                          <span className="notif-item-title">{item.title}</span>
                          {item.body && <span className="notif-item-body">{item.body}</span>}
                          <time
                            className="notif-item-time"
                            dateTime={new Date(item.createdAt).toISOString()}
                            title={formatFullDate(item.createdAt)}
                          >
                            {formatRelativeTime(item.createdAt)}
                          </time>
                        </span>
                      </Link>
                      <div className="notif-item-actions">
                        {isUnread && (
                          <button
                            type="button"
                            className="notif-icon-btn"
                            onClick={() => markNotificationRead(item.id)}
                            aria-label={`Tandai dibaca: ${item.title}`}
                            title="Tandai dibaca"
                          >
                            <Check aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="notif-icon-btn is-danger"
                          onClick={() => removeNotification(item.id)}
                          aria-label={`Hapus notifikasi: ${item.title}`}
                          title="Hapus"
                        >
                          <Trash2 aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Link
        to="/?mobile_view=settings&section=notifikasi"
        className="notifications-prefs"
      >
        <Settings aria-hidden="true" />
        Atur preferensi notifikasi
      </Link>
    </main>
  );
}
