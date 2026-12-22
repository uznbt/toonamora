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

  const scrollRef = useRef(null);
  const paneRefs = useRef({});
  const touchDownRef = useRef(false);
  const settleTimerRef = useRef(0);
  const activeKeyRef = useRef(activeKey);
  const prevShowRef = useRef(false);
  const prevActiveKeyRef = useRef('');
  const prevActiveIndexRef = useRef(-1);

  const [mountedKeys, setMountedKeys] = useState(
    () => (activeIndex >= 0 ? [activeKey] : []),
  );
  const [activeHeight, setActiveHeight] = useState(0);

  useEffect(() => {
    activeKeyRef.current = activeKey;
  }, [activeKey]);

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
    if (!showPager) {
      prevShowRef.current = false;
      prevActiveKeyRef.current = '';
      prevActiveIndexRef.current = -1;
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    const width = el.clientWidth || window.innerWidth;
    const target = activeIndex * width;

    if (!prevShowRef.current) {
      prevShowRef.current = true;
      el.scrollLeft = target;
    } else if (Math.abs(el.scrollLeft - target) > 2) {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const distance = Math.abs(activeIndex - prevActiveIndexRef.current);
      const animate = !reduced && distance <= 1;
      el.scrollTo({ left: target, top: 0, behavior: animate ? 'smooth' : 'auto' });
    }

    if (prevActiveKeyRef.current && prevActiveKeyRef.current !== activeKey) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    prevActiveKeyRef.current = activeKey;
    prevActiveIndexRef.current = activeIndex;
  }, [showPager, activeIndex, activeKey]);

  const settle = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const width = el.clientWidth || window.innerWidth;
    if (!width) return;
    const rawIndex = Math.round(el.scrollLeft / width);
    const index = Math.max(0, Math.min(tabs.length - 1, rawIndex));
    const tab = tabs[index];
    if (!tab || tab.key === activeKeyRef.current) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    navigate(tab.to);
  }, [navigate, tabs]);

  const scheduleSettle = useCallback(() => {
    window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = 0;
      if (!touchDownRef.current) settle();
    }, 140);
  }, [settle]);

  useEffect(() => () => {
    window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = 0;
  }, []);

  const handleScroll = () => {
    if (touchDownRef.current) return;
    scheduleSettle();
  };

  const handleTouchStart = () => {
    touchDownRef.current = true;
    window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = 0;
    mountNeighbors();
  };

  const handleTouchEnd = () => {
    touchDownRef.current = false;
    scheduleSettle();
  };

  if (!showPager) return children;

  const mountedSet = new Set(mountedKeys);
  mountedSet.add(activeKey);

  return (
    <div
      className="tab-pager"
      ref={scrollRef}
      style={activeHeight ? { height: `${activeHeight}px` } : undefined}
      onScroll={handleScroll}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      <div className="tab-pager-track">
        {tabs.map((tab, index) => {
          const config = PANE_CONFIG[tab.key];
          const Component = config ? pages[config.page] : null;
          const active = index === activeIndex;
          const paneLoc = paneLocation(tab.key, activeKey, location);
          return (
            <section
              key={tab.key}
              className={`tab-pane${active ? ' is-active' : ''}`}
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
