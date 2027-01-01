import React, { useRef, useState, useEffect, useCallback } from 'react';
import { 
  Play, 
  Pause, 
  Volume2, 
  VolumeX, 
  Maximize, 
  Minimize, 
  RotateCcw, 
  RotateCw, 
  DownloadCloud, 
  Tv, 
  PictureInPicture,
  Check,
  Loader2,
} from 'lucide-react';
import type { Video } from '../../types';
import { useMyTube } from '../../context/MyTubeContext';
import { useI18n } from '../../i18n/I18nProvider';
import { qualityOf, resolveThumbnail } from '../../utils/media';
import { AnchoredPopover } from '../common/AnchoredPopover';
import { applyPlayerPrefs, readPlayerPrefs, writePlayerPrefs } from '../../utils/playerPrefs';
import { isDemoMode } from '../../demo/config';
import { useOnlineSource, type StreamInfo } from './useOnlineSource';
import { DemoVideoSurface } from '../../demo/DemoVideoSurface';

interface CustomVideoPlayerProps {
  video: Video;
  isTheatre?: boolean;
  onToggleTheatre?: () => void;
  autoPlay?: boolean;
  onEnded?: () => void;
  onInfo?: (info: StreamInfo) => void;
}

type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};

type FsElement = HTMLElement & {
  webkitRequestFullscreen?: () => void;
  webkitRequestFullScreen?: () => void;
};

type FsVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
  webkitPresentationMode?: 'inline' | 'fullscreen' | 'picture-in-picture';
  webkitSetPresentationMode?: (mode: 'inline' | 'fullscreen' | 'picture-in-picture') => void;
};

