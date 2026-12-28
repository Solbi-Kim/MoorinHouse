import { useImperativeHandle, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

const files = import.meta.glob(['./assets/music/**/*', '!./assets/music/**/*.md', '!./assets/music/**/.*'], {
  eager: true, query: '?url', import: 'default',
});
const tracks = Object.keys(files).sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }))
  .map(path => files[path]);

export default function MusicPlayer({ playerRef, isNight }) {
  const [open, setOpen] = useState(false);
  const audioRef = useRef(null);
  const trackIndex = useRef(0);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState(false);
  const [volume, setVolume] = useState(0.4);
  const lastAudibleVolume = useRef(0.4);
  const isSilent = muted || volume === 0;

  const play = async () => {
    const audio = audioRef.current;
    if (!tracks.length || !audio) return;
    setError(false);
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
    if (nextVolume > 0) {
      lastAudibleVolume.current = nextVolume;
      audioRef.current.muted = false;
      setMuted(false);
    }
  };

  const toggleMute = () => {
    const audio = audioRef.current;
    audio.muted = !isSilent;
    setMuted(audio.muted);
    if (!isSilent) return;
    if (volume === 0) {
      audio.volume = lastAudibleVolume.current;
      setVolume(audio.volume);
    }
    if (audio.paused) void play();
  };

  const setAudioElement = (element) => {
    if (element && element !== audioRef.current) {
      element.volume = volume;
      element.muted = muted;
    }
    audioRef.current = element;
  };

  return (
    <div className="music-box flex shrink-0 items-center" data-open={open} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <button className="music-toggle" aria-label="음량 설정" aria-expanded={open} onClick={() => setOpen(!open)}>
        {isSilent ? <VolumeX size={20}/> : <Volume2 size={20}/>}
      </button>
      <audio ref={setAudioElement} src={tracks[0]} preload="metadata"
        onEnded={playNext}
        onError={() => setError(true)} />
      <button type="button" aria-label="배경 음악 음소거" aria-pressed={isSilent} disabled={!tracks.length}
        onClick={toggleMute}
        className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${isSilent ? 'bg-white/5 text-slate-500 hover:text-indigo-400' : 'bg-indigo-500 text-white shadow-lg'}`}>
        {isSilent ? <VolumeX size={20} /> : <Volume2 size={20} />}
      </button>
      <div aria-hidden={isSilent} className={`overflow-hidden transition-[width,opacity] duration-300 ease-out motion-reduce:transition-none ${isSilent ? 'w-0 opacity-0' : 'w-14 opacity-100 sm:w-21'}`}>
        <input type="range" aria-label="배경 음악 볼륨" min={0} max={100}
          value={Math.round(volume * 100)} disabled={isSilent || !tracks.length} onChange={changeVolume}
          style={{ '--volume-level': `${volume * 100}%`, '--volume-track': isNight ? '#cbd5e1' : '#64748b' }}
          className="music-volume mx-1 block h-6 w-12 cursor-pointer sm:w-19" />
      </div>
      {error && <span role="alert" className="sr-only">배경 음악을 재생할 수 없어요.</span>}
    </div>
  );
}
