import React, { useState } from 'react';
import { Loader2, RefreshCw, TvMinimal, X } from 'lucide-react';
import type { Channel } from '../types';
import { AutoDownloadControl } from '../components/channel/AutoDownloadControl';
import { ChannelAvatar } from '../components/common/ChannelAvatar';
import { useVidArch } from '../context/VidArchContext';
import { useI18n } from '../i18n/I18nProvider';
import { navToPath } from '../utils/routes';

const QUALITIES = ['720p', '1080p', '1440p', '2160p'];

const Row: React.FC<{ channel: Channel }> = ({ channel }) => {
  const { goTo, localOnly, refreshSubscriptions, unsubscribeChannel } = useVidArch();
  const { t } = useI18n();
  const [quality, setQuality] = useState(channel.max_resolution || '1080p');
  const downloaded = channel.downloaded_count || 0;
  const waiting = Math.max(0, (channel.total_detected_videos || 0) - downloaded);

  const changeQuality = async (value: string) => {
    const previous = quality;
    setQuality(value);
    const res = await fetch(`/api/channels/${encodeURIComponent(channel.id)}/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ max_resolution: value }),
    }).catch(() => null);
    if (!res?.ok) setQuality(previous);
    else void refreshSubscriptions();
  };

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <a
        href={navToPath({ page: 'channel', channelId: channel.id })}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
          event.preventDefault();
          goTo('channel', { channelId: channel.id });
        }}
        className="flex-1 basis-64 min-w-0 flex items-center gap-4"
      >
        <ChannelAvatar channelId={channel.id} url={channel.avatar_url} title={channel.title} className="w-14 h-14 sm:w-16 sm:h-16 rounded-full" />
        <span className="min-w-0">
          <span className="block truncate text-[17px] font-semibold tracking-tight">{channel.title}</span>
          <span className="block truncate text-sm text-soft">
            {[t('subs.onDisk', { count: downloaded }), !localOnly && waiting > 0 && t('subs.online', { count: waiting })].filter(Boolean).join(' · ')}
          </span>
        </span>
      </a>
      <div className="flex items-center gap-2">
        {!localOnly && (
          <>
            <AutoDownloadControl channelId={channel.id} autoDownload={channel.auto_download} autoDownloadMode={channel.auto_download_mode} onUpdated={() => void refreshSubscriptions()} />
            <select aria-label={t('subs.quality', { name: channel.title })} className="va-select" value={quality} onChange={(event) => void changeQuality(event.target.value)}>
              {[...new Set([...QUALITIES, quality])].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </>
        )}
        <button
          type="button"
          className="va-btn is-round is-quiet"
          aria-label={`${t('channel.unsubscribe')}: ${channel.title}`}
          title={t('channel.unsubscribe')}
          onClick={() => { if (confirm(t('subs.unsubscribeConfirm', { name: channel.title }))) void unsubscribeChannel(channel.id); }}
        >
          <X className="w-5 h-5" />
        </button>
      </div>
    </li>
  );
};

export const Subscriptions: React.FC = () => {
  const { subscriptions, myChannel, goTo, localOnly, scanEnabled, isScanning, triggerScan } = useVidArch();
  const { t } = useI18n();
  const channels = subscriptions.filter((channel) => channel.id !== myChannel?.id && !String(channel.id).startsWith('custom_'));

  return (
    <div className="flex-1 w-full px-4 sm:px-6 lg:pl-4 lg:pr-8 pt-2 pb-10 space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="va-title">{t('subs.title')}</h1>
          <p className="text-sm text-soft">{t('subs.count', { count: channels.length })}</p>
        </div>
        {localOnly
          ? <p className="text-sm text-soft">{t('subs.pausedLocal')}</p>
          : scanEnabled && (
            <button type="button" className="va-btn" disabled={isScanning} onClick={() => void triggerScan()}>
              {isScanning ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <RefreshCw className="w-[18px] h-[18px]" />}
              {isScanning ? t('header.scanning') : t('header.scan')}
            </button>
          )}
      </div>

      {channels.length > 0 ? (
        <ul className="space-y-5">{channels.map((channel) => <Row key={channel.id} channel={channel} />)}</ul>
      ) : (
        <div className="max-w-lg py-12 space-y-3">
          <TvMinimal className="w-9 h-9 text-soft" strokeWidth={1.75} />
          <h2 className="text-2xl font-semibold tracking-tight">{t('subs.emptyTitle')}</h2>
          <p className="text-soft">{t('subs.emptyBody')}</p>
        </div>
      )}

      {channels.length > 0 && (
        <button type="button" className="va-btn" onClick={() => goTo('home', { view: 'following' })}>{t('subs.seeVideos')}</button>
      )}
    </div>
  );
};
