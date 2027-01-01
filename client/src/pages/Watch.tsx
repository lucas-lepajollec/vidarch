import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Check, DownloadCloud, ExternalLink, ListPlus, Loader2, Share2, ThumbsUp, Trash2 } from 'lucide-react';
import type { PlaylistSummary, Video } from '../types';
import { CustomVideoPlayer } from '../components/video/CustomVideoPlayer';
import type { StreamInfo } from '../components/video/useOnlineSource';
import { useDownloadQueue, useVidArch } from '../context/VidArchContext';
import { AUTO_FEED, feedTitle, nextVideos, sendFeedback } from '../utils/feeds';
import { formatViews, formatUploadDate, formatFileSize } from '../utils/format';
import { ChannelAvatar } from '../components/common/ChannelAvatar';
import { ExpandableText } from '../components/common/ExpandableText';
import { useI18n } from '../i18n/I18nProvider';
import { VideoCard } from '../components/video/VideoCard';
import { readPlayerPrefs, writePlayerPrefs } from '../utils/playerPrefs';
import { AddToPlaylistModal } from '../components/playlist/AddToPlaylistModal';
import { PlaylistQueuePanel } from '../components/playlist/PlaylistQueuePanel';

const LOOP_KEY = 'va.pl.loop';
const NEXT_KEY = 'va.autoNext';

function readAutoNext(): boolean {
  try { return localStorage.getItem(NEXT_KEY) === '1'; } catch { return false; }
}

function writeAutoNext(value: boolean) {
  try { localStorage.setItem(NEXT_KEY, value ? '1' : '0'); } catch { /* private window */ }
}

type NextTab = 'feed' | 'channel' | 'near';

function readLoopPref(): boolean {
  try {
    return localStorage.getItem(LOOP_KEY) !== '0';
  } catch {
    return true;
  }
}

function queueOrder(ids: string[], playlistId: string, shuffle: boolean): string[] {
  if (!shuffle) return ids;
  const key = `va.pl.order.${playlistId}`;
  try {
    const raw = sessionStorage.getItem(key);
    if (raw) {
      const saved = JSON.parse(raw) as string[];
      if (Array.isArray(saved)) {
        const known = new Set(ids);
        const kept = saved.filter((id) => known.has(id));
        const extra = ids.filter((id) => !kept.includes(id));
        if (kept.length + extra.length === ids.length) return [...kept, ...extra];
      }
    }
  } catch {}
  const next = [...ids];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  try {
    sessionStorage.setItem(key, JSON.stringify(next));
  } catch {}
  return next;
}

