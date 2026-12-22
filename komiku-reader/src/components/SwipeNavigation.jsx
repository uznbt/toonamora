import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { activeMobileTab, mobileTabsForDevice } from '../lib/mobileTabs';

const MIN_SWIPE_PX = 56;
const EDGE_GUARD_PX = 18;
const DRAG_RATIO = 0.16;
const MAX_DRAG_PX = 14;
const SNAP_MS = 140;
const TRANSITION_MS = 260;
const SWIPE_EASING = 'cubic-bezier(0.22, 0.72, 0.2, 1)';

function isBlockedTarget(target) {
  if (!(target instanceof Element)) return true;
  if (target.closest('input, textarea, select, [contenteditable="true"], [data-swipe-ignore], .mobile-nav, .app-nav, [role="dialog"], [aria-modal="true"]')) {
    return true;
  }
  let node = target;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    if (style.overflowX === 'auto' || style.overflowX === 'scroll') return true;
    node = node.parentElement;
  }
  return false;
}

function clearStage(stage) {
  if (!stage) return;
  stage.style.transition = '';
  stage.style.transform = '';
  stage.classList.remove('is-swiping');
}

export default function SwipeNavigation({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);
  const stageRef = useRef(null);
  const transitioningRef = useRef(false);
  const timerRef = useRef(0);

  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  useEffect(() => () => {
    window.clearTimeout(timerRef.current);
    timerRef.current = 0;
    if (document.documentElement.dataset.swipeDir) {
      delete document.documentElement.dataset.swipeDir;
    }
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let start = null;
    let suppressClickUntil = 0;

    const snapBack = (stage) => {
      if (!stage) return;
      window.clearTimeout(timerRef.current);
      stage.style.transition = `transform ${SNAP_MS}ms ${SWIPE_EASING}`;
      stage.style.transform = 'translate3d(0, 0, 0)';
      timerRef.current = window.setTimeout(() => {
        timerRef.current = 0;
        clearStage(stageRef.current);
      }, SNAP_MS + 30);
    };

    const commitNavigation = (to, direction) => {
      if (transitioningRef.current) return;
      const stage = stageRef.current;
      window.clearTimeout(timerRef.current);
      timerRef.current = 0;
      clearStage(stage);

      const run = () => {
        flushSync(() => navigate(to));
      };

      if (reducedMotion.matches || typeof document.startViewTransition !== 'function') {
        run();
        return;
      }

      transitioningRef.current = true;
      const root = document.documentElement;
      root.dataset.swipeDir = direction > 0 ? 'next' : 'prev';
      let transition;
      try {
        transition = document.startViewTransition(run);
      } catch {
        delete root.dataset.swipeDir;
        transitioningRef.current = false;
        run();
        return;
      }
      const done = () => {
        transitioningRef.current = false;
        delete root.dataset.swipeDir;
      };
      transition.finished.then(done, done);
    };

    const onTouchStart = (event) => {
      start = null;
      if (!media.matches || transitioningRef.current || event.touches.length !== 1) return;
      const stage = stageRef.current;
      if (!stage) return;
      const touch = event.touches[0];
      if (touch.clientX <= EDGE_GUARD_PX || touch.clientX >= window.innerWidth - EDGE_GUARD_PX) return;
      if (isBlockedTarget(event.target)) return;

      const current = locationRef.current;
      const active = activeMobileTab(current.pathname, current.search);
      const tabs = mobileTabsForDevice();
      const index = tabs.findIndex((tab) => tab.key === active);
      if (index === -1) return;

      start = {
        x: touch.clientX,
        y: touch.clientY,
        index,
        tabs,
        pathname: current.pathname,
        search: current.search,
        started: false,
        direction: 0,
        next: null,
      };
    };

    const onTouchMove = (event) => {
      if (!start || event.touches.length !== 1) {
        start = null;
        return;
      }
      const stage = stageRef.current;
      if (!stage) return;
      const touch = event.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;

      if (!start.started) {
        if (dy > 24 && dy > Math.abs(dx) * 1.3) {
          start = null;
          return;
        }
        if (Math.abs(dx) < 8) return;
        if (Math.abs(dx) < dy * 1.1) {
          start = null;
          return;
        }
        const direction = dx < 0 ? 1 : -1;
        const next = start.tabs[start.index + direction];
        if (!next) {
          start = null;
          return;
        }
        start.started = true;
        start.direction = direction;
        start.next = next;
        if (timerRef.current) {
          window.clearTimeout(timerRef.current);
          timerRef.current = 0;
          clearStage(stage);
        }
        stage.style.transition = 'none';
        stage.classList.add('is-swiping');
      } else if (Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx) * 1.5) {
        start = null;
        snapBack(stage);
        return;
      }

      const pull = Math.max(-MAX_DRAG_PX, Math.min(MAX_DRAG_PX, dx * DRAG_RATIO));
      stage.style.transform = `translate3d(${pull}px, 0, 0)`;
    };

    const onTouchEnd = (event) => {
      if (!start) return;
      const state = start;
      start = null;
      if (!state.started) return;
      const stage = stageRef.current;
      if (!stage) return;
      const touch = event.changedTouches?.[0];
      const current = locationRef.current;
      if (!touch || current.pathname !== state.pathname || current.search !== state.search) {
        snapBack(stage);
        return;
      }

      const dx = touch.clientX - state.x;
      const dy = touch.clientY - state.y;
      const direction = dx < 0 ? 1 : -1;
      const next = state.tabs[state.index + direction];
      const distance = Math.abs(dx);
      const committed = direction === state.direction
        && distance >= MIN_SWIPE_PX
        && distance >= Math.abs(dy) * 1.25
        && next;

      if (committed) {
        suppressClickUntil = performance.now() + 400;
        commitNavigation(next.to, direction);
        return;
      }
      snapBack(stage);
    };

    const onTouchCancel = () => {
      if (!start) return;
      const wasStarted = start.started;
      start = null;
      if (wasStarted) snapBack(stageRef.current);
    };

    const onClickCapture = (event) => {
      if (performance.now() >= suppressClickUntil) return;
      suppressClickUntil = 0;
      event.preventDefault();
      event.stopPropagation();
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });
    document.addEventListener('click', onClickCapture, true);
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
      document.removeEventListener('click', onClickCapture, true);
      clearStage(stageRef.current);
      window.clearTimeout(timerRef.current);
      timerRef.current = 0;
      delete document.documentElement.dataset.swipeDir;
      transitioningRef.current = false;
    };
  }, [navigate]);

  return (
    <div className="swipe-stage" ref={stageRef}>
      {children}
    </div>
  );
}
