import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Loader2, Plus, Trash2, X } from 'lucide-react';
import type { FeedRecipe, Video } from '../types';
import { ChannelAvatar } from '../components/common/ChannelAvatar';
import { FeedCover } from '../components/common/FeedCover';
import { MediaThumb } from '../components/common/MediaThumb';
import { useVidArch } from '../context/VidArchContext';
import { useI18n } from '../i18n/I18nProvider';
import { AUTO_FEED, EMPTY_RECIPE, feedTitle, previewFeed, reasonText, saveFeed, sendFeedback } from '../utils/feeds';

type Preview = { kept: Video[]; rejected: Array<Video & { rejected: string }> };
const LEVELS = ['soft', 'normal', 'strict'] as const;
const MINUTES = [0, 3, 5, 10, 20, 40];
const DAILY = [0, 3, 5, 10, 20];

function readRecipe(text: string): FeedRecipe | null {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && typeof value.title === 'string' ? { ...EMPTY_RECIPE, ...value } : null;
  } catch {
    return null;
  }
}

export const FeedEditor: React.FC = () => {
  const { nav, goTo, feeds, refreshFeeds, subscriptions, localOnly } = useVidArch();
  const { t } = useI18n();
  const id = nav.feedId && nav.feedId !== 'new' ? nav.feedId : undefined;
  const auto = id === AUTO_FEED;
  const [recipe, setRecipe] = useState<FeedRecipe>(EMPTY_RECIPE);
  const [ready, setReady] = useState(!id);
  const [adding, setAdding] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const run = useRef(0);
  const set = <K extends keyof FeedRecipe>(key: K, value: FeedRecipe[K]) => setRecipe((previous) => ({ ...previous, [key]: value }));

  useEffect(() => {
    if (!id) return;
    fetch(`/api/feeds/${encodeURIComponent(id)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((feed) => { setRecipe({ ...EMPTY_RECIPE, ...feed }); setReady(true); })
      .catch(() => setError(t('feeds.loadError')));
  }, [id, t]);

  const { channels, videos, want, avoid, min_minutes: minMinutes, level } = recipe;
  const hasSource = channels.length > 0 || videos.length > 0 || want.trim().length > 1;
  const signature = JSON.stringify([channels, videos, want, avoid, minMinutes, level]);

  const refresh = useCallback(async () => {
    const current = (run.current += 1);
    const [nextChannels, nextVideos, nextWant, nextAvoid, nextMinutes, nextLevel] = JSON.parse(signature);
    setLoading(true);
    try {
      const result = await previewFeed({ ...EMPTY_RECIPE, channels: nextChannels, videos: nextVideos, want: nextWant, avoid: nextAvoid, min_minutes: nextMinutes, level: nextLevel });
      if (current === run.current) setPreview(result);
    } catch {
      if (current === run.current) setPreview({ kept: [], rejected: [] });
    } finally {
      if (current === run.current) setLoading(false);
    }
  }, [signature]);

  useEffect(() => {
    if (!ready || auto || localOnly || !hasSource) return;
    const timer = setTimeout(() => void refresh(), 900);
    return () => clearTimeout(timer);
  }, [auto, hasSource, localOnly, ready, refresh]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const feed = await saveFeed(recipe, id);
      await refreshFeeds();
      goTo('home', { feedId: feed.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.genericError'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!id || !confirm(t('feeds.deleteConfirm', { feed: recipe.title }))) return;
    await fetch(`/api/feeds/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await refreshFeeds();
    goTo('home');
  };

  const copy = async () => {
    const { title, goal, channels: list, videos: seeds, want: wanted, avoid: avoided, min_minutes, level: strictness, discovery, daily_limit } = recipe;
    await navigator.clipboard.writeText(JSON.stringify({ title, goal, channels: list, videos: seeds, want: wanted, avoid: avoided, min_minutes, level: strictness, discovery, daily_limit }, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const keep = (video: Video) => {
    if (!videos.includes(video.id)) set('videos', [...videos, video.id].slice(-20));
  };
  const drop = (video: Video) => {
    setPreview((previous) => previous && { ...previous, kept: previous.kept.filter((item) => item.id !== video.id) });
    void sendFeedback(video.id, 'less', id || '').catch(() => {});
  };

  const label = (text: string, hint?: string) => (
    <span className="block"><span className="block text-base font-semibold tracking-tight">{text}</span>{hint && <span className="block text-sm text-soft">{hint}</span>}</span>
  );
  const choices = subscriptions.filter((channel) => /^UC/.test(channel.id) && !channels.some((item) => item.id === channel.id));
  const cover = { cover_video_id: feeds.find((feed) => feed.id === id)?.cover_video_id || preview?.kept[0]?.id, videos };

  return (
    <div className="flex-1 w-full px-4 sm:px-6 lg:pl-4 lg:pr-8 pt-3 pb-16 flex flex-col xl:flex-row gap-10 xl:gap-14">
      <div className="w-full max-w-[520px] space-y-8">
        <div className="flex items-center gap-4">
          <FeedCover feed={cover} className="w-[72px] h-[72px] rounded-[18px]" />
          {auto
            ? <h1 className="va-title">{feedTitle({ id: AUTO_FEED, title: '' }, t)}</h1>
            : (
              <label className="flex-1 min-w-0">
                <span className="sr-only">{t('feeds.name')}</span>
                <input value={recipe.title} maxLength={60} autoFocus={!id} onChange={(event) => set('title', event.target.value)} placeholder={t('feeds.namePlaceholder')} className="w-full bg-transparent va-title sm:!text-4xl placeholder-mute !outline-none" />
              </label>
            )}
        </div>

        {auto ? <p className="text-soft">{t('feeds.autoHint')}</p> : (
          <>
            <label className="block space-y-3">
              {label(t('feeds.goal'), t('feeds.goalHint'))}
              <textarea
                rows={3}
                maxLength={600}
                value={recipe.goal}
                onChange={(event) => {
                  const shared = readRecipe(event.target.value);
                  if (shared) setRecipe({ ...shared, weight: recipe.weight });
                  else set('goal', event.target.value);
                }}
                placeholder={t('feeds.goalPlaceholder')}
                className="va-field resize-y"
              />
            </label>

            <div className="space-y-3">
              {label(t('feeds.sources'), t('feeds.sourcesHint'))}
              <ul className="space-y-2">
                {channels.map((channel) => (
                  <li key={channel.id} className="flex items-center gap-3">
                    <ChannelAvatar channelId={channel.id} title={channel.title} className="w-10 h-10 rounded-full" />
                    <span className="flex-1 min-w-0 truncate text-[15px] font-semibold">{channel.title}</span>
                    <button type="button" className="va-btn is-round is-quiet" aria-label={t('feeds.removeSource', { name: channel.title })} onClick={() => set('channels', channels.filter((item) => item.id !== channel.id))}><X className="w-[18px] h-[18px]" /></button>
                  </li>
                ))}
                {videos.length > 0 && (
                  <li className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-full bg-raise flex items-center justify-center text-sm font-semibold">{videos.length}</span>
                    <span className="flex-1 text-[15px] font-semibold">{t('feeds.sourceVideos', { count: videos.length })}</span>
                    <button type="button" className="va-btn is-round is-quiet" aria-label={t('common.clear')} onClick={() => set('videos', [])}><X className="w-[18px] h-[18px]" /></button>
                  </li>
                )}
              </ul>
              {adding && choices.length > 0 ? (
                <select
                  autoFocus
                  aria-label={t('feeds.addChannel')}
                  className="va-select w-full"
                  value=""
                  onBlur={() => setAdding(false)}
                  onChange={(event) => {
                    const channel = choices.find((item) => item.id === event.target.value);
                    if (channel) set('channels', [...channels, { id: channel.id, title: channel.title }]);
                    setAdding(false);
                  }}
                >
                  <option value="" disabled>{t('feeds.addChannel')}</option>
                  {choices.map((channel) => <option key={channel.id} value={channel.id}>{channel.title}</option>)}
                </select>
              ) : choices.length > 0 ? (
                <button type="button" className="va-btn" onClick={() => setAdding(true)}><Plus className="w-[18px] h-[18px]" />{t('feeds.addChannel')}</button>
              ) : channels.length === 0 && <p className="text-sm text-mute">{t('feeds.noChannel')}</p>}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block space-y-2.5">{label(t('feeds.want'))}<textarea rows={3} maxLength={400} value={want} onChange={(event) => set('want', event.target.value)} placeholder={t('feeds.wantPlaceholder')} className="va-field resize-y" /></label>
              <label className="block space-y-2.5">{label(t('feeds.avoid'))}<textarea rows={3} maxLength={400} value={avoid} onChange={(event) => set('avoid', event.target.value)} placeholder={t('feeds.avoidPlaceholder')} className="va-field resize-y" /></label>
            </div>

            <div className="space-y-3">
              {label(t('feeds.level'), t(`feeds.levelHint.${level}`))}
              <div className="flex gap-1.5">{LEVELS.map((item) => <button key={item} type="button" aria-pressed={level === item} onClick={() => set('level', item)} className="va-chip flex-1 justify-center !h-11 !rounded-xl">{t(`feeds.level.${item}`)}</button>)}</div>
            </div>

            <div className="flex items-center justify-between gap-6">
              {label(t('feeds.minLength'))}
              <select aria-label={t('feeds.minLength')} className="va-select" value={minMinutes} onChange={(event) => set('min_minutes', Number(event.target.value))}>
                {[...new Set([...MINUTES, minMinutes])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>{value ? t('feeds.minutes', { count: value }) : t('feeds.anyLength')}</option>)}
              </select>
            </div>
          </>
        )}

        <label className="block space-y-2.5">
          {label(t('feeds.discovery'), t('feeds.discoveryValue', { count: recipe.discovery }))}
          <input type="range" min={0} max={10} value={recipe.discovery} onChange={(event) => set('discovery', Number(event.target.value))} className="w-full h-5" />
        </label>

        <div className="flex items-center justify-between gap-6">
          {label(t('feeds.daily'), t('feeds.dailyHint'))}
          <select aria-label={t('feeds.daily')} className="va-select" value={recipe.daily_limit} onChange={(event) => set('daily_limit', Number(event.target.value))}>
            {[...new Set([...DAILY, recipe.daily_limit])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>{value ? t('feeds.perDay', { count: value }) : t('feeds.endless')}</option>)}
          </select>
        </div>

        {error && <p role="alert" className="text-sm text-[#ff9aa2]">{error}</p>}
        <div className="flex flex-wrap gap-2.5">
          <button type="button" className="va-btn is-primary !h-12 !px-6" disabled={saving || !ready || (!auto && (!recipe.title.trim() || !hasSource))} onClick={() => void save()}>
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}{t('common.save')}
          </button>
          {!auto && <button type="button" className="va-btn !h-12" onClick={() => void copy()}>{copied ? <Check className="w-[18px] h-[18px]" /> : <Copy className="w-[18px] h-[18px]" />}{copied ? t('common.copied') : t('feeds.copy')}</button>}
          {id && !auto && <button type="button" className="va-btn is-quiet !h-12" onClick={() => void remove()}><Trash2 className="w-[18px] h-[18px]" />{t('common.delete')}</button>}
        </div>
      </div>

      {!auto && (
        <section aria-label={t('feeds.preview')} className="flex-1 min-w-0 space-y-5">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight flex items-center gap-3">{t('feeds.preview')}{loading && <Loader2 className="w-5 h-5 animate-spin text-soft" />}</h2>
            <p className="text-sm text-soft">{localOnly ? t('feeds.previewLocal') : hasSource ? t('feeds.previewHint') : t('feeds.previewEmpty')}</p>
          </div>
          <div className={`space-y-4 transition-opacity ${loading ? 'opacity-50' : ''}`}>
            {preview?.kept.slice(0, 8).map((video) => (
              <article key={video.id} className="flex items-center gap-4">
                <span className="va-thumb w-32 sm:w-[168px] flex-shrink-0 !rounded-xl"><MediaThumb video={video} alt="" className="w-full h-full object-cover" />{video.duration_string && <span className="va-time">{video.duration_string}</span>}</span>
                <div className="flex-1 min-w-0 space-y-0.5">
                  <h3 className="text-[15px] leading-snug font-semibold line-clamp-2">{video.title}</h3>
                  <p className="text-[13px] text-soft truncate">{video.channel_title}</p>
                  <p className="text-[13px] text-mute line-clamp-2">{reasonText(video.reason, t)}</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-1.5">
                  <button type="button" aria-label={t('feeds.more')} title={t('feeds.more')} aria-pressed={videos.includes(video.id)} className={`va-btn is-round ${videos.includes(video.id) ? 'is-primary' : ''}`} onClick={() => keep(video)}><Check className="w-5 h-5" /></button>
                  <button type="button" aria-label={t('feeds.less')} title={t('feeds.less')} className="va-btn is-round" onClick={() => drop(video)}><X className="w-5 h-5" /></button>
                </div>
              </article>
            ))}
            {preview && !loading && preview.kept.length === 0 && hasSource && <p className="text-soft">{t('feeds.previewNone')}</p>}
          </div>
          {!!preview?.rejected.length && (
            <div className="va-panel p-5 space-y-3">
              <h3 className="font-semibold">{t('feeds.rejectedTitle')}</h3>
              <ul className="space-y-2.5">
                {preview.rejected.slice(0, 8).map((video) => (
                  <li key={video.id} className="flex items-baseline justify-between gap-5 text-sm"><span className="min-w-0 truncate text-soft">{video.title}</span><span className="flex-shrink-0 font-medium">{t(`feeds.reject.${video.rejected}`)}</span></li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
