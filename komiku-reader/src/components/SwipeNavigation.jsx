import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { activeMobileTab, mobileTabsForDevice } from '../lib/mobileTabs';

const MIN_SWIPE_PX = 56;
const EDGE_GUARD_PX = 18;
const PAGE_OUT_MS = 170;
const PAGE_IN_MS = 210;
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

function resetStage(stage) {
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
  const animatingRef = useRef(false);
  const pendingEntryRef = useRef(null);
  const timerRef = useRef(0);
  const routeKey = `${location.pathname}${location.search}`;
  const prevRouteKeyRef = useRef(routeKey);

  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  useEffect(() => {
    if (prevRouteKeyRef.current === routeKey) return;
    prevRouteKeyRef.current = routeKey;
    const stage = stageRef.current;
    if (!stage) return;
    const entry = pendingEntryRef.current;
    pendingEntryRef.current = null;
    window.clearTimeout(timerRef.current);
    timerRef.current = 0;

    if (!entry) {
      animatingRef.current = false;
      resetStage(stage);
      return;
    }

    const width = stage.clientWidth || window.innerWidth;
    const fromX = entry.direction > 0 ? width : -width;
    stage.style.transition = 'none';
    stage.style.transform = `translate3d(${fromX}px, 0, 0)`;
    void stage.offsetWidth;
    stage.style.transition = `transform ${PAGE_IN_MS}ms ${SWIPE_EASING}`;
    stage.style.transform = 'translate3d(0, 0, 0)';
    timerRef.current = window.setTimeout(() => {
      timerRef.current = 0;
      animatingRef.current = false;
      resetStage(stageRef.current);
    }, PAGE_IN_MS + 40);
  }, [routeKey]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let start = null;
    let suppressClickUntil = 0;

    const snapBack = (stage) => {
      if (!stage) return;
      stage.style.transition = `transform 160ms ${SWIPE_EASING}`;
      stage.style.transform = 'translate3d(0, 0, 0)';
      timerRef.current = window.setTimeout(() => {
        timerRef.current = 0;
        resetStage(stageRef.current);
      }, 200);
    };

    const onTouchStart = (event) => {
      start = null;
      if (!media.matches || animatingRef.current || event.touches.length !== 1) return;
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

      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = 0;
        resetStage(stage);
      }

      start = {
        x: touch.clientX,
        y: touch.clientY,
        width: stage.clientWidth || window.innerWidth,
        index,
        tabs,
        pathname: current.pathname,
        search: current.search,
        started: false,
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
        start.started = true;
        stage.style.transition = 'none';
        stage.classList.add('is-swiping');
      } else if (Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx) * 1.5) {
        start = null;
        snapBack(stage);
        return;
      }

      const direction = dx < 0 ? 1 : -1;
      const next = start.tabs[start.index + direction];
      const offset = next ? dx : dx * 0.22;
      stage.style.transform = `translate3d(${offset}px, 0, 0)`;
    };

    const onTouchEnd = (event) => {
      if (!start) return;
      const state = start;
      start = null;
      if (!state.started) return;
      const stage = stageRef.current;
      if (!stage) return;
      const touch = event.changedTouches?.[0];
      if (!touch) {
        snapBack(stage);
        return;
      }

      const current = locationRef.current;
      if (current.pathname !== state.pathname || current.search !== state.search) {
        resetStage(stage);
        return;
      }

      const dx = touch.clientX - state.x;
      const dy = touch.clientY - state.y;
      const direction = dx < 0 ? 1 : -1;
      const next = state.tabs[state.index + direction];
      const distance = Math.abs(dx);
      const threshold = Math.min(84, Math.max(48, state.width * 0.18));
      const committed = distance >= MIN_SWIPE_PX
        && distance >= threshold
        && distance >= Math.abs(dy) * 1.25;

      if (committed && next) {
        suppressClickUntil = performance.now() + 400;
        if (reducedMotion.matches) {
          resetStage(stage);
          navigate(next.to);
          return;
        }
        animatingRef.current = true;
        const targetX = direction > 0 ? -state.width : state.width;
        stage.style.transition = `transform ${PAGE_OUT_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`;
        stage.style.transform = `translate3d(${targetX}px, 0, 0)`;
        timerRef.current = window.setTimeout(() => {
          timerRef.current = 0;
          pendingEntryRef.current = { direction };
          navigate(next.to);
        }, PAGE_OUT_MS);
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
      window.clearTimeout(timerRef.current);
      timerRef.current = 0;
    };
  }, [navigate]);

  return (
    <div className="swipe-stage" ref={stageRef}>
      {children}
    </div>
  );
}
