import { useEffect, useState } from 'react';

const MONITOR_ACCOUNT_HASH = 'ed84ddc119047230d76104020aaf6e349b41b729cd02ce43560280acb6f22f0a';
const PROBE_INTERVAL_MS = 10_000;
const PROBE_TIMEOUT_MS = 4_000;

export const canShowPerformanceMonitor = async (email) => {
  if (!email || !globalThis.crypto?.subtle) return false;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email.trim().toLowerCase()));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return hash === MONITOR_ACCOUNT_HASH;
};

export default function AccountPerformanceMonitor({ user, renderSampleRef, rooms }) {
  const email = user?.emailVerified && user.providerData?.some(provider => provider.providerId === 'google.com')
    ? user.email
    : null;
  const [approvedEmail, setApprovedEmail] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (email) {
      canShowPerformanceMonitor(email).then(allowed => {
        if (!cancelled) setApprovedEmail(allowed ? email : null);
      }).catch(() => {
        if (!cancelled) setApprovedEmail(null);
      });
    }
    return () => { cancelled = true; };
  }, [email]);

  if (!email || approvedEmail !== email) return null;
  return <PerformanceMonitor renderSampleRef={renderSampleRef} rooms={rooms} />;
}

function PerformanceMonitor({ renderSampleRef, rooms }) {
  const [sample, setSample] = useState(null);
  const [httpMs, setHttpMs] = useState(null);

  useEffect(() => {
    let windowStart = 0;
    let frames = 0;
    let cpuMs = 0;

    renderSampleRef.current = (frameStartedAt, renderInfo) => {
      if (document.hidden || !windowStart || frameStartedAt - windowStart > 2500) {
        windowStart = frameStartedAt;
        frames = 0;
        cpuMs = 0;
        return;
      }
      frames += 1;
      cpuMs += performance.now() - frameStartedAt;
      const elapsed = frameStartedAt - windowStart;
      if (elapsed < 1000) return;

      setSample({
        fps: Math.round(frames * 1000 / elapsed),
        cpuMs: (cpuMs / frames).toFixed(1),
        heap: performance.memory?.usedJSHeapSize,
        calls: renderInfo.calls,
        triangles: renderInfo.triangles,
      });
      windowStart = frameStartedAt;
      frames = 0;
      cpuMs = 0;
    };
    return () => { renderSampleRef.current = null; };
  }, [renderSampleRef]);

  useEffect(() => {
    let pending;
    let stopped = false;
    const measure = async () => {
      if (document.hidden || pending) return;
      const controller = new AbortController();
      pending = controller;
      const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
      const start = performance.now();
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}favicon.svg`, {
          method: 'HEAD', cache: 'no-store', signal: controller.signal,
        });
        if (!stopped) setHttpMs(response.ok ? Math.round(performance.now() - start) : null);
      } catch {
        if (!stopped) setHttpMs(null);
      } finally {
        clearTimeout(timeout);
        pending = null;
      }
    };
    void measure();
    const interval = setInterval(measure, PROBE_INTERVAL_MS);
    return () => {
      stopped = true;
      clearInterval(interval);
      pending?.abort();
    };
  }, []);

  const furnitureCount = rooms.reduce((total, room) => total + room.furniture.length, 0);

  return (
    <aside aria-label="성능 측정" className="pointer-events-none absolute right-3 bottom-3 z-45 grid grid-cols-2 gap-x-3 gap-y-0.5 rounded-lg border border-white/15 bg-slate-950/80 px-2.5 py-2 text-left font-mono text-[10px] leading-tight text-slate-100 tabular-nums sm:right-5 sm:bottom-5">
      <span>{sample?.fps ?? '—'} FPS</span>
      <span>CPU {sample ? `${sample.cpuMs} ms` : '—'}</span>
      <span>JS 힙 {sample?.heap != null ? `${(sample.heap / 1048576).toFixed(1)} MiB` : '—'}</span>
      <span>HTTP 핑 {httpMs === null ? '—' : `${httpMs} ms`}</span>
      <span>드로우 {sample?.calls.toLocaleString() ?? '—'}</span>
      <span>삼각형 {sample?.triangles.toLocaleString() ?? '—'}</span>
      <span className="col-span-2 text-slate-300">방 {rooms.length} · 가구 {furnitureCount}</span>
    </aside>
  );
}
