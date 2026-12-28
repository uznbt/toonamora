import { useEffect, useRef } from 'react';

const CELL = 4;
const DOT = 1.45;
const REDRAW_MS = 66;
const HORIZON = 0.44;

const BAYER_8 = [
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
];

const PERM = new Uint8Array(512);
{
  const base = Array.from({ length: 256 }, (_, index) => index);
  let seed = 11;
  for (let index = 255; index > 0; index -= 1) {
    seed = (seed * 16807) % 2147483647;
    const swapIndex = seed % (index + 1);
    const temp = base[index];
    base[index] = base[swapIndex];
    base[swapIndex] = temp;
  }
  for (let index = 0; index < 512; index += 1) PERM[index] = base[index & 255];
}

function noiseHash(x, y) {
  return PERM[(PERM[x & 255] + y) & 511] / 255;
}

function valueNoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = noiseHash(xi, yi);
  const b = noiseHash(xi + 1, yi);
  const c = noiseHash(xi, yi + 1);
  const d = noiseHash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function terrainHeight(su, sv, time) {
  const drift = valueNoise(0.9 * su + 0.04 * time, 0.8 * sv - 0.1 * time);
  return (
    Math.sin(13 * sv + su * (0.6 + drift) - 1.3 * time) * (0.35 + 0.4 * drift)
    + 0.35 * valueNoise(2.2 * su, 3 * sv - 0.5 * time)
  );
}

function smoothstep(edge0, edge1, value) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function drawTerrain(ctx, cols, rows, width, ink, time) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  const dpr = ctx.canvas.width / width;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = ink;
  ctx.beginPath();

  for (let row = 0; row < rows; row += 1) {
    const ny = row / rows;
    const vertical = smoothstep(0.02, 0.92, ny);
    for (let col = 0; col < cols; col += 1) {
      const nx = (col / cols - 0.5) * 2;
      const edgeDistance = Math.sqrt(nx * nx * 1.6 + ((ny - 0.3) * 2.4) ** 2 * 0.5);
      const falloff = Math.min(1, Math.max(0.18, (edgeDistance - 0.35) / 0.55));
      let visible = false;

      if (ny < HORIZON) {
        const mist = Math.max(0, valueNoise(0.022 * col + 0.012 * time, 0.07 * row) - 0.6);
        const lift = 0.11 * (ny / HORIZON) ** 2;
        const density = (0.7 * mist + lift) * vertical * falloff;
        visible = density > noiseHash(col, 7 * row + 3);
      } else {
        const depth = (ny - HORIZON) / (1 - HORIZON);
        const invDepth = 1 / (depth + 0.06);
        const su = (nx * 0.5) * invDepth * 2.2;
        const heightValue = terrainHeight(su, invDepth, time);
        const relief = (
          (heightValue - terrainHeight(su, invDepth + 0.03, time)) / 0.03
        ) * 0.05 * Math.min(1, 3.5 * depth);
        const glint = (
          Math.max(0, 1 - 7 * Math.abs(nx - 0.7))
          * Math.max(0, 1 - 2.5 * depth)
          * 0.35
          * (valueNoise(0.5 * col, 1.3 * row + 2 * time) > 0.55 ? 1 : -0.4)
        );
        const emerge = 0.4 + 0.6 * smoothstep(0, 0.16, depth);
        const density = (
          (0.2 + 0.32 * depth + relief + glint) * emerge * vertical * falloff * 64
        );
        visible = density > BAYER_8[(row & 7) * 8 + (col & 7)] + 0.5;
      }

      if (visible) ctx.rect(col * CELL, row * CELL, DOT, DOT);
    }
  }

  ctx.fill();
}

export default function HalftoneTerrain({ className = '' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    let ink = window.getComputedStyle(canvas).color || '#f15a3b';
    let width = 0;
    let height = 0;
    let cols = 0;
    let rows = 0;
    let visible = true;
    let rafId = 0;
    let resizeTimer = 0;
    let lastDraw = 0;
    const startTime = performance.now();

    const nowSeconds = () => (performance.now() - startTime) / 1000;

    const paint = (time) => {
      if (!width || !height || !cols || !rows) return;
      drawTerrain(ctx, cols, rows, width, ink, time);
    };

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const nextWidth = Math.round(rect.width);
      const nextHeight = Math.round(rect.height);
      if (!nextWidth || !nextHeight) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const backingWidth = Math.round(nextWidth * dpr);
      const backingHeight = Math.round(nextHeight * dpr);
      if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
        canvas.width = backingWidth;
        canvas.height = backingHeight;
      }
      width = nextWidth;
      height = nextHeight;
      cols = Math.ceil(width / CELL);
      rows = Math.ceil(height / CELL);
      paint(reducedMotion ? 0 : nowSeconds());
    };

    const canAnimate = () => !reducedMotion && visible && !document.hidden;

    const schedule = () => {
      if (rafId || !canAnimate() || !width || !height) return;
      rafId = window.requestAnimationFrame(tick);
    };

    const tick = (now) => {
      rafId = 0;
      if (!canAnimate()) return;
      if (now - lastDraw >= REDRAW_MS) {
        lastDraw = now;
        paint((now - startTime) / 1000);
      }
      schedule();
    };

    const stop = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = 0;
    };

    const handleMotionChange = (event) => {
      reducedMotion = event.matches;
      stop();
      if (reducedMotion) {
        paint(0);
      } else {
        lastDraw = 0;
        schedule();
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        lastDraw = 0;
        schedule();
      }
    };

    syncSize();
    schedule();

    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          window.clearTimeout(resizeTimer);
          resizeTimer = window.setTimeout(syncSize, 120);
        })
      : null;
    if (resizeObserver) {
      resizeObserver.observe(canvas);
    } else {
      window.addEventListener('resize', syncSize);
    }

    const intersectionObserver = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
          visible = entries[0]?.isIntersecting ?? true;
          if (visible) {
            lastDraw = 0;
            schedule();
          } else {
            stop();
          }
        }, { threshold: 0.01 })
      : null;
    if (intersectionObserver) intersectionObserver.observe(canvas);

    const themeObserver = new MutationObserver(() => {
      const nextInk = window.getComputedStyle(canvas).color || '#f15a3b';
      if (nextInk === ink) return;
      ink = nextInk;
      paint(reducedMotion ? 0 : nowSeconds());
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    document.addEventListener('visibilitychange', handleVisibility);
    motionQuery.addEventListener('change', handleMotionChange);

    return () => {
      stop();
      window.clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      themeObserver.disconnect();
      if (!resizeObserver) window.removeEventListener('resize', syncSize);
      document.removeEventListener('visibilitychange', handleVisibility);
      motionQuery.removeEventListener('change', handleMotionChange);
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
