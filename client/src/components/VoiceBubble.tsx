import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

interface Props {
  url: string;
  duration?: number;
  isMe: boolean;
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

const SPEEDS = [1, 1.5, 2] as const;

export function VoiceBubble({ url, duration = 0, isMe }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(duration);
  const [speedIdx, setSpeedIdx] = useState(0);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onTime = () => setCurrentTime(el.currentTime || 0);
    const onLoaded = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setTotalDuration(el.duration);
      }
    };
    const onEnded = () => {
      setPlaying(false);
      setCurrentTime(0);
    };
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onLoaded);
    el.addEventListener('ended', onEnded);
    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onLoaded);
      el.removeEventListener('ended', onEnded);
    };
  }, [url]);

  const togglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      try {
        el.playbackRate = SPEEDS[speedIdx];
        await el.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = audioRef.current;
    const dur = totalDuration || duration;
    if (!el || !dur) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * dur;
    setCurrentTime(el.currentTime);
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEEDS[next];
    }
  };

  const effectiveDur = totalDuration || duration || 1;
  const pct = Math.min(100, (currentTime / effectiveDur) * 100);

  return (
    <div className="flex items-center gap-2.5 min-w-[205px] py-0.5">
      <audio ref={audioRef} src={url} preload="metadata" />
      <button
        type="button"
        onClick={togglePlay}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95 ${
          isMe
            ? 'bg-white/25 hover:bg-white/35 text-white'
            : 'bg-[#6C53A8] hover:bg-[#5B4196] text-white'
        }`}
      >
        {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div
          onClick={handleSeek}
          className={`h-2 rounded-full overflow-hidden cursor-pointer ${
            isMe ? 'bg-white/25' : 'bg-[#EDE6F7]'
          }`}
        >
          <div
            className={`h-full rounded-full transition-all duration-100 ${
              isMe ? 'bg-white' : 'bg-[#6C53A8]'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] font-bold">
          <span className={isMe ? 'text-white/85' : 'text-[#6F6680]'}>
            {playing || currentTime > 0 ? `${fmtSec(currentTime)} / ${fmtSec(effectiveDur)}` : fmtSec(totalDuration || duration)}
          </span>
          <button
            type="button"
            onClick={cycleSpeed}
            className={`px-1.5 py-0.2 rounded-md text-[9px] font-extrabold cursor-pointer ${
              isMe ? 'bg-white/20 text-white' : 'bg-[#EDE6F7] text-[#5B4196]'
            }`}
          >
            {SPEEDS[speedIdx]}x
          </button>
        </div>
      </div>
    </div>
  );
}
