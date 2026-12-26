import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  applyReadingQueueToastUndo,
  dismissReadingQueueToast,
  useReadingQueueToast,
} from '../lib/readingQueue';

export default function ReadingQueueToast() {
  const navigate = useNavigate();
  const toast = useReadingQueueToast();

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => {
      dismissReadingQueueToast(toast.id);
    }, toast.undo ? 8000 : 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;

  const openQueue = () => {
    dismissReadingQueueToast(toast.id);
    navigate('/bookmark?tab=antrean');
  };

  const undo = () => {
    applyReadingQueueToastUndo(toast);
  };

  const content = (
    <div
      className={`reading-queue-toast is-${toast.tone || 'neutral'}`}
      role="status"
      aria-live="polite"
    >
      <span className="reading-queue-toast-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" focusable="false">
          <path d="M16 0 32 16 16 32 0 16Z" />
        </svg>
      </span>
      <div className="reading-queue-toast-copy">
        <p className="reading-queue-toast-title">{toast.title}</p>
        {toast.message && <p className="reading-queue-toast-message">{toast.message}</p>}
      </div>
      {toast.undo ? (
        <button type="button" className="reading-queue-toast-action" onClick={undo}>
          Urungkan
        </button>
      ) : toast.viewQueue ? (
        <button type="button" className="reading-queue-toast-action" onClick={openQueue}>
          Lihat antrean
        </button>
      ) : null}
    </div>
  );

  return createPortal(content, document.body);
}
