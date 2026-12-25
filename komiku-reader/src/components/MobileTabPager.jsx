import { Suspense, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { UNSAFE_LocationContext, useLocation, useNavigate } from 'react-router-dom';
import { activeMobileTab, mobileTabsForDevice, navigateMobileTab } from '../lib/mobileTabs';
import useMediaQuery from '../lib/useMediaQuery';

const PANE_CONFIG = {
  home: { page: 'Home', pathname: '/', search: '' },
  cari: { page: 'SearchMobile', pathname: '/cari', search: '' },
  pustaka: { page: 'Pustaka', pathname: '/pustaka', search: '' },
  koleksi: { page: 'Home', pathname: '/', search: '?mobile_view=bookmark' },
  unduhan: { page: 'Downloads', pathname: '/unduhan', search: '' },
};

const BASE_PANE_LOCATIONS = Object.fromEntries(
  Object.entries(PANE_CONFIG).map(([key, config]) => [key, {
    pathname: config.pathname,
    search: config.search,
    hash: '',
    state: null,
    key: `pane-${key}`,
  }]),
);

const MIN_SWIPE_PX = 48;
const EDGE_GUARD_PX = 18;
const SLIDE_MS = 210;
const SNAP_MS = 160;
const SWIPE_EASING = 'cubic-bezier(0.22, 0.72, 0.2, 1)';

// Pane hanya menerima location versi dirinya sendiri. Saat tab lain aktif,
// objek location pane ini dipertahankan supaya React tidak me-render ulang
// seluruh halaman (Home/Pustaka/Search) hanya karena navigasi tab.
const PaneContent = memo(function PaneContent({ Component, locationValue, fallback }) {
  return (
    <UNSAFE_LocationContext.Provider value={locationValue}>
      <Suspense fallback={fallback}>
        <Component />
      </Suspense>
    </UNSAFE_LocationContext.Provider>
  );
});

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
  const isDetailPath = ['/manga/', '/manhwa/', '/manhua/'].some((prefix) => location.pathname.startsWith(prefix));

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
  const showPagerRef = useRef(showPager);
  const scrollPositionsRef = useRef({});
  const restoreFrameRef = useRef(0);
  const prevShowRef = useRef(false);
  const prevActiveKeyRef = useRef('');
  const prevActiveIndexRef = useRef(-1);
  const paneLocationContextsRef = useRef(null);
  if (paneLocationContextsRef.current === null) paneLocationContextsRef.current = {};

  // React Router membaca { location, navigationType } dari LocationContext.
  // Simpan objek konteks per pane agar identity-nya stabil antar navigasi.
  const locationContextForPane = (key, active) => {
    const base = BASE_PANE_LOCATIONS[key] || {
      pathname: '/',
      search: '',
      hash: '',
      state: null,
      key: `pane-${key}`,
    };
    const cache = paneLocationContextsRef.current;
    const current = cache[key];
    if (!active) {
      // Biarkan location terakhir pane apa adanya supaya pane yang baru
      // ditinggalkan tidak ikut di-render ulang.
      if (current) return current;
      const initial = { location: base, navigationType: 'POP' };
      cache[key] = initial;
      return initial;
    }
    const pathname = location.pathname;
    const search = location.search;
    const hash = location.hash;
    if (
      current
      && current.location.pathname === pathname
      && current.location.search === search
      && current.location.hash === hash
    ) {
      return current;
    }
    const nextLocation = pathname === base.pathname && search === base.search && hash === base.hash
      ? base
      : {
        pathname,
        search,
        hash,
        state: location.state,
        key: base.key,
      };
    const nextContext = { location: nextLocation, navigationType: 'POP' };
    cache[key] = nextContext;
    return nextContext;
  };

  const clearPeekPanes = () => {
    for (const node of Object.values(paneRefs.current)) {
      node?.classList.remove('is-peek');
    }
  };

  const [mountedKeys, setMountedKeys] = useState(
    () => (activeIndex >= 0 ? [activeKey] : []),
  );
  const [activeHeight, setActiveHeight] = useState(0);
  // Saat membuka detail, pane tab tetap terpasang (tapi disembunyikan) supaya
  // kembali ke tab tidak membangun ulang kartu, data, dan posisi scroll.
  const keepPanesAlive = isMobile && isDetailPath && mountedKeys.length > 0;

  useLayoutEffect(() => {
    activeKeyRef.current = activeKey;
    activeIndexRef.current = activeIndex;
    showPagerRef.current = showPager;
  }, [activeKey, activeIndex, showPager]);

  // Ingat posisi scroll tiap tab selama pager terlihat. Posisi dibaca lagi
  // saat kembali dari halaman detail atau berpindah tab.
  useEffect(() => {
    const rememberScroll = () => {
      if (!showPagerRef.current) return;
      const key = activeKeyRef.current;
      if (!key) return;
      scrollPositionsRef.current[key] = window.scrollY;
    };
    window.addEventListener('scroll', rememberScroll, { passive: true });
    return () => window.removeEventListener('scroll', rememberScroll);
  }, []);

  useEffect(() => () => {
    if (restoreFrameRef.current) window.cancelAnimationFrame(restoreFrameRef.current);
  }, []);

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

  // Hanya detail yang mempertahankan pane. Halaman pengaturan/reader/auth
  // melepas pane agar memori dan effect-nya tidak menumpuk saat tidak dipakai.
  useEffect(() => {
    if (showPager || keepPanesAlive) return;
    setMountedKeys((prev) => (prev.length ? [] : prev));
    scrollPositionsRef.current = {};
  }, [showPager, keepPanesAlive]);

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

  const restoreScroll = useCallback((key) => {
    if (restoreFrameRef.current) {
      window.cancelAnimationFrame(restoreFrameRef.current);
      restoreFrameRef.current = 0;
    }
    const top = Math.max(0, scrollPositionsRef.current[key] || 0);
    window.scrollTo({ top, left: 0, behavior: 'instant' });
    // Tinggi pane yang baru ditampilkan kadang baru final setelah satu frame;
    // kalau browser sempat meng-clamp posisi, ulangi sekali tanpa menunggu.
    restoreFrameRef.current = window.requestAnimationFrame(() => {
      restoreFrameRef.current = 0;
      if (!showPagerRef.current || activeKeyRef.current !== key) return;
      if (Math.abs(window.scrollY - top) > 2) {
        window.scrollTo({ top, left: 0, behavior: 'instant' });
      }
    });
  }, []);

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!showPager) {
      prevShowRef.current = false;
      prevActiveKeyRef.current = '';
      prevActiveIndexRef.current = -1;
      pendingSwipeKeyRef.current = '';
      animatingRef.current = false;
      if (restoreFrameRef.current) {
        window.cancelAnimationFrame(restoreFrameRef.current);
        restoreFrameRef.current = 0;
      }
      clearPeekPanes();
      if (track) {
        track.style.transition = '';
        track.style.transform = '';
        track.classList.remove('is-dragging');
      }
      return;
    }
    if (!track) return;

    const wasShown = prevShowRef.current;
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
    clearPeekPanes();

    if (!wasShown) {
      prevShowRef.current = true;
      track.style.transition = '';
      track.style.transform = '';
      restoreScroll(activeKey);
    } else {
      if (!pendingKey && prevIndex >= 0 && prevIndex !== activeIndex) {
        // Tab tombol langsung berpindah tanpa animasi geser. Hanya swipe nyata
        // (pendingKey) yang boleh memakai transisi, supaya layar tidak terasa
        // bergeser padahal pengguna hanya mengetuk navigasi bawah.
        window.clearTimeout(resetTimerRef.current);
        resetTimerRef.current = 0;
        animatingRef.current = false;
        track.classList.remove('is-dragging');
        track.style.transition = '';
        track.style.transform = '';
      }
      if (prevActiveKeyRef.current && prevActiveKeyRef.current !== activeKey) {
        restoreScroll(activeKey);
      }
    }
    prevActiveKeyRef.current = activeKey;
    prevActiveIndexRef.current = activeIndex;
  }, [showPager, activeIndex, activeKey, restoreScroll]);

  const snapBack = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    dragRef.current = null;
    clearPeekPanes();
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
      paneRefs.current[next.key]?.classList.add('is-peek');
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
        navigateMobileTab(navigate, location, nextTo, state.nextKey);
      }, SLIDE_MS + 10);
      return;
    }
    snapBack();
  };

  const handleTouchCancel = () => {
    if (dragRef.current?.started) snapBack();
    else dragRef.current = null;
  };

  if (!showPager && !keepPanesAlive) return children;

  const mountedSet = new Set(mountedKeys);
  if (activeKey) mountedSet.add(activeKey);

  return (
    <>
      <div
        className="tab-pager"
        ref={viewportRef}
        hidden={!showPager}
        aria-hidden={!showPager}
        inert={!showPager}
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
                  <PaneContent
                    Component={Component}
                    locationValue={locationContextForPane(tab.key, active)}
                    fallback={fallback}
                  />
                ) : null}
              </section>
            );
          })}
        </div>
      </div>
      {!showPager ? children : null}
    </>
  );
}
