import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

let sheetHistorySequence = 0;
const SHEET_HISTORY_KEY = '__toonamoraSheet';

const prefersReducedMotion = () => (
  typeof window !== 'undefined'
  && typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

const Sheet = forwardRef(function Sheet(
  {
    titleId,
    title,
    kicker,
    leading = null,
    closeLabel = 'Tutup',
    overlayLabel = 'Tutup',
    className = '',
    onClose,
    children,
  },
  ref,
) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const dragRef = useRef(null);
  const closeTimerRef = useRef(null);
  const snapTimerRef = useRef(null);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragY, setDragY] = useState(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setOpen(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => () => {
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
  }, []);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    dragRef.current = null;
    if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
    setDragging(false);
    setDragY(null);
    if (prefersReducedMotion()) {
      onCloseRef.current?.();
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => onCloseRef.current?.(), 200);
  }, []);

  useImperativeHandle(ref, () => ({ close: requestClose }), [requestClose]);

  // Sisipkan satu entri riwayat selama sheet terbuka supaya gestur kembali
  // Android/menekan tombol back menutup sheet lebih dulu, bukan halaman di
  // belakangnya atau keluar aplikasi.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.history?.pushState !== 'function') {
      return undefined;
    }
    sheetHistorySequence += 1;
    const historyId = `${Date.now()}-${sheetHistorySequence}`;
    const currentState = window.history.state && typeof window.history.state === 'object'
      ? window.history.state
      : {};
    window.history.pushState(
      { ...currentState, [SHEET_HISTORY_KEY]: historyId },
      '',
      window.location.href,
    );
    const handlePopState = (event) => {
      if (event.state && event.state[SHEET_HISTORY_KEY] === historyId) return;
      requestClose();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (window.history.state && window.history.state[SHEET_HISTORY_KEY] === historyId) {
        window.history.back();
      }
    };
  }, [requestClose]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = 'hidden';
    const firstFocusable = dialogRef.current?.querySelector(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    (firstFocusable || dialogRef.current)?.focus?.({ preventScroll: true });

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        requestClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = dialogRef.current?.querySelectorAll(
        'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialogRef.current.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocus && typeof previousFocus.focus === 'function') {
        window.requestAnimationFrame(() => previousFocus.focus());
      }
    };
  }, [requestClose]);

  const handlePointerDown = (event) => {
    if (closingRef.current) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 768px)').matches) return;
    if (event.target.closest('button, a, input, select, textarea')) return;
    if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
    dragRef.current = {
      pointerId: event.pointerId,
      captureEl: event.currentTarget,
      startY: event.clientY,
      lastY: event.clientY,
      lastTime: event.timeStamp || performance.now(),
      velocity: 0,
      offset: 0,
      started: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const offset = Math.max(0, event.clientY - drag.startY);
    if (!drag.started) {
      if (offset < 4) return;
      drag.started = true;
      setDragging(true);
    }
    const now = event.timeStamp || performance.now();
    const elapsed = Math.max(1, now - drag.lastTime);
    drag.velocity = (event.clientY - drag.lastY) / elapsed;
    drag.lastY = event.clientY;
    drag.lastTime = now;
    drag.offset = offset;
    setDragY(offset);
  };

  const finishDrag = (event, cancelled) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.captureEl?.hasPointerCapture?.(event.pointerId)) {
      drag.captureEl.releasePointerCapture(event.pointerId);
    }
    if (!drag.started) return;
    const shouldClose = !cancelled && (drag.offset > 96 || (drag.velocity > 0.55 && drag.offset > 24));
    setDragging(false);
    setDragY(null);
    if (shouldClose) {
      requestClose();
      return;
    }
    setDragY(0);
    snapTimerRef.current = window.setTimeout(() => {
      setDragY((current) => (current === 0 ? null : current));
    }, 280);
  };

  const sheet = (
    <div className={`sheet-layer${open ? ' is-open' : ''}${closing ? ' is-closing' : ''}`}>
      <button
        type="button"
        className="sheet-overlay"
        aria-label={overlayLabel}
        tabIndex={-1}
        onClick={requestClose}
      />
      <section
        ref={dialogRef}
        className={`sheet-panel${dragging ? ' is-dragging' : ''}${className ? ` ${className}` : ''}`}
        style={dragY !== null ? { transform: `translateY(${dragY}px)` } : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div
          className="sheet-top"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(event) => finishDrag(event, false)}
          onPointerCancel={(event) => finishDrag(event, true)}
        >
          <div className="sheet-handle" aria-hidden="true">
            <span />
          </div>
          <header className="sheet-head">
            <div className="sheet-head-id">
              {leading}
              <div className="sheet-head-copy">
                {kicker && <p className="kicker">{kicker}</p>}
                <h2 id={titleId}>{title}</h2>
              </div>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={requestClose}
              className="icon-btn"
              aria-label={closeLabel}
            >
              <X aria-hidden="true" />
            </button>
          </header>
        </div>
        {children}
      </section>
    </div>
  );

  return createPortal(sheet, document.body);
});

export default Sheet;
