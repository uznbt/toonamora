import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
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
    }, toast.undo ? 8000 : 6500);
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
      <div className="reading-queue-toast-copy">
        <p className="reading-queue-toast-eyebrow">{toast.eyebrow}</p>
        {toast.message && <p className="reading-queue-toast-message">{toast.message}</p>}
      </div>
      <div className="reading-queue-toast-actions">
        {toast.undo && (
          <button type="button" className="reading-queue-toast-btn" onClick={undo}>
            Urungkan
          </button>
        )}
        {toast.viewQueue && (
          <button type="button" className="reading-queue-toast-btn is-primary" onClick={openQueue}>
            Lihat antrean
          </button>
        )}
        <button
          type="button"
          className="reading-queue-toast-close"
          onClick={() => dismissReadingQueueToast(toast.id)}
          aria-label="Tutup notifikasi antrean"
        >
          <X aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