export const CustomVideoPlayer: React.FC<CustomVideoPlayerProps> = React.memo(({
  video,
  isTheatre = false,
  onToggleTheatre,
  autoPlay = false,
  onEnded,
  onInfo,
}) => {
  const { openDownloadModal, localOnly } = useMyTube();
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speedBtnRef = useRef<HTMLButtonElement>(null);
  const speedOpenRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(video.duration || 0);
  const [volume, setVolume] = useState(() => readPlayerPrefs().volume);
  const [isMuted, setIsMuted] = useState(() => readPlayerPrefs().muted);
  const [playbackRate, setPlaybackRate] = useState(() => readPlayerPrefs().playbackRate);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [playbackQuality, setPlaybackQuality] = useState('');
  const [frameRatio, setFrameRatio] = useState(16 / 9);
  const [isCoarsePointer, setIsCoarsePointer] = useState(false);

  const isDownloaded = video.is_downloaded === 1 && !!video.local_video_path;
  const videoSrc = isDownloaded ? `/api/videos/${video.id}/stream` : '';
  const online = useOnlineSource(video.id, !isDownloaded && !isDemoMode, videoRef);
  const source = isDownloaded ? { kind: 'file' as const } : online.kind ? { kind: online.kind } : null;
  const qualityBtnRef = useRef<HTMLButtonElement>(null);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const chapters = (online.info?.chapters || video.chapters || []).filter((chapter) => chapter.end_time > chapter.start_time);
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null);
  const controlsVisible = showControls || !isPlaying;
  speedOpenRef.current = showSpeedMenu || showQualityMenu;

  useEffect(() => {
    if (online.info) onInfo?.(online.info);
  }, [online.info, onInfo]);

  const refreshPlaybackQuality = () => {
    const el = videoRef.current;
    if (!el || !el.videoHeight) return;
    setPlaybackQuality(`${qualityOf(el.videoWidth, el.videoHeight)}p`);
    if (el.videoWidth > 0 && el.videoHeight > 0) {
      setFrameRatio(el.videoWidth / el.videoHeight);
    }
  };

  const formatTime = (secs: number) => {
    if (isNaN(secs)) return '0:00';
    const hrs = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    const seconds = Math.floor(secs % 60);
    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }
    return `${mins}:${seconds.toString().padStart(2, '0')}`;
  };

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      videoRef.current.play();
      setIsPlaying(true);
    } else {
      videoRef.current.pause();
      setIsPlaying(false);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const target = parseFloat(e.target.value);
    if (videoRef.current) {
      videoRef.current.currentTime = target;
      setCurrentTime(target);
    }
  };

  const skip = useCallback((seconds: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = Math.max(0, Math.min(duration, videoRef.current.currentTime + seconds));
    }
  }, [duration]);

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    const muted = val === 0;
    setVolume(val);
    setIsMuted(muted);
    writePlayerPrefs({ volume: val, muted });
    if (videoRef.current) {
      videoRef.current.volume = val;
      videoRef.current.muted = muted;
    }
  };

  const toggleMute = useCallback(() => {
    const next = !isMuted;
    setIsMuted(next);
    writePlayerPrefs({ muted: next, volume });
    if (videoRef.current) {
      videoRef.current.muted = next;
      videoRef.current.volume = volume;
    }
  }, [isMuted, volume]);

  const handleSpeedChange = (rate: number) => {
    setPlaybackRate(rate);
    writePlayerPrefs({ playbackRate: rate });
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
    setShowSpeedMenu(false);
    speedOpenRef.current = false;
  };

  const nativeFullscreenActive = () => {
    const doc = document as FsDocument;
    const video = videoRef.current as FsVideo | null;
    return !!(
      document.fullscreenElement ||
      doc.webkitFullscreenElement ||
      video?.webkitDisplayingFullscreen ||
      video?.webkitPresentationMode === 'fullscreen'
    );
  };

  const requestNativeFullscreen = (el: HTMLElement) => {
    const node = el as FsElement;
    const opts: FullscreenOptions = { navigationUI: 'hide' };
    if (node.requestFullscreen) return node.requestFullscreen(opts);
    if (node.webkitRequestFullscreen) {
      node.webkitRequestFullscreen();
      return Promise.resolve();
    }
    if (node.webkitRequestFullScreen) {
      node.webkitRequestFullScreen();
      return Promise.resolve();
    }
    return Promise.reject(new Error('fullscreen unsupported'));
  };

  const toggleFullscreen = () => {
    const video = videoRef.current as FsVideo | null;
    const container = containerRef.current;
    if (!video) return;

    if (nativeFullscreenActive()) {
      if (video.webkitPresentationMode === 'fullscreen' && video.webkitSetPresentationMode) {
        video.webkitSetPresentationMode('inline');
        return;
      }
      if (video.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
        video.webkitExitFullscreen();
        return;
      }
      const doc = document as FsDocument;
      if (document.exitFullscreen && document.fullscreenElement) {
        void document.exitFullscreen();
      } else {
        doc.webkitExitFullscreen?.();
      }
      return;
    }

    // iOS/iPadOS: only the video element's WebKit APIs leave Safari chrome.
    try {
      if (video.webkitSetPresentationMode) {
        video.webkitSetPresentationMode('fullscreen');
        return;
      }
      if (video.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
        return;
      }
    } catch {}

    const target = container || video;
    void requestNativeFullscreen(target).catch(() => {
      void requestNativeFullscreen(video).catch(() => {});
    });
  };

  const togglePiP = async () => {
    if (!videoRef.current) return;
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
    } else {
      await videoRef.current.requestPictureInPicture();
    }
  };

  const saveProgress = useCallback(async (time: number) => {
    try {
      await fetch(`/api/videos/${video.id}/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          progress: time,
          is_watched: duration > 0 && time >= duration * 0.9,
        }),
      });
    } catch {}
  }, [video.id, duration]);

  const bumpControls = useCallback((visible = true) => {
    setShowControls(visible);
    if (!visible) setShowSpeedMenu(false);
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    const playing = videoRef.current ? !videoRef.current.paused : false;
    if (visible && playing) {
      hideTimerRef.current = setTimeout(() => {
        if (speedOpenRef.current) return;
        setShowControls(false);
        setShowSpeedMenu(false);
      }, 3000);
    }
  }, []);

  const handleSurfaceClick = () => {
    if (isCoarsePointer) {
      if (showControls && isPlaying) bumpControls(false);
      else bumpControls(true);
      return;
    }
    togglePlay();
  };

  useEffect(() => {
    const mq = window.matchMedia('(hover: none), (pointer: coarse)');
    const sync = () => setIsCoarsePointer(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return;
      if (!container.contains(document.activeElement) && document.activeElement !== container) {
        if (!container.matches(':hover')) return;
      }

      switch (e.key.toLowerCase()) {
        case ' ':
        case 'k':
          e.preventDefault();
          togglePlay();
          break;
        case 'f':
          e.preventDefault();
          toggleFullscreen();
          break;
        case 'm':
          e.preventDefault();
          toggleMute();
          break;
        case 'j':
        case 'arrowleft':
          e.preventDefault();
          skip(-10);
          bumpControls(true);
          break;
        case 'l':
        case 'arrowright':
          e.preventDefault();
          skip(10);
          bumpControls(true);
          break;
        case 't':
          e.preventDefault();
          if (onToggleTheatre) onToggleTheatre();
          break;
        case 'p':
          e.preventDefault();
          togglePiP();
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [bumpControls, isFullscreen, isMuted, isPlaying, onToggleTheatre, skip, source?.kind, toggleMute]);

  useEffect(() => {
    setFrameRatio(16 / 9);
  }, [video.id]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    applyPlayerPrefs(el);
  }, [videoSrc, video.id, source?.kind]);

  useEffect(() => {
    const syncFs = () => setIsFullscreen(nativeFullscreenActive());
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current as FsVideo | null;
    if (!video) return;
    const sync = () => setIsFullscreen(nativeFullscreenActive());
    video.addEventListener('webkitbeginfullscreen', sync);
    video.addEventListener('webkitendfullscreen', sync);
    video.addEventListener('webkitpresentationmodechanged', sync);
    return () => {
      video.removeEventListener('webkitbeginfullscreen', sync);
      video.removeEventListener('webkitendfullscreen', sync);
      video.removeEventListener('webkitpresentationmodechanged', sync);
    };
  }, [source?.kind, video.id]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || isCoarsePointer) return;
    const onMove = () => bumpControls(true);
    container.addEventListener('mousemove', onMove);
    return () => container.removeEventListener('mousemove', onMove);
  }, [bumpControls, isCoarsePointer, source?.kind]);

  useEffect(() => {
    if (isPlaying) bumpControls(true);
    else {
      setShowControls(true);
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    }
  }, [isPlaying, bumpControls]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (isPlaying && currentTime > 0) {
        saveProgress(currentTime);
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [isPlaying, currentTime, saveProgress]);

  useEffect(() => {
    if (isDownloaded && video.watch_progress && videoRef.current) {
      videoRef.current.currentTime = video.watch_progress;
    }
  }, [isDownloaded, video.id, video.watch_progress]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  if (isDemoMode) {
    return (
      <DemoVideoSurface
        video={video}
        isTheatre={isTheatre}
        onToggleTheatre={onToggleTheatre}
        autoPlay={autoPlay}
        onEnded={onEnded}
      />
    );
  }

  if (!source) {
    return (
      <div className="vidarch-player relative bg-black overflow-hidden flex items-center justify-center p-6 text-center">
        <img src={resolveThumbnail(video)} alt="" className="absolute inset-0 w-full h-full object-cover opacity-30" />
        {online.status === 'loading' ? (
          <div role="status" className="relative flex flex-col items-center gap-3">
            <Loader2 className="w-9 h-9 animate-spin" />
            <span className="text-sm">{t('player.opening')}</span>
          </div>
        ) : (
          <div className="relative max-w-md flex flex-col items-center gap-2">
            <p className="text-lg font-semibold">{localOnly ? t('player.localMode') : online.status === 'error' ? t('player.streamError') : t('player.notLocal')}</p>
            <p className="text-sm text-soft">{localOnly ? t('player.localModeBody') : online.status === 'error' ? t('player.streamErrorBody') : t('player.streamOff')}</p>
            {!localOnly && (
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {online.status === 'error' && <button type="button" onClick={online.retry} className="va-btn is-primary">{t('common.retry')}</button>}
                <button
                  type="button"
                  onClick={() => openDownloadModal({
                    videoId: video.id, url: `https://www.youtube.com/watch?v=${video.id}`, title: video.title, channelTitle: video.channel_title,
                    channelId: video.channel_id, thumbnailUrl: video.thumbnail_url, durationString: video.duration_string,
                  })}
                  className={`va-btn ${online.status === 'error' ? '' : 'is-primary'}`}
                >
                  <DownloadCloud className="w-[18px] h-[18px]" />{t('player.downloadNow')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  if (source.kind === 'youtube') {
    return (
      <div className="vidarch-player relative bg-black overflow-hidden">
        <iframe
          key={video.id}
          title={video.title}
          src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=${autoPlay ? 1 : 0}&start=${Math.floor(video.watch_progress || 0)}&rel=0`}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          // YouTube refuses to play without knowing the embedding site (error 153).
          referrerPolicy="strict-origin-when-cross-origin"
          className="absolute inset-0 w-full h-full border-0"
        />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`vidarch-player relative bg-black overflow-hidden group select-none ${
 isFullscreen ? 'is-fullscreen rounded-none' : isTheatre ? 'is-theatre' : ''
      }`}
      style={{ ['--player-ratio' as string]: frameRatio }}
      tabIndex={0}
    >
      <video
        ref={videoRef}
        src={videoSrc || undefined}
        poster={isDownloaded ? undefined : resolveThumbnail(video)}
        playsInline
        preload="metadata"
        onPlay={() => {
          setIsPlaying(true);
          if (videoRef.current) {
            saveProgress(Math.max(1, videoRef.current.currentTime));
          }
        }}
        onPause={() => {
          setIsPlaying(false);
          if (videoRef.current) {
            saveProgress(videoRef.current.currentTime);
          }
        }}
        onTimeUpdate={() => {
          if (videoRef.current) {
            const time = videoRef.current.currentTime;
            setCurrentTime(time);
            if (videoRef.current.buffered.length > 0) {
              setBufferedEnd(videoRef.current.buffered.end(videoRef.current.buffered.length - 1));
            }
            if (Math.floor(time) % 3 === 0 && Math.floor(time) > 0) {
              saveProgress(time);
            }
          }
        }}
        onLoadedMetadata={() => {
          if (videoRef.current) {
            applyPlayerPrefs(videoRef.current);
            const dur = videoRef.current.duration;
            setDuration(dur);
            refreshPlaybackQuality();
            const progress = video.watch_progress || 0;
            if (progress > 1 && dur && progress < dur * 0.92) {
              videoRef.current.currentTime = progress;
            }
            if (autoPlay) {
              void videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
            }
          }
        }}
        onLoadedData={refreshPlaybackQuality}
        onResize={refreshPlaybackQuality}
        onEnded={() => {
          setIsPlaying(false);
          saveProgress(duration);
          onEnded?.();
        }}
        className="absolute inset-0 w-full h-full object-contain bg-black pointer-events-none"
      />

      <div
        className="absolute inset-0 z-10"
        onClick={handleSurfaceClick}
      >
        <div
          className={`absolute inset-0 flex items-center justify-center gap-10 sm:gap-16 transition-opacity duration-200 ${
 controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              skip(-10);
              bumpControls(true);
            }}
            className="va-player-jump w-12 h-12 sm:w-14 sm:h-14 flex items-center justify-center text-white cursor-pointer"
            title={t('player.rewind')}
          >
            <RotateCcw className="w-5 h-5 sm:w-6 sm:h-6" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
              bumpControls(true);
            }}
            className="va-player-primary w-16 h-16 sm:w-[4.5rem] sm:h-[4.5rem] flex items-center justify-center text-white cursor-pointer"
            title={isPlaying ? t('player.pause') : t('player.play')}
          >
            {isPlaying ? (
              <Pause className="w-8 h-8 fill-current" />
            ) : (
              <Play className="w-8 h-8 fill-current ml-1" />
            )}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              skip(10);
              bumpControls(true);
            }}
            className="va-player-jump w-12 h-12 sm:w-14 sm:h-14 flex items-center justify-center text-white cursor-pointer"
            title={t('player.forward')}
          >
            <RotateCw className="w-5 h-5 sm:w-6 sm:h-6" />
          </button>
        </div>
      </div>

      <div 
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 to-transparent pt-14 pb-[max(0.375rem,env(safe-area-inset-bottom))] px-3 sm:px-5 transition-opacity duration-300 ${
 controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={(e) => e.stopPropagation()}
        onMouseMove={() => {
          if (!isCoarsePointer) bumpControls(true);
        }}
      >
        <div
          className="relative group/bar flex items-center h-5 mb-1"
          onMouseMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
            setHover({ x: ratio * 100, time: ratio * duration });
          }}
          onMouseLeave={() => setHover(null)}
        >
          <div className="absolute inset-x-0 flex gap-[3px]">
            {(chapters.length > 1 ? chapters : [{ title: '', start_time: 0, end_time: duration || 1 }]).map((chapter) => {
              const length = chapter.end_time - chapter.start_time;
              const part = (time: number) => `${Math.min(100, Math.max(0, ((time - chapter.start_time) / length) * 100))}%`;
              return (
                <span key={chapter.start_time} className="relative h-1 group-hover/bar:h-1.5 rounded-full overflow-hidden bg-white/25 transition-[height]" style={{ flex: `${length} 1 0` }}>
                  <span className="absolute inset-y-0 left-0 bg-white/35" style={{ width: part(bufferedEnd) }} />
                  <span className="absolute inset-y-0 left-0 bg-brand" style={{ width: part(currentTime) }} />
                </span>
              );
            })}
          </div>
          <span
            className="absolute w-3.5 h-3.5 -ml-[7px] bg-white rounded-full scale-100 sm:scale-0 sm:group-hover/bar:scale-100 transition-transform pointer-events-none"
            style={{ left: `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }}
          />
          {hover && duration > 0 && (
            <span
              className="absolute bottom-6 max-w-64 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-ground/90 text-[13px] font-medium text-center pointer-events-none"
              style={{ left: `clamp(4rem, ${hover.x}%, calc(100% - 4rem))` }}
            >
              {chapters.length > 1 && <span className="block truncate">{chapters.find((chapter) => hover.time >= chapter.start_time && hover.time < chapter.end_time)?.title}</span>}
              <span className="tabular-nums">{formatTime(hover.time)}</span>
            </span>
          )}
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.1}
            value={currentTime}
            onChange={(e) => {
              handleSeek(e);
              bumpControls(true);
            }}
            aria-label={t('player.seek')}
            aria-valuetext={`${formatTime(currentTime)} / ${formatTime(duration)}`}
            className="absolute inset-0 w-full h-full opacity-0"
          />
        </div>

        <div className="flex items-center justify-between text-white text-[13px] gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1 sm:gap-2 min-w-0">
            <button
              onClick={() => {
                togglePlay();
                bumpControls(true);
              }}
              className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-white/10"
              title={isPlaying ? t('player.pause') : t('player.play')}
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
            </button>

            <div className="flex items-center gap-1 group/vol">
              <button onClick={toggleMute} className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-white/10" title={t('player.mute')}>
                {isMuted || volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={(e) => {
                  handleVolumeChange(e);
                  bumpControls(true);
                }}
                className="w-14 sm:w-16 h-1 bg-white/30 accent-brand rounded-lg cursor-pointer"
              />
            </div>

            <span className="text-[13px] font-medium ml-1 tabular-nums whitespace-nowrap">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-2 relative flex-shrink-0">
            {online.kind === 'hls' && online.levels.length > 1 ? (
              <div className="relative">
                <button
                  ref={qualityBtnRef}
                  type="button"
                  onClick={() => { setShowQualityMenu((open) => !open); bumpControls(true); }}
                  aria-label={t('player.quality')}
                  title={t('player.quality')}
                  className="h-10 px-2.5 rounded-full text-[13px] font-semibold tabular-nums hover:bg-white/10"
                >
                  {playbackQuality || 'Auto'}
                </button>
                <AnchoredPopover open={showQualityMenu} onClose={() => setShowQualityMenu(false)} anchorRef={qualityBtnRef} align="end" preferredSide="top" className="w-64">
                  <button type="button" className={`va-menu-item ${online.level === 0 ? 'is-active' : ''}`} onClick={() => { online.setLevel(0); setShowQualityMenu(false); }}>
                    <span className="flex-1">{t('player.qualityAuto')}</span>
                    <span className="text-[13px] font-normal text-soft">{t('player.qualityMax', { height: online.info?.maxHeight || 1080 })}</span>
                  </button>
                  {[...online.levels].reverse().map((height) => (
                    <button key={height} type="button" className={`va-menu-item ${online.level === height ? 'is-active' : ''}`} onClick={() => { online.setLevel(height); setShowQualityMenu(false); }}>{height}p</button>
                  ))}
                </AnchoredPopover>
              </div>
            ) : (playbackQuality || video.resolution) && (
              <span className="px-2 text-[13px] font-semibold tabular-nums">{playbackQuality || video.resolution}</span>
            )}

            <div className="relative">
              <button
                ref={speedBtnRef}
                onClick={() => {
                  setShowSpeedMenu(!showSpeedMenu);
                  bumpControls(true);
                }}
                className="h-10 px-2.5 rounded-full text-[13px] font-semibold tabular-nums hover:bg-white/10"
                title={t('player.speed')}
              >
                {playbackRate}x
              </button>

              <AnchoredPopover
                open={showSpeedMenu}
                onClose={() => {
                  setShowSpeedMenu(false);
                  speedOpenRef.current = false;
                }}
                anchorRef={speedBtnRef}
                align="end"
                preferredSide="top"
                className="w-28"
              >
                  {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                    <button
                      key={rate}
                      onClick={() => handleSpeedChange(rate)}
                      className={`va-menu-item ${playbackRate === rate ? 'is-active' : ''}`}
                    >
                      <span className="flex-1">{rate === 1 ? t('player.normal') : `${rate}x`}</span>
                      {playbackRate === rate ? <Check className="w-3.5 h-3.5 text-white/50 flex-shrink-0" /> : null}
                    </button>
                  ))}
              </AnchoredPopover>
            </div>

            <button
              onClick={togglePiP}
              className="hidden sm:inline-flex w-10 h-10 items-center justify-center rounded-full hover:bg-white/10"
              title={t('player.pip')}
            >
              <PictureInPicture className="w-5 h-5" />
            </button>

            {onToggleTheatre && (
              <button
                onClick={onToggleTheatre}
                className={`hidden md:inline-flex w-10 h-10 items-center justify-center rounded-full hover:bg-white/10 ${
 isTheatre ? 'text-white' : 'text-ink hover:text-white'
                }`}
                title={t('player.theatre')}
              >
                <Tv className="w-5 h-5" />
              </button>
            )}

            <button
              onClick={(e) => {
                e.stopPropagation();
                bumpControls(true);
                toggleFullscreen();
              }}
              className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-white/10"
              title={t('player.fullscreen')}
            >
              {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