export const Watch: React.FC = () => {
  const { nav, goTo, subscriptions, subscribeChannel, unsubscribeChannel, openDownloadModal, dataVersion, localOnly, notifyDataChanged, settings, feeds } = useVidArch();
  const { queue: downloads, enqueueDownload } = useDownloadQueue();
  const { t, locale } = useI18n();
  const [video, setVideo] = useState<Video | null>(null);
  const [related, setRelated] = useState<Video[]>([]);
  const [isTheatre, setIsTheatre] = useState(() => readPlayerPrefs().theatre);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [nextTab, setNextTab] = useState<NextTab | null>(null);
  const [suggestions, setSuggestions] = useState<Video[]>([]);
  const [nextLoading, setNextLoading] = useState(false);
  const [autoNext, setAutoNext] = useState(readAutoNext);
  const [reaction, setReaction] = useState<'more' | 'less' | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showPlaylistModal, setShowPlaylistModal] = useState(false);
  const [queuePlaylist, setQueuePlaylist] = useState<PlaylistSummary | null>(null);
  const [queueVideos, setQueueVideos] = useState<Video[]>([]);
  const [loop, setLoop] = useState(readLoopPref);
  const skipVersionRefresh = useRef(true);
  const loadVideoRef = useRef<(silent?: boolean) => Promise<void>>(async () => {});
  const playerBoxRef = useRef<HTMLDivElement>(null);
  const [playerH, setPlayerH] = useState<number | undefined>(undefined);

  const videoId = nav.videoId;
  const playlistId = nav.playlistId;
  const shuffle = !!nav.playlistShuffle;

  const loadVideo = useCallback(async (silent = false) => {
    if (!videoId) {
      if (!silent) {
        setLoadError(t('watch.loadError'));
        setIsLoading(false);
      }
      return;
    }
    if (!silent) {
      setIsLoading(true);
      setLoadError(null);
      window.scrollTo(0, 0);
    }
    try {
      const res = await fetch(`/api/videos/${videoId}`);
      if (!res.ok) throw new Error(t('watch.loadError'));

      const data = await res.json();
      setVideo((prev) => {
        const next = data.video as Video;
        if (silent && prev && prev.id === next.id) {
          const keepStream = prev.is_downloaded === 1 && !!prev.local_video_path;
          return keepStream
            ? { ...next, is_downloaded: prev.is_downloaded, local_video_path: prev.local_video_path }
            : { ...next };
        }
        return next;
      });
      setRelated(data.related || []);

      if (!silent) {
        try {
          await fetch(`/api/videos/${videoId}/progress`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              progress: Math.max(1, data.video?.watch_progress || 1),
            }),
          });
        } catch {}
      }
    } catch (err) {
      console.error('Error fetching video details:', err);
      if (!silent) {
        setVideo(null);
        setRelated([]);
        setLoadError(err instanceof Error ? err.message : t('watch.loadError'));
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [t, videoId]);

  loadVideoRef.current = loadVideo;

  useEffect(() => {
    void loadVideo(false);
  }, [loadVideo]);

  useEffect(() => {
    if (skipVersionRefresh.current) {
      skipVersionRefresh.current = false;
      return;
    }
    void loadVideoRef.current(true);
  }, [dataVersion]);

  useEffect(() => {
    if (!playlistId) {
      setQueuePlaylist(null);
      setQueueVideos([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/playlists/${encodeURIComponent(playlistId)}`);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        setQueuePlaylist(data.playlist);
        setQueueVideos(data.videos || []);
      } catch (err) {
        console.error('Error loading playlist queue:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [playlistId, dataVersion]);

  useEffect(() => {
    const el = playerBoxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setPlayerH(el.clientHeight));
    ro.observe(el);
    setPlayerH(el.clientHeight);
    return () => ro.disconnect();
  }, [isTheatre, videoId, playlistId, isLoading]);

  const orderedIds = useMemo(
    () => (playlistId ? queueOrder(queueVideos.map((item) => item.id), playlistId, shuffle) : []),
    [playlistId, queueVideos, shuffle],
  );

  const playInQueue = useCallback((id: string) => {
    goTo('watch', { videoId: id, playlistId, playlistShuffle: shuffle || undefined });
  }, [goTo, playlistId, shuffle]);

  const playNext = useCallback(() => {
    if (!playlistId || !videoId || orderedIds.length < 2) return;
    const idx = orderedIds.indexOf(videoId);
    if (idx < 0) return;
    let next = idx + 1;
    if (next >= orderedIds.length) {
      if (!loop) return;
      next = 0;
    }
    if (orderedIds[next] === videoId) return;
    goTo('watch', { videoId: orderedIds[next], playlistId, playlistShuffle: shuffle || undefined });
  }, [goTo, playlistId, videoId, orderedIds, loop, shuffle]);

  const toggleLoop = () => {
    setLoop((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(LOOP_KEY, next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const toggleShuffle = () => {
    if (playlistId) {
      try {
        sessionStorage.removeItem(`va.pl.order.${playlistId}`);
      } catch {}
    }
    goTo('watch', {
      videoId: videoId,
      playlistId,
      playlistShuffle: shuffle ? undefined : true,
    });
  };

  const closeQueue = () => {
    if (videoId) goTo('watch', { videoId });
  };

  const toggleTheatre = () => {
    setIsTheatre((open) => {
      const next = !open;
      writePlayerPrefs({ theatre: next });
      return next;
    });
  };

  const feed = feeds.find((item) => item.id === nav.feedId);
  const activeDownload = downloads.find((task) => task.video_id === videoId && ['queued', 'downloading', 'processing'].includes(task.status));
  const channelTitle = video?.channel_title || '';
  const tabs: Array<{ id: NextTab; label: string }> = localOnly
    ? [{ id: 'feed', label: t('watch.fromDisk') }, { id: 'channel', label: channelTitle }]
    : [
      { id: 'feed', label: t('watch.nextIn', { feed: feed ? feedTitle(feed, t) : t('feeds.all') }) },
      { id: 'channel', label: channelTitle },
      { id: 'near', label: t('watch.near') },
    ];
  const activeTab: NextTab = nextTab || (nav.feedId ? 'feed' : localOnly ? 'feed' : 'near');
  const upNext = activeTab === 'channel' ? related.filter((item) => item.channel_id === video?.channel_id) : suggestions;

  useEffect(() => { setReaction(null); }, [videoId]);

  useEffect(() => {
    if (!videoId || activeTab === 'channel') return;
    let cancelled = false;
    setNextLoading(true);
    setSuggestions([]);
    const request = activeTab === 'near'
      ? fetch(`/api/feeds/near/${encodeURIComponent(videoId)}`).then((res) => (res.ok ? res.json() : []))
      : nextVideos(nav.feedId || 'mix', [videoId], 12).then((page) => page.videos);
    request
      .then((list: Video[]) => { if (!cancelled) setSuggestions(list); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setNextLoading(false); });
    return () => { cancelled = true; };
  }, [activeTab, nav.feedId, videoId, localOnly]);

  const onInfo = useCallback((info: StreamInfo) => {
    setVideo((previous) => previous && {
      ...previous,
      description: previous.description || info.description,
      duration: previous.duration || info.duration,
      view_count: info.viewCount || previous.view_count,
      chapters: previous.chapters?.length ? previous.chapters : info.chapters,
    });
  }, []);

  const react = async (value: 'more' | 'less') => {
    if (!videoId) return;
    setReaction(value);
    try { await sendFeedback(videoId, value, nav.feedId || AUTO_FEED); } catch { setReaction(null); }
  };

  const queue = (fill: boolean) => queuePlaylist && (
    <PlaylistQueuePanel
      playlist={queuePlaylist}
      videos={queueVideos}
      currentId={videoId || ''}
      shuffle={shuffle}
      loop={loop}
      fill={fill}
      maxHeight={fill ? undefined : playerH && playerH > 120 ? playerH : 360}
      onPlay={playInQueue}
      onToggleShuffle={toggleShuffle}
      onToggleLoop={toggleLoop}
      onClose={closeQueue}
    />
  );

  if (isLoading) {
    return (
      <div className="flex-1 p-6 w-full max-w-[1800px] mx-auto flex items-center justify-center min-h-[70vh]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-3 border-brand border-t-transparent rounded-full animate-spin" />
          <span className="text-[13px] text-soft">{t('watch.loading')}</span>
        </div>
      </div>
    );
  }

  if (loadError || !video) {
    return (
      <div className="flex-1 p-6 w-full max-w-[1800px] mx-auto flex items-center justify-center min-h-[70vh]">
        <div role="alert" className="max-w-sm rounded-2xl border border-raise bg-surface p-6 text-center ">
          <h1 className="text-base font-bold text-white">{t('watch.loadError')}</h1>
          <button
            type="button"
            onClick={() => void loadVideo(false)}
            className="mt-5 rounded-xl bg-raise px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-hover"
          >
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  }

  const isSubscribed = subscriptions.some((item) => item.id === video.channel_id);
  const isDownloaded = video.is_downloaded === 1;
  const showQueue = !!queuePlaylist && queueVideos.length > 0;
  const ended = () => {
    if (showQueue) playNext();
    else if (autoNext && upNext[0]) goTo('watch', { videoId: upNext[0].id, feedId: upNext[0].feed_id || nav.feedId });
  };

  const playerNode = (
    <CustomVideoPlayer
      video={video}
      isTheatre={isTheatre}
      onToggleTheatre={toggleTheatre}
      autoPlay
      onEnded={ended}
      onInfo={onInfo}
    />
  );

  const toggleLike = async () => {
    try {
      const nextLiked = video.liked === 1 ? 0 : 1;
      setVideo(prev => prev ? { ...prev, liked: nextLiked } : null);
      await fetch(`/api/videos/${video.id}/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liked: nextLiked === 1 }),
      });
      if (nextLiked === 1 && settings.download_liked === 'true' && !localOnly && video.is_downloaded !== 1) {
        void enqueueDownload({ videoId: video.id, title: video.title, channelTitle: video.channel_title, channelId: video.channel_id, thumbnailUrl: video.thumbnail_url, resolution: settings.default_max_resolution }).catch(() => {});
      }
      notifyDataChanged();
    } catch {}
  };

  const handleSubscribeToggle = async () => {
    if (!video.channel_id || isSubscribing) return;
    setIsSubscribing(true);
    try {
      if (isSubscribed) {
        await unsubscribeChannel(video.channel_id);
      } else {
        await subscribeChannel(`https://www.youtube.com/channel/${video.channel_id}`);
      }
    } finally {
      setIsSubscribing(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm(t('card.deleteConfirm', { title: video.title }))) return;
    try {
      await fetch(`/api/videos/${video.id}`, { method: 'DELETE' });
      await loadVideo();
    } catch (err) {
      console.error('Delete error:', err);
    }
  };

  const handleShare = () => {
    const shareUrl = `https://www.youtube.com/watch?v=${video!.id}`;
    navigator.clipboard?.writeText(shareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <>
      {isTheatre && (
        <div className="w-full h-[calc(100dvh-72px)] bg-black flex overflow-hidden">
          <div className="flex-1 min-w-0 h-full overflow-hidden">{playerNode}</div>
          {showQueue && <div className="hidden lg:block w-[420px] flex-shrink-0 h-full bg-ground">{queue(true)}</div>}
        </div>
      )}
      <div className="flex-1 w-full max-w-[1760px] mx-auto lg:px-8 pb-14 pt-0 lg:pt-2 flex flex-col lg:flex-row gap-8">
        <div className="flex-1 min-w-0 space-y-5">
          {!isTheatre && <div ref={playerBoxRef} className="w-full bg-black overflow-hidden lg:rounded-[18px]">{playerNode}</div>}

          <div className="px-4 lg:px-0 space-y-5">
            <h1 className={`text-xl sm:text-[1.625rem] leading-tight font-semibold tracking-[-0.028em] text-balance ${isTheatre ? 'pt-6' : ''}`}>{video.title}</h1>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <button type="button" aria-label={video.channel_title} onClick={() => video.channel_id && goTo('channel', { channelId: video.channel_id })} className="flex-shrink-0">
                  <ChannelAvatar channelId={video.channel_id} url={video.channel_avatar} title={video.channel_title} className="w-[46px] h-[46px] rounded-full" />
                </button>
                <div className="min-w-0 mr-1">
                  <button type="button" onClick={() => video.channel_id && goTo('channel', { channelId: video.channel_id })} className="block max-w-full truncate text-base font-semibold tracking-tight">{video.channel_title}</button>
                  <span className="block truncate text-[13px] text-soft">{isDownloaded ? t('watch.onDisk') : t('watch.streaming')}</span>
                </div>
                {video.channel_id && !localOnly && (
                  <button type="button" onClick={() => void handleSubscribeToggle()} disabled={isSubscribing} className={`va-btn ${isSubscribed ? '' : 'is-primary'}`}>
                    {isSubscribing && <Loader2 className="w-4 h-4 animate-spin" />}
                    {isSubscribed ? t('channel.subscribed') : t('channel.subscribe')}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 lg:mx-0 lg:px-0">
                {activeDownload ? (
                  <button type="button" onClick={() => goTo('downloads')} className="va-btn relative overflow-hidden min-w-40 !font-semibold tabular-nums" aria-label={t('downloads.active', { count: 1 })}>
                    <span aria-hidden className="absolute inset-y-0 left-0 bg-hover transition-[width] duration-500" style={{ width: `${activeDownload.progress || 0}%` }} />
                    <span className="relative">{activeDownload.status === 'queued' ? t('header.queued') : `${Math.round(activeDownload.progress || 0)} %`}</span>
                  </button>
                ) : isDownloaded ? (
                  <span className="va-btn hover:!bg-raise"><Check className="w-[18px] h-[18px]" />{t('card.onDisk')}</span>
                ) : !localOnly && (
                  <button
                    type="button"
                    onClick={() => openDownloadModal({
                      videoId: video.id, url: `https://www.youtube.com/watch?v=${video.id}`, title: video.title, channelTitle: video.channel_title,
                      channelId: video.channel_id, thumbnailUrl: video.thumbnail_url, durationString: video.duration_string,
                    })}
                    className="va-btn is-primary min-w-40"
                  >
                    <DownloadCloud className="w-5 h-5" />{t('watch.download')}
                  </button>
                )}
                <button type="button" onClick={() => void toggleLike()} aria-pressed={video.liked === 1} aria-label={t('watch.like')} title={t('watch.like')} className={`va-btn is-round ${video.liked === 1 ? 'is-primary' : ''}`}><ThumbsUp className="w-5 h-5" /></button>
                <button type="button" onClick={() => setShowPlaylistModal(true)} aria-label={t('watch.addToPlaylist')} title={t('watch.addToPlaylist')} className="va-btn is-round"><ListPlus className="w-5 h-5" /></button>
                <button type="button" onClick={handleShare} aria-label={copiedLink ? t('common.copied') : t('common.share')} title={copiedLink ? t('common.copied') : t('common.share')} className="va-btn is-round">{copiedLink ? <Check className="w-5 h-5" /> : <Share2 className="w-5 h-5" />}</button>
                {!localOnly && <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noreferrer" aria-label={t('card.openYoutube')} title={t('card.openYoutube')} className="va-btn is-round"><ExternalLink className="w-5 h-5" /></a>}
                {isDownloaded && <button type="button" onClick={() => void handleDelete()} aria-label={t('watch.deleteLocal')} title={t('watch.deleteLocal')} className="va-btn is-round"><Trash2 className="w-5 h-5" /></button>}
              </div>
            </div>

            {feed && !localOnly && (
              <div className="va-panel !rounded-2xl min-h-[72px] py-3.5 pl-5 pr-3.5 flex flex-wrap items-center justify-between gap-3">
                {reaction ? <p className="text-sm font-semibold">{t(reaction === 'more' ? 'feeds.moreDone' : 'feeds.lessDone')}</p> : (
                  <>
                    <p className="text-sm font-semibold">{t('feeds.from', { feed: feedTitle(feed, t) })}</p>
                    <span className="flex gap-2">
                      <button type="button" className="va-btn" onClick={() => void react('more')}>{t('feeds.more')}</button>
                      <button type="button" className="va-btn" onClick={() => void react('less')}>{t('feeds.less')}</button>
                    </span>
                  </>
                )}
              </div>
            )}

            <div className="space-y-2 text-[15px]">
              <p className="font-semibold">
                {[
                  settings.hide_counts !== 'true' && video.view_count ? formatViews(video.view_count, locale) : '',
                  video.upload_date ? formatUploadDate(video.upload_date, locale) : '',
                  isDownloaded && video.file_size ? formatFileSize(video.file_size, locale) : '',
                ].filter(Boolean).join(' · ')}
              </p>
              {video.description
                ? <ExpandableText text={video.description} className="max-w-[78ch] text-[15px] leading-relaxed text-[#cfd6de]" />
                : <p className="text-soft">{t('watch.noDescription')}</p>}
            </div>
          </div>
        </div>

        <aside className="w-full lg:w-[400px] xl:w-[420px] flex-shrink-0 px-4 lg:px-0 space-y-5">
          {showQueue && <div className={isTheatre ? 'lg:hidden' : undefined}>{queue(false)}</div>}
          <div className="flex flex-wrap gap-2">
            {tabs.map((tab) => <button key={tab.id} type="button" aria-pressed={activeTab === tab.id} onClick={() => setNextTab(tab.id)} className="va-chip max-w-full"><span className="truncate">{tab.label}</span></button>)}
          </div>
          <div className="space-y-4">
            {upNext.map((item) => <VideoCard key={`${activeTab}:${item.id}`} video={item} layout="horizontal" />)}
            {upNext.length === 0 && <p className="text-sm text-soft">{nextLoading ? t('watch.loading') : t('watch.nothingNext')}</p>}
          </div>
          <label className="min-h-11 flex items-center justify-between gap-4 text-sm font-medium cursor-pointer">
            {t('watch.autoNext')}
            <input type="checkbox" role="switch" className="va-switch" checked={autoNext} onChange={(event) => { setAutoNext(event.target.checked); writeAutoNext(event.target.checked); }} />
          </label>
        </aside>
      </div>
      <AddToPlaylistModal
        open={showPlaylistModal}
        videoId={video.id}
        onClose={() => setShowPlaylistModal(false)}
        onLikedChange={(liked) => setVideo((previous) => previous ? { ...previous, liked: liked ? 1 : 0 } : null)}
      />
    </>
  );
};
