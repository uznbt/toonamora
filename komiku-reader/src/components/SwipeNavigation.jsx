import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { activeMobileTab, mobileTabsForDevice } from '../lib/mobileTabs';

const MIN_SWIPE_PX = 56;
const MAX_SWIPE_MS = 700;
const EDGE_GUARD_PX = 18;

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

export default function SwipeNavigation() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);

  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    let start = null;
    let suppressClickUntil = 0;

    const onTouchStart = (event) => {
      start = null;
      if (!media.matches || event.touches.length !== 1) return;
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
        at: performance.now(),
        index,
        tabs,
        pathname: current.pathname,
        search: current.search,
      };
    };

    const onTouchMove = (event) => {
      if (!start || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dx = Math.abs(touch.clientX - start.x);
      const dy = Math.abs(touch.clientY - start.y);
      if (dy > 24 && dy > dx * 1.3) start = null;
    };

    const onTouchEnd = (event) => {
      if (!start) return;
      const state = start;
      start = null;
      const touch = event.changedTouches?.[0];
      if (!touch) return;
      if (performance.now() - state.at > MAX_SWIPE_MS) return;

      const current = locationRef.current;
      if (current.pathname !== state.pathname || current.search !== state.search) return;

      const dx = touch.clientX - state.x;
      const dy = touch.clientY - state.y;
      if (Math.abs(dx) < MIN_SWIPE_PX) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.4) return;

      const next = state.tabs[state.index + (dx < 0 ? 1 : -1)];
      if (!next) return;

      suppressClickUntil = performance.now() + 400;
      navigate(next.to);
    };

    const onTouchCancel = () => {
      start = null;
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
    };
  }, [navigate]);

  return null;
}
