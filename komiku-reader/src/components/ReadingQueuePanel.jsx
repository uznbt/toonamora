import { Link, useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, ListPlus, Play, Trash2 } from 'lucide-react';
import { coverUrl } from '../lib/covers';
import {
  READING_QUEUE_MAX,
  clearReadingQueue,
  moveReadingQueueItem,
  queueItemReaderPath,
  removeReadingQueueItem,
  useReadingQueue,
} from '../lib/readingQueue';

export default function ReadingQueuePanel() {
  const navigate = useNavigate();
  const queue = useReadingQueue();
  const { items, count } = queue;
  const firstOpenableIndex = items.findIndex((item) => item.unavailable !== true);
  const firstOpenable = firstOpenableIndex >= 0 ? items[firstOpenableIndex] : null;
  const unavailableCount = items.filter((item) => item.unavailable === true).length;

  const startQueue = () => {
    if (!firstOpenable) return;
    navigate(queueItemReaderPath(firstOpenable));
  };

  if (items.length === 0) {
    return (
      <div className="queue-panel">
        <div className="library-empty queue-empty" role="status">
          <ListPlus aria-hidden="true" />
          <div>
            <p>Antrean masih kosong</p>
            <span>
              Tekan lama sebuah kartu judul atau buka halaman detail untuk menambah chapter ke antrean.
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section className="queue-panel" aria-label="Antrean baca">
      <div className="queue-panel-bar">
        <div className="queue-panel-summary">
          <p className="queue-panel-kicker">URUTAN BACA</p>
          <p className="queue-panel-count">
            {count}/{READING_QUEUE_MAX} chapter
            {unavailableCount > 0 ? ` · ${unavailableCount} akan dilewati` : ''}
          </p>
        </div>
        <div className="queue-panel-actions">
          <button
            type="button"
            className="btn-primary queue-start-btn"
            onClick={startQueue}
            disabled={!firstOpenable}
          >
            <Play aria-hidden="true" />
            Mulai antrean
          </button>
          <button
            type="button"
            className="btn-text queue-clear-btn"
            onClick={() => clearReadingQueue()}
            aria-label="Kosongkan antrean"
          >
            Kosongkan
          </button>
        </div>
      </div>

      {!firstOpenable && (
        <p className="queue-panel-note" role="status">
          Tidak ada chapter yang bisa dibuka di antrean ini. Hapus atau ganti chapter yang dilewati.
        </p>
      )}

      <ol className="queue-list">
        {items.map((item, index) => {
          const cover = coverUrl(item.cover);
          const unavailable = item.unavailable === true;
          const openable = !unavailable;
          const label = item.chapterLabel || (item.chapterNum != null ? `Chapter ${item.chapterNum}` : 'Chapter');
          const content = (
            <>
              <span className="queue-row-cover" aria-hidden="true">
                {cover ? (
                  <img
                    src={cover}
                    alt=""
                    width="72"
                    height="72"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <span>{String(item.title || '').trim().slice(0, 1).toUpperCase() || '?'}</span>
                )}
              </span>
              <span className="queue-row-copy">
                <span className="queue-row-title">{item.title}</span>
                <span className="queue-row-meta">
                  {label}
                  {unavailable && <span className="queue-row-skipped">Akan dilewati</span>}
                </span>
              </span>
            </>
          );

          return (
            <li key={item.id} className={`queue-row${unavailable ? ' is-unavailable' : ''}`}>
              {openable ? (
                <Link to={queueItemReaderPath(item)} className="queue-row-main">
                  {content}
                </Link>
              ) : (
                <span className="queue-row-main is-static">
                  {content}
                </span>
              )}
              <div className="queue-row-actions">
                <button
                  type="button"
                  className="queue-icon-btn"
                  onClick={() => moveReadingQueueItem(item.id, -1)}
                  disabled={index === 0}
                  aria-label={`Naikkan ${item.title} ${label}`}
                  title="Naikkan"
                >
                  <ArrowUp aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="queue-icon-btn"
                  onClick={() => moveReadingQueueItem(item.id, 1)}
                  disabled={index === items.length - 1}
                  aria-label={`Turunkan ${item.title} ${label}`}
                  title="Turunkan"
                >
                  <ArrowDown aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="queue-icon-btn is-danger"
                  onClick={() => removeReadingQueueItem(item.id)}
                  aria-label={`Hapus ${item.title} ${label} dari antrean`}
                  title="Hapus dari antrean"
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
