import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { UNSAFE_LocationContext, useLocation, useNavigate } from 'react-router-dom';
import { activeMobileTab, mobileTabsForDevice } from '../lib/mobileTabs';
import useMediaQuery from '../lib/useMediaQuery';

const PANE_CONFIG = {
  home: { page: 'Home', pathname: '/', search: '' },
  cari: { page: 'SearchMobile', pathname: '/cari', search: '' },
  pustaka: { page: 'Pustaka', pathname: '/pustaka', search: '' },
  koleksi: { page: 'Home', pathname: '/', search: '?mobile_view=bookmark' },
  unduhan: { page: 'Downloads', pathname: '/unduhan', search: '' },
};

const MIN_SWIPE_PX = 48;
const EDGE_GUARD_PX = 18;
const SLIDE_MS = 210;
const SNAP_MS = 160;
const SWIPE_EASING = 'cubic-bezier(0.22, 0.72, 0.2, 1)';

function paneLocation(key, activeKey, realLocation) {
  if (key === activeKey) return realLocation;
  const base = PANE_CONFIG[key] || { pathname: '/', search: '' };
  return {
    pathname: base.pathname,
    search: base.search,
    hash: '',
    state: null,
    key: `pane-${key}`,
  };
}

function hasHorizontalScroller(target) {
  let node = target instanceof Element ? target : null;
  while (node && !node.classList?.contains('tab-pane')) {
    const style = window.getComputedStyle(node);
    if ((style.overflowX === 'auto' || style.overflowX === 'scroll') && node.scrollWidth > node.clientWidth + 2) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

function isBlockedTarget(target) {
  if (!(target instanceof Element)) return true;
  if (target.closest('input, textarea, select, [contenteditable="true"], [data-swipe-ignore], .mobile-nav, .app-nav, [role="dialog"], [aria-modal="true"]')) {
    return true;
  }
  return hasHorizontalScroller(target);
}

export default function MobileTabPager({ pages, fallback, children }) {
  const isMobile = useMediaQuery('(max-width: 767px)');
  const location = useLocation();
  const navigate = useNavigate();
  const tabs = useMemo(() => mobileTabsForDevice(), []);
  const activeKey = activeMobileTab(location.pathname, location.search);
  const activeIndex = tabs.findIndex((tab) => tab.key === activeKey);

  const mobileView = new URLSearchParams(location.search).get('mobile_view') || '';
  const isTabPath = location.pathname === '/'
    || location.pathname === '/cari'
    || location.pathname === '/pustaka'
    || location.pathname === '/unduhan';
  const isSettings = location.pathname === '/' && mobileView === 'settings';
  const showPager = isMobile && isTabPath && !isSettings && activeIndex >= 0;

  const viewportRef = useRef(null);
  const trackRef = useRef(null);
  const paneRefs = useRef({});
  const dragRef = useRef(null);
  const animatingRef = useRef(false);
  const pendingSwipeKeyRef = useRef('');
  const commitTimerRef = useRef(0);
  const resetTimerRef = useRef(0);
  const suppressClickUntilRef = useRef(0);
  const activeKeyRef = useRef(activeKey);
  const activeIndexRef = useRef(activeIndex);
  const prevShowRef = useRef(false);
  const prevActiveKeyRef = useRef('');
  const prevActiveIndexRef = useRef(-1);

  const [mountedKeys, setMountedKeys] = useState(
    () => (activeIndex >= 0 ? [activeKey] : []),
  );
  const [activeHeight, setActiveHeight] = useState(0);

  useEffect(() => {
    activeKeyRef.current = activeKey;
    activeIndexRef.current = activeIndex;
  }, [activeKey, activeIndex]);

  useEffect(() => {
    const onClickCapture = (event) => {
      if (performance.now() >= suppressClickUntilRef.current) return;
      suppressClickUntilRef.current = 0;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener('click', onClickCapture, true);
    return () => {
      document.removeEventListener('click', onClickCapture, true);
      window.clearTimeout(commitTimerRef.current);
      window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const ensureKeys = useCallback((keys) => {
    setMountedKeys((prev) => {
      let changed = false;
      const next = [...prev];
      for (const key of keys) {
        if (key && !next.includes(key)) {
          next.push(key);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const mountNeighbors = useCallback(() => {
    if (activeIndex < 0) return;
    const keys = [tabs[activeIndex]?.key];
    if (tabs[activeIndex - 1]) keys.push(tabs[activeIndex - 1].key);
    if (tabs[activeIndex + 1]) keys.push(tabs[activeIndex + 1].key);
    ensureKeys(keys);
  }, [activeIndex, tabs, ensureKeys]);

  useEffect(() => {
    if (!showPager || activeIndex < 0) return undefined;
    ensureKeys([activeKey]);
    const timer = window.setTimeout(mountNeighbors, 450);
    return () => window.clearTimeout(timer);
  }, [showPager, activeIndex, activeKey, ensureKeys, mountNeighbors]);

  useLayoutEffect(() => {
    if (!showPager) return undefined;
    const el = paneRefs.current[activeKey];
    if (!el) return undefined;
    const measure = () => {
      const next = Math.ceil(el.getBoundingClientRect().height);
      setActiveHeight((prev) => (Math.abs(prev - next) > 0.5 ? next : prev));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [showPager, activeKey]);

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!showPager) {
      prevShowRef.current = false;
      prevActiveKeyRef.current = '';
      prevActiveIndexRef.current = -1;
      pendingSwipeKeyRef.current = '';
      animatingRef.current = false;
      if (track) {
        track.style.transition = '';
        track.style.transform = '';
        track.classList.remove('is-dragging');
      }
      return;
    }
    if (!track) return;

    const prevIndex = prevActiveIndexRef.current;
    const pendingKey = pendingSwipeKeyRef.current;

    if (pendingKey) {
      pendingSwipeKeyRef.current = '';
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = 0;
      track.style.transition = '';
      track.style.transform = '';
      track.classList.remove('is-dragging');
      animatingRef.current = false;
    }

    if (!prevShowRef.current) {
      prevShowRef.current = true;
      track.style.transition = '';
      track.style.transform = '';
    } else if (!pendingKey && prevIndex >= 0 && prevIndex !== activeIndex) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = 0;
      track.classList.remove('is-dragging');
      const diff = activeIndex - prevIndex;
      const width = viewportRef.current?.clientWidth || window.innerWidth;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (Math.abs(diff) === 1 && !reduced && width > 0) {
        animatingRef.current = true;
        track.style.transition = 'none';
        track.style.transform = `translate3d(${diff * width}px, 0, 0)`;
        void track.offsetWidth;
        track.style.transition = `transform ${SLIDE_MS}ms ${SWIPE_EASING}`;
        track.style.transform = 'translate3d(0, 0, 0)';
        resetTimerRef.current = window.setTimeout(() => {
          resetTimerRef.current = 0;
          animatingRef.current = false;
          if (trackRef.current) {
            trackRef.current.style.transition = '';
            trackRef.current.style.transform = '';
          }
        }, SLIDE_MS + 30);
      } else {
        track.style.transition = '';
        track.style.transform = '';
      }
    }

    if (prevActiveKeyRef.current && prevActiveKeyRef.current !== activeKey) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    prevActiveKeyRef.current = activeKey;
    prevActiveIndexRef.current = activeIndex;
  }, [showPager, activeIndex, activeKey]);

  const snapBack = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    dragRef.current = null;
    window.clearTimeout(resetTimerRef.current);
    track.classList.remove('is-dragging');
    track.style.transition = `transform ${SNAP_MS}ms ${SWIPE_EASING}`;
    track.style.transform = 'translate3d(0, 0, 0)';
    resetTimerRef.current = window.setTimeout(() => {
      resetTimerRef.current = 0;
      if (trackRef.current) {
        trackRef.current.style.transition = '';
        trackRef.current.style.transform = '';
      }
    }, SNAP_MS + 30);
  }, []);

  const handleTouchStart = (event) => {
    dragRef.current = null;
    if (!showPager || animatingRef.current || event.touches.length !== 1) return;
    if (!trackRef.current) return;
    const touch = event.touches[0];
    if (touch.clientX <= EDGE_GUARD_PX || touch.clientX >= window.innerWidth - EDGE_GUARD_PX) return;
    if (isBlockedTarget(event.target)) return;

    mountNeighbors();
    window.clearTimeout(resetTimerRef.current);
    resetTimerRef.current = 0;
    dragRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      at: performance.now(),
      width: viewportRef.current?.clientWidth || window.innerWidth,
      started: false,
      direction: 0,
      nextKey: '',
      nextTo: '',
    };
  };

  const handleTouchMove = (event) => {
    const state = dragRef.current;
    if (!state) return;
    if (event.touches.length !== 1) {
      if (state.started) snapBack();
      else dragRef.current = null;
      return;
    }
    const touch = event.touches[0];
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;

    if (!state.started) {
      if (Math.abs(dx) < 8) {
        if (Math.abs(dy) > 24 && Math.abs(dy) > Math.abs(dx) * 1.2) dragRef.current = null;
        return;
      }
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        dragRef.current = null;
        return;
      }
      const direction = dx < 0 ? 1 : -1;
      const next = tabs[activeIndexRef.current + direction];
      if (!next) {
        dragRef.current = null;
        return;
      }
      const track = trackRef.current;
      if (!track) {
        dragRef.current = null;
        return;
      }
      state.started = true;
      state.direction = direction;
      state.nextKey = next.key;
      state.nextTo = next.to;
      state.width = viewportRef.current?.clientWidth || window.innerWidth;
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = 0;
      track.style.transition = 'none';
      track.classList.add('is-dragging');
    } else if (Math.abs(dy) > 32 && Math.abs(dy) > Math.abs(dx) * 1.5) {
      snapBack();
      return;
    }

    const width = state.width || window.innerWidth;
    let offset = dx;
    if (offset > width) offset = width + (offset - width) * 0.15;
    if (offset < -width) offset = -width + (offset + width) * 0.15;
    if (trackRef.current) {
      trackRef.current.style.transform = `translate3d(${offset}px, 0, 0)`;
    }
  };

  const handleTouchEnd = (event) => {
    const state = dragRef.current;
    if (!state) return;
    if (!state.started) {
      dragRef.current = null;
      return;
    }
    dragRef.current = null;
    const touch = event.changedTouches?.[0];
    const track = trackRef.current;
    if (!touch || !track) {
      snapBack();
      return;
    }

    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    const distance = Math.abs(dx);
    const elapsed = Math.max(1, performance.now() - state.at);
    const direction = dx < 0 ? 1 : -1;
    const sameDirection = direction === state.direction;
    const threshold = Math.min(86, Math.max(MIN_SWIPE_PX, state.width * 0.16));
    const fastFlick = elapsed < 260 && distance > 28 && (distance / elapsed) > 0.35;
    const committed = sameDirection
      && distance >= Math.abs(dy) * 1.2
      && (distance >= threshold || fastFlick)
      && state.nextTo;

    if (committed) {
      suppressClickUntilRef.current = performance.now() + 400;
      animatingRef.current = true;
      pendingSwipeKeyRef.current = state.nextKey;
      const targetX = state.direction > 0 ? -state.width : state.width;
      track.style.transition = `transform ${SLIDE_MS}ms ${SWIPE_EASING}`;
      track.style.transform = `translate3d(${targetX}px, 0, 0)`;
      const nextTo = state.nextTo;
      commitTimerRef.current = window.setTimeout(() => {
        commitTimerRef.current = 0;
        animatingRef.current = false;
        navigate(nextTo);
      }, SLIDE_MS + 10);
      return;
    }
    snapBack();
  };

  const handleTouchCancel = () => {
    if (dragRef.current?.started) snapBack();
    else dragRef.current = null;
  };

  if (!showPager) return children;

  const mountedSet = new Set(mountedKeys);
  mountedSet.add(activeKey);

  return (
    <div
      className="tab-pager"
      ref={viewportRef}
      style={activeHeight ? { height: `${activeHeight}px` } : undefined}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
    >
      <div className="tab-pager-track" ref={trackRef}>
        {tabs.map((tab, index) => {
          const config = PANE_CONFIG[tab.key];
          const Component = config ? pages[config.page] : null;
          const active = index === activeIndex;
          const paneLoc = paneLocation(tab.key, activeKey, location);
          return (
            <section
              key={tab.key}
              className={`tab-pane${active ? ' is-active' : ''}`}
              style={{ left: `${(index - activeIndex) * 100}%` }}
              ref={(node) => {
                if (node) paneRefs.current[tab.key] = node;
                else delete paneRefs.current[tab.key];
              }}
              aria-hidden={!active}
              inert={!active}
            >
              {mountedSet.has(tab.key) && Component ? (
                <UNSAFE_LocationContext.Provider value={{ location: paneLoc, navigationType: 'POP' }}>
                  <Suspense fallback={fallback}>
                    <Component />
                  </Suspense>
                </UNSAFE_LocationContext.Provider>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}
