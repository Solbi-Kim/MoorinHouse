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

function readGpu(gl) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
  const software = /swiftshader|llvmpipe|softpipe|basic render|software|lavapipe/i.test(name);
  const hardware = /nvidia|radeon|intel|apple gpu|adreno|mali|powervr|geforce|xclipse/i.test(name);
  return {
    name: name || '정보 비공개',
    mode: software ? '소프트웨어 추정' : hardware ? '하드웨어 가속 추정' : '가속 확인 불가',
  };
}

function PerformanceMonitor({ renderSampleRef, rooms }) {
  const [expanded, setExpanded] = useState(() => window.matchMedia('(min-width: 900px) and (pointer: fine)').matches);
  const [sample, setSample] = useState(null);
  const [httpMs, setHttpMs] = useState(null);

  useEffect(() => {
    let previous, context, gpu;
    let elapsed = 0, frames = 0, logic = 0, render = 0;
    const history = [];
    const reset = () => {
      previous = undefined;
      elapsed = frames = logic = render = 0;
      history.length = 0;
    };
    document.addEventListener('visibilitychange', reset);
    renderSampleRef.current = (start, renderStart, renderer) => {
      const end = performance.now();
      if (document.hidden) return;
      const delta = start - previous;
      previous = start;
      if (!(delta > 0)) return;
      elapsed += delta;
      frames++;
      logic += renderStart - start;
      render += end - renderStart;
      history.push(delta);
      if (history.length > 90) history.shift();
      if (elapsed < 1000) return;

      const gl = renderer.getContext();
      if (gl !== context && !gl.isContextLost()) {
        context = gl;
        gpu = readGpu(gl);
      }
      setSample({
        fps: Math.round(frames * 1000 / elapsed),
        interval: (elapsed / frames).toFixed(1),
        logic: (logic / frames).toFixed(1),
        render: (render / frames).toFixed(1),
        history: history.slice(), gpu,
        size: gl.drawingBufferWidth + ' × ' + gl.drawingBufferHeight,
        ratio: renderer.getPixelRatio().toFixed(2),
        heap: performance.memory?.usedJSHeapSize,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      });
      elapsed = frames = logic = render = 0;
    };
    return () => {
      document.removeEventListener('visibilitychange', reset);
      renderSampleRef.current = null;
    };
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
        const response = await fetch(`${import.meta.env.BASE_URL}cube-house.svg`, {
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

  const fps = sample?.fps;
  const tone = fps == null ? 'text-slate-300' : fps >= 55 ? 'text-emerald-300' : fps >= 30 ? 'text-amber-300' : 'text-rose-300';
  return (
    <aside aria-label="성능 측정" className="absolute z-[45] rounded-xl border border-white/15 bg-slate-950/95 font-mono text-[11px] leading-4 text-slate-100 tabular-nums"
      style={{ right: 'max(10px, env(safe-area-inset-right))', bottom: 'max(10px, env(safe-area-inset-bottom))',
        width: expanded ? '270px' : 'auto', maxWidth: 'calc(100% - 24px - env(safe-area-inset-left) - env(safe-area-inset-right))' }}>
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(open => !open)}
        className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-3 px-3 touch-manipulation">
        <strong className={tone}>{fps ?? '—'} FPS</strong>
        <span>{sample?.interval ?? '—'} ms</span>
        <span className="text-slate-300">{expanded ? '접기 ▾' : '상세 ▴'}</span>
      </button>
      {expanded && <div className="w-[268px] max-w-full overflow-y-auto overscroll-contain px-3 pb-3"
        style={{ maxHeight: 'calc(85dvh - 52px - env(safe-area-inset-bottom))' }}>
        <div className="flex justify-between text-slate-300">
          <span>프레임 간격 · 최근 90프레임</span><span>상한 100ms</span>
        </div>
        <svg viewBox="0 0 270 60" className="my-1 w-full rounded bg-slate-800" aria-label="프레임 간격 그래프">
          {sample?.history.map((ms, i, list) => {
            const height = Math.min(ms * 0.6, 60);
            return <rect key={i} x={(90 - list.length + i) * 3} y={60-height} width="2" height={height}
              fill={ms > 33.34 ? '#fda4af' : ms > 16.7 ? '#fcd34d' : '#6ee7b7'} />;
          })}
          <path d="M0 50H270 M0 40H270" stroke="white" opacity=".5" strokeDasharray="3 3" />
        </svg>
        <div className="mb-2 text-slate-400">점선 16.7 / 33.3 ms · 낮을수록 좋아</div>
        <div className="grid grid-cols-2 gap-y-1">
          <span>로직 {sample?.logic ?? '—'} ms</span>
          <span>렌더 호출 {sample?.render ?? '—'} ms</span>
          <span>드로우 {sample?.calls ?? '—'}</span>
          <span>삼각형 {sample?.triangles.toLocaleString() ?? '—'}</span>
          <span>JS 힙 {sample?.heap != null ? (sample.heap / 1048576).toFixed(1) + ' MiB' : '—'}</span>
          <span>HTTP {httpMs ?? '—'} ms</span>
          <span className="col-span-2">방 {rooms.length} · 가구 {furnitureCount}</span>
        </div>
        <div className="mt-2 border-t border-white/15 pt-2">렌더 {sample?.size ?? '—'} px · ×{sample?.ratio ?? '—'}</div>
        <div className="text-sky-300">GPU · {sample?.gpu?.mode ?? '측정 중'}</div>
        <div className="break-all text-slate-300">{sample?.gpu?.name}</div>
      </div>}
    </aside>
  );
}
