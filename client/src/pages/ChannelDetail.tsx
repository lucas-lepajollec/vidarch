import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Tv2, 
  HardDrive, 
  Film, 
  ArrowLeft, 
  Check, 
  Loader2, 
  ChevronDown, 
  Plus,
} from 'lucide-react';
import type { Channel, Video } from '../types';
import { VideoCard } from '../components/video/VideoCard';
import { useMyTube } from '../context/MyTubeContext';
import { AnchoredPopover } from '../components/common/AnchoredPopover';
import { AUTO_FEED, feedTitle, saveFeed } from '../utils/feeds';
import { ChannelAvatar } from '../components/common/ChannelAvatar';
import { formatSubscriberCount } from '../utils/format';
import { useI18n } from '../i18n/I18nProvider';
import { ExpandableText } from '../components/common/ExpandableText';
import { bannerSrc } from '../utils/media';
import { AutoDownloadControl } from '../components/channel/AutoDownloadControl';

export const ChannelDetail: React.FC = () => {
  const { 
    nav, 
    goTo, 
    subscriptions, 
    subscribeChannel, 
    unsubscribeChannel, 
    dataVersion,
    localOnly,
    myChannel,
    settings,
    feeds,
    refreshFeeds,
  } = useMyTube();
  const { t } = useI18n();
  const [channel, setChannel] = useState<Channel | null>(null);
  const [downloadedVideos, setDownloadedVideos] = useState<Video[]>([]);
  const [detectedVideos, setDetectedVideos] = useState<Video[]>([]);
  const [activeTab, setActiveTab] = useState<'downloaded' | 'online' | 'about'>('downloaded');
  const [autoDownload, setAutoDownload] = useState(false);
  const [autoDownloadMode, setAutoDownloadMode] = useState<'future' | 'all'>('future');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [showFeeds, setShowFeeds] = useState(false);
  const feedButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string | null>(null);

  const channelId = nav.channelId;

  const loadChannelData = useCallback(async (silent = false) => {
    if (!channelId) return;
    if (!silent) setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/channels/${encodeURIComponent(channelId)}`);
      if (res.ok) {
        const data = await res.json();
        setChannel(data.channel);
        const downloaded = data.downloadedVideos || [];
        const detected = data.detectedVideos || [];
        setDownloadedVideos(downloaded);
        setDetectedVideos(detected);
        setAutoDownload(data.channel?.auto_download === 1);
        setAutoDownloadMode(data.channel?.auto_download_mode === 'all' ? 'all' : 'future');
        setHasMore(detected.length >= 30);

        // Auto-switch to online tab if no downloaded videos exist
        if (!localOnly && downloaded.length === 0 && detected.length > 0) {
          setActiveTab('online');
        } else if (localOnly) {
          setActiveTab((tab) => (tab === 'online' ? 'downloaded' : tab));
        }
      } else {
        const errData = await res.json();
        setError(errData.error || t('channel.notFound'));
      }
    } catch (err: any) {
      console.error('Error fetching channel data:', err);
      setError(t('channel.fetchError'));
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [channelId, localOnly, t]);

  useEffect(() => {
    void loadChannelData();
  }, [dataVersion, loadChannelData]);

  useEffect(() => {
    if (channel?.id && myChannel?.id && channel.id === myChannel.id) {
      goTo('mychannel');
    }
  }, [channel?.id, goTo, myChannel?.id]);

  // Load more videos pagination
  const handleLoadMore = async () => {
    if (!channel || isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);
    try {
      const targetQuery = channel.handle || channel.id;
      const res = await fetch(`/api/channels/${encodeURIComponent(targetQuery)}/more-videos?offset=${detectedVideos.length}&limit=50`);
      if (res.ok) {
        const data = await res.json();
        const newVids: Video[] = data.videos || [];
        if (newVids.length > 0) {
          setDetectedVideos(prev => {
            const existingIds = new Set(prev.map(v => v.id));
            const filteredNew = newVids.filter(v => !existingIds.has(v.id));
            return [...prev, ...filteredNew];
          });
        }
        if (newVids.length < 50 || data.hasMore === false) {
          setHasMore(false);
        }
      } else {
        setHasMore(false);
      }
    } catch (err) {
      console.error('Error loading more videos:', err);
      setHasMore(false);
    } finally {
      setIsLoadingMore(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex-1 w-full px-6 py-12 flex items-center justify-center min-h-[60vh]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-3 border-brand border-t-transparent rounded-full animate-spin" />
          <span className="text-[13px] text-soft">{t('channel.loadingInfo')}</span>
        </div>
      </div>
    );
  }

  if (channel?.id && myChannel?.id && channel.id === myChannel.id) {
    return (
      <div className="flex-1 w-full px-6 py-12 flex items-center justify-center min-h-[60vh]">
        <div className="w-10 h-10 border-3 border-brand border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !channel) {
    return (
      <div className="flex-1 w-full px-6 py-16 flex flex-col items-center justify-center text-center space-y-4">
        <div className="w-14 h-14 rounded-full bg-surface flex items-center justify-center text-soft">
          <Tv2 className="w-8 h-8" />
        </div>
        <h2 className="text-lg font-bold text-white">{error || t('channel.notFound')}</h2>
        <p className="text-[13px] text-soft max-w-md">
          {t('channel.fetchError')}
        </p>
        <button
          onClick={() => goTo('home')}
          className="va-btn is-primary"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t('channel.backHome')}</span>
        </button>
      </div>
    );
  }

  const isSubscribed = subscriptions.some(s => s.id === channel.id || (channel.handle && s.handle === channel.handle));

  const handleSubscribeToggle = async () => {
    if (isSubscribing) return;
    setIsSubscribing(true);
    try {
      if (isSubscribed) {
        await unsubscribeChannel(channel.id);
      } else {
        await subscribeChannel(`https://www.youtube.com/channel/${channel.id}`);
      }
      // Silent refresh without unmounting UI
      await loadChannelData(true);
    } finally {
      setIsSubscribing(false);
    }
  };

  const resolvedBanner = bannerSrc(channel.id, channel.banner_url);

  const addToFeed = async (feedId: string) => {
    setShowFeeds(false);
    if (feedId === 'new') { goTo('feed', { feedId: 'new' }); return; }
    const feed = feeds.find((item) => item.id === feedId);
    if (!feed || feed.channels.some((item) => item.id === channel.id)) return;
    await saveFeed({ ...feed, channels: [...feed.channels, { id: channel.id, title: channel.title }] }, feed.id);
    await refreshFeeds();
  };
  const tabs = [
    ...(localOnly ? [] : [{ id: 'online' as const, label: t('channel.online', { count: detectedVideos.length }) }]),
    { id: 'downloaded' as const, label: t('channel.downloaded', { count: downloadedVideos.length }) },
    { id: 'about' as const, label: t('channel.about') },
  ];

  return (
    <div className="flex-1 w-full px-4 sm:px-6 lg:pl-4 lg:pr-8 pt-2 pb-10 space-y-6">
      {resolvedBanner && (
        <div className="w-full h-28 sm:h-44 lg:h-[210px] rounded-[20px] overflow-hidden bg-surface">
          <img src={resolvedBanner} alt="" className="w-full h-full object-cover" />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <ChannelAvatar channelId={channel.id} url={channel.avatar_url} title={channel.title} className="w-16 h-16 sm:w-[104px] sm:h-[104px] rounded-full" />
        <div className="flex-1 min-w-52">
          <h1 className="va-title !leading-tight">{channel.title}</h1>
          <p className="mt-1 text-sm text-soft">
            {[
              channel.handle && (channel.handle.startsWith('@') ? channel.handle : `@${channel.handle}`),
              channel.is_owner === 1 && t('channel.ours'),
              settings.hide_counts !== 'true' && channel.subscriber_count && formatSubscriberCount(channel.subscriber_count),
              t('channel.videoCount', { count: localOnly ? downloadedVideos.length : (channel.video_count || downloadedVideos.length) }),
            ].filter(Boolean).join(' · ')}
          </p>
          {channel.description && <div className="max-w-2xl text-sm text-soft"><ExpandableText text={channel.description} /></div>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!localOnly && (isSubscribed || channel.is_owner === 1) && !String(channel.id).startsWith('custom_') && (
            <AutoDownloadControl
              channelId={channel.auto_download_channel_id || channel.id}
              autoDownload={autoDownload ? 1 : 0}
              autoDownloadMode={autoDownloadMode}
              onUpdated={(next) => {
                setAutoDownload(next.auto_download === 1);
                setAutoDownloadMode(next.auto_download_mode === 'all' ? 'all' : 'future');
              }}
            />
          )}
          {/^UC/.test(channel.id) && (
            <>
              <button ref={feedButton} type="button" className="va-btn" aria-expanded={showFeeds} onClick={() => setShowFeeds((open) => !open)}><Plus className="w-[18px] h-[18px]" />{t('feeds.addTo')}</button>
              <AnchoredPopover open={showFeeds} onClose={() => setShowFeeds(false)} anchorRef={feedButton} align="end" className="w-64">
                {feeds.filter((feed) => feed.id !== AUTO_FEED).map((feed) => (
                  <button key={feed.id} type="button" className="va-menu-item" onClick={() => void addToFeed(feed.id)}>
                    <span className="flex-1 truncate">{feedTitle(feed, t)}</span>
                    {feed.channels.some((item) => item.id === channel.id) && <Check className="w-4 h-4" />}
                  </button>
                ))}
                <button type="button" className="va-menu-item" onClick={() => void addToFeed('new')}><Plus className="va-menu-icon" />{t('feeds.new')}</button>
              </AnchoredPopover>
            </>
          )}
          {!localOnly && (
            <button type="button" onClick={() => void handleSubscribeToggle()} disabled={isSubscribing} className={`va-btn ${isSubscribed ? '' : 'is-primary'}`} title={isSubscribed ? t('channel.unsubscribe') : undefined}>
              {isSubscribing ? <Loader2 className="w-4 h-4 animate-spin" /> : isSubscribed && <Check className="w-[18px] h-[18px]" />}
              {isSubscribed ? t('channel.subscribed') : t('channel.subscribe')}
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto no-scrollbar">
        {tabs.map((tab) => <button key={tab.id} type="button" aria-pressed={activeTab === tab.id} onClick={() => setActiveTab(tab.id)} className="va-chip">{tab.label}</button>)}
      </div>

      {/* Content for tabs */}
      {activeTab === 'downloaded' && (
        <>
          {downloadedVideos.length === 0 ? (
            <div className="py-16 text-center max-w-md mx-auto space-y-3 px-4">
              <div className="w-14 h-14 rounded-full bg-surface flex items-center justify-center text-soft mx-auto">
                <HardDrive className="w-7 h-7 text-mute" />
              </div>
              <h3 className="font-semibold text-sm text-white">{t('channel.emptyTitle')}</h3>
              <p className="text-[13px] text-soft pb-2">
                {localOnly ? t('channel.emptyBodyLocal') : t('channel.emptyBody')}
              </p>
              {!localOnly && (
              <button
                onClick={() => setActiveTab('online')}
                className="va-btn is-primary"
              >
                {t('channel.seeOnline')}
              </button>
              )}
            </div>
          ) : (
            <div className="va-grid">
              {downloadedVideos.map((v) => (
                <VideoCard key={v.id} video={v} onDelete={() => loadChannelData(true)} />
              ))}
            </div>
          )}
        </>
      )}

      {activeTab === 'online' && !localOnly && (
        <div className="space-y-8">
          {detectedVideos.length === 0 ? (
            <div className="py-16 text-center max-w-md mx-auto space-y-2 px-4">
              <Film className="w-10 h-10 text-mute mx-auto mb-2" />
              <h3 className="font-semibold text-sm text-white">{t('channel.noOnlineVideos')}</h3>
            </div>
          ) : (
            <>
              <div className="va-grid">
                {detectedVideos.map((v) => (
                  <VideoCard key={v.id} video={v} onDelete={() => loadChannelData(true)} />
                ))}
              </div>

              {/* Load More Button */}
              {hasMore && (
                <div className="flex flex-col items-center justify-center pt-4 pb-8 gap-2">
                  <button
                    onClick={handleLoadMore}
                    disabled={isLoadingMore}
                    className="flex items-center gap-2.5 px-6 py-3 rounded-full bg-raise hover:bg-hover text-white text-[13px] font-semibold transition cursor-pointer border border-white/5 active:scale-98"
                  >
                    {isLoadingMore ? (
                      <>
                        <Loader2 className="w-4 h-4 text-brand animate-spin" />
                        <span>{t('channel.loadingMore')}</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4" />
                        <span>{t('channel.loadMoreVideos')}</span>
                      </>
                    )}
                  </button>
                  <span className="text-xs text-mute">
                    {t('channel.shownOnline', { count: detectedVideos.length })}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'about' && (
        <div className="space-y-6 max-w-3xl text-[13px] text-ink pt-2">
          <div>
            <h3 className="font-bold text-white text-sm mb-2">{t('channel.description')}</h3>
            <p className="whitespace-pre-line leading-relaxed text-soft">
              {channel.description || t('channel.noDescription')}
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-soft pt-2">
            <div>
              <span className="font-bold text-white block mb-1">{t('channel.channelIdLabel')}</span>
              <span className="font-mono">{channel.id}</span>
            </div>
            {channel.last_scanned_at && (
              <div>
                <span className="font-bold text-white block mb-1">{t('channel.lastScan')}</span>
                <span>{channel.last_scanned_at}</span>
              </div>
            )}
            <div>
              <span className="font-bold text-white block mb-1">{t('channel.archivedLabel')}</span>
              <span>{t('channel.videoCount', { count: downloadedVideos.length })}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
