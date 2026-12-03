import { useImperativeHandle, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';

const files = import.meta.glob(['./assets/music/**/*', '!./assets/music/**/*.md', '!./assets/music/**/.*'], {
  eager: true, query: '?url', import: 'default',
});
const tracks = Object.keys(files).sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }))
  .map(path => files[path]);

export default function MusicPlayer({ playerRef }) {
  const audioRef = useRef(null);
  const trackIndex = useRef(0);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);
  const [volume, setVolume] = useState(0.4);

  const play = async () => {
    const audio = audioRef.current;
    if (!tracks.length || !audio) return;
    setError(false);
    audio.volume = volume;
    try {
      await audio.play();
    } catch (cause) {
      if (cause.name !== 'AbortError') setError(true);
    }
  };
  useImperativeHandle(playerRef, () => ({ play }));

  const playNext = () => {
    trackIndex.current = (trackIndex.current + 1) % tracks.length;
    audioRef.current.src = tracks[trackIndex.current];
    void play();
  };

  const changeVolume = (event) => {
    const nextVolume = event.currentTarget.valueAsNumber / 100;
    audioRef.current.volume = nextVolume;
    setVolume(nextVolume);
  };

  return (
    <div className="relative shrink-0">
      <audio ref={audioRef} src={tracks[0]} preload="metadata"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={playNext}
        onError={() => { setPlaying(false); setError(true); }} />
      <button type="button" aria-label="배경 음악 조작" aria-expanded={open} aria-controls={open ? 'music-controls' : undefined}
        onClick={() => setOpen(!open)}
        className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${playing ? 'bg-indigo-500 text-white shadow-lg' : 'bg-white/5 text-slate-500 hover:text-indigo-400'}`}>
        {playing ? <Volume2 size={20} /> : <VolumeX size={20} />}
      </button>
      {open && (
        <section id="music-controls" aria-label="배경 음악" onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}
          className="absolute -left-24 top-12 z-50 flex w-52 max-w-[75vw] items-center gap-3 rounded-full border border-white/60 bg-white/85 p-2 shadow-xl backdrop-blur-xl">
          <button type="button" aria-label={playing ? '일시정지' : '재생'} disabled={!tracks.length}
            className="grid size-9 shrink-0 place-items-center rounded-full bg-indigo-500 text-white disabled:opacity-50"
            onClick={() => playing ? audioRef.current.pause() : void play()}>
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <input type="range" aria-label="배경 음악 볼륨" min={0} max={100}
            value={Math.round(volume * 100)} disabled={!tracks.length} onChange={changeVolume}
            className="mr-2 min-w-0 flex-1 cursor-pointer accent-indigo-500 disabled:opacity-50" />
          {error && <span role="alert" className="sr-only">배경 음악을 재생할 수 없어요.</span>}
        </section>
      )}
    </div>
  );
}
