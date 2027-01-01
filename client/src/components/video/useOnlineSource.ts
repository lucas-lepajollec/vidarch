import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type Hls from 'hls.js';
import { useVidArch } from '../../context/VidArchContext';
import { qualityOf } from '../../utils/media';

export interface StreamInfo {
  url: string;
  heights: number[];
  maxHeight: number;
  chapters: Array<{ title: string; start_time: number; end_time: number }>;
  description: string;
  duration: number;
  viewCount: number;
}

type Status = 'idle' | 'loading' | 'ready' | 'error' | 'off';

/** Chooses how a video that is not on the disk is played: VidArch's own player, then the official one if allowed. */
export function useOnlineSource(videoId: string, enabled: boolean, videoRef: RefObject<HTMLVideoElement | null>) {
  const { settings, localOnly } = useVidArch();
  const loaded = Object.keys(settings).length > 0;
  const player = settings.stream_player || 'vidarch';
  const fallback = settings.stream_fallback !== 'false';
  const [status, setStatus] = useState<Status>('idle');
  const [kind, setKind] = useState<'hls' | 'youtube' | null>(null);
  const [info, setInfo] = useState<StreamInfo | null>(null);
  const [levels, setLevels] = useState<number[]>([]);
  const [level, setLevelState] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const hls = useRef<Hls | null>(null);
  const resumeAt = useRef(0);

  const fail = useCallback(() => {
    setKind(fallback ? 'youtube' : null);
    setStatus(fallback ? 'ready' : 'error');
  }, [fallback]);

  useEffect(() => {
    setInfo(null);
    setKind(null);
    setLevels([]);
    setLevelState(0);
    if (!enabled || !loaded) { setStatus(enabled ? 'loading' : 'idle'); return; }
    if (localOnly || player === 'off') { setStatus('off'); return; }
    if (player === 'youtube') { setKind('youtube'); setStatus('ready'); return; }
    let cancelled = false;
    setStatus('loading');
    fetch(`/api/videos/${videoId}/stream-info${attempt ? '?fresh=1' : ''}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: StreamInfo) => {
        if (cancelled) return;
        setInfo(data);
        setKind('hls');
        setStatus('ready');
      })
      .catch(() => { if (!cancelled) fail(); });
    return () => { cancelled = true; };
  }, [attempt, enabled, fail, loaded, localOnly, player, videoId]);

  useEffect(() => {
    const el = videoRef.current;
    if (kind !== 'hls' || !info || !el) return;
    let cancelled = false;
    let renewed = attempt > 0;
    let instance: Hls | null = null;

    void import('hls.js').then(({ default: HlsPlayer }) => {
      if (cancelled) return;
      if (!HlsPlayer.isSupported()) {
        el.src = `${info.url}?max=${info.maxHeight}`;
        return;
      }
      instance = new HlsPlayer({
        maxBufferLength: 40,
        backBufferLength: 60,
        startPosition: resumeAt.current || -1,
        // The server is usually close: start from a good connection and adapt down if needed.
        abrEwmaDefaultEstimate: 8_000_000,
        enableWebVTT: false,
        enableIMSC1: false,
        enableCEA708Captions: false,
      });
      hls.current = instance;
      instance.on(HlsPlayer.Events.MANIFEST_PARSED, () => {
        if (!instance) return;
        const heights = instance.levels.map((item) => qualityOf(item.width, item.height));
        setLevels(heights.filter(Boolean));
        const cap = heights.reduce((best, height, index) => (height <= info.maxHeight ? index : best), 0);
        instance.autoLevelCapping = cap;
      });
      instance.on(HlsPlayer.Events.ERROR, (_event, data) => {
        if (!data.fatal || !instance) return;
        if (data.type === HlsPlayer.ErrorTypes.MEDIA_ERROR) { instance.recoverMediaError(); return; }
        // Addresses expire after a few hours: ask for new ones once, then use the other player.
        resumeAt.current = el.currentTime;
        instance.destroy();
        instance = null;
        if (!renewed) { renewed = true; setAttempt((value) => value + 1); } else fail();
      });
      instance.loadSource(info.url);
      instance.attachMedia(el);
    }).catch(() => { if (!cancelled) fail(); });

    return () => {
      cancelled = true;
      instance?.destroy();
      hls.current = null;
      // When a download ends, the element already points at the local file: leave that address alone.
      if (el.src.startsWith('blob:') || el.src.includes(info.url)) el.removeAttribute('src');
    };
  }, [attempt, fail, info, kind, videoRef]);

  useEffect(() => { resumeAt.current = 0; }, [videoId]);

  const setLevel = useCallback((height: number) => {
    const instance = hls.current;
    if (!instance) return;
    setLevelState(height);
    instance.nextLevel = height ? instance.levels.findIndex((item) => qualityOf(item.width, item.height) === height) : -1;
  }, []);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { status, kind, info, levels, level, setLevel, retry };
}
