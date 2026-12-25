import { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Pause, Play } from 'lucide-react';

interface Props {
  audioBase64: string;
  mimeType: string;
  initials: string;
  avatarUrl?: string | null;
  autoPlay?: boolean;
  seedKey: string;
}

// Singleton active audio tracker so only one WhatsApp voice note plays at a time (prevents overlap bugs)
let currentlyPlayingAudio: HTMLAudioElement | null = null;

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function buildWaveformBars(seedKey: string, count = 28): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    const raw = (hash >>> 0) % 100;
    const envelope = Math.sin(((i + 1) / (count + 1)) * Math.PI);
    const height = Math.max(
      22,
      Math.min(100, Math.round((25 + raw * 0.75) * (0.55 + 0.45 * envelope)))
    );
    bars.push(height);
  }
  return bars;
}

export function WhatsAppAudioPlayer({
  audioBase64,
  mimeType,
  initials,
  avatarUrl,
  autoPlay = false,
  seedKey,
}: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hasAutoPlayedRef = useRef(false);
  const [objectUrl, setObjectUrl] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);

  const bars = useMemo(() => buildWaveformBars(seedKey, 28), [seedKey]);

  useEffect(() => {
    hasAutoPlayedRef.current = false;
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);

    try {
      const cleanBase64 = audioBase64.replace(/\s+/g, '');
      const binary = atob(cleanBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      setObjectUrl(url);
      return () => {
        if (currentlyPlayingAudio && currentlyPlayingAudio === audioRef.current) {
          currentlyPlayingAudio.pause();
          currentlyPlayingAudio = null;
        }
        URL.revokeObjectURL(url);
      };
    } catch {
      setObjectUrl('');
      return undefined;
    }
  }, [audioBase64, mimeType]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);

  const startPlayback = async (el: HTMLAudioElement) => {
    if (currentlyPlayingAudio && currentlyPlayingAudio !== el) {
      currentlyPlayingAudio.pause();
    }
    currentlyPlayingAudio = el;
    el.playbackRate = speed;
    try {
      await el.play();
    } catch {
      // Browser autoplay policy may require user click; Play button remains ready.
    }
  };

  const handleCanPlay = () => {
    const el = audioRef.current;
    if (!el || !autoPlay || hasAutoPlayedRef.current) return;
    hasAutoPlayedRef.current = true;
    void startPlayback(el);
  };

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el || !objectUrl) return;
    if (isPlaying) {
      el.pause();
    } else {
      await startPlayback(el);
    }
  };

  const cycleSpeed = () => {
    setSpeed((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1));
  };

  const handleSeek = (barIndex: number) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const ratio = (barIndex + 0.5) / bars.length;
    el.currentTime = Math.max(0, Math.min(duration, ratio * duration));
    setCurrentTime(el.currentTime);
  };

  const progress = duration > 0 ? currentTime / duration : 0;

  return (
    <div className="flex items-center gap-3 py-1.5">
      <audio
        ref={audioRef}
        src={objectUrl || undefined}
        preload="auto"
        onCanPlay={handleCanPlay}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
          if (currentlyPlayingAudio === audioRef.current) {
            currentlyPlayingAudio = null;
          }
        }}
      />

      {/* Specialist profile photo (or initials) with WhatsApp mic indicator */}
      <div className="relative shrink-0">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt="Foto do especialista"
            className="w-10 h-10 rounded-full object-cover ring-1 ring-slate-200"
          />
        ) : (
          <span className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-900 font-bold text-xs flex items-center justify-center">
            {initials}
          </span>
        )}
        <span className="w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center absolute -bottom-0.5 -right-0.5 ring-2 ring-white">
          <Mic className="w-2.5 h-2.5" />
        </span>
      </div>

      {/* Play / Pause Button */}
      <button
        type="button"
        onClick={() => void togglePlay()}
        aria-label={isPlaying ? 'Pausar áudio' : 'Ouvir áudio'}
        className="w-9 h-9 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shrink-0 transition-colors"
      >
        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>

      {/* Interactive WhatsApp-style Waveform */}
      <div className="flex-1 min-w-[140px] space-y-1">
        <div className="flex items-center gap-[2px] h-7" role="group" aria-label="Progresso do áudio">
          {bars.map((height, idx) => {
            const filled = idx / bars.length <= progress;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleSeek(idx)}
                aria-label={`Ir para ${Math.round((idx / bars.length) * 100)}% do áudio`}
                className="flex-1 h-full flex items-center justify-center cursor-pointer group"
              >
                <span
                  className={`w-full rounded-full transition-colors ${
                    filled
                      ? 'bg-emerald-600'
                      : 'bg-slate-300 group-hover:bg-emerald-400'
                  }`}
                  style={{ height: `${height}%` }}
                />
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
          <span>{isPlaying || currentTime > 0 ? formatSeconds(currentTime) : formatSeconds(duration)}</span>
          <button
            type="button"
            onClick={cycleSpeed}
            className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[10px] transition-colors"
          >
            {speed}x
          </button>
        </div>
      </div>
    </div>
  );
}
