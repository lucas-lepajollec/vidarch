import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Plus, SlidersHorizontal } from 'lucide-react';
import type { HomeView, Video } from '../types';
import { MixPanel } from '../components/feeds/MixPanel';
import { VideoCard } from '../components/video/VideoCard';
import { navigation, useVidArch } from '../context/VidArchContext';
import { useI18n } from '../i18n/I18nProvider';
import { answerQuestion, feedTitle, nextVideos } from '../utils/feeds';

type Where = 'all' | 'online' | 'disk';
interface Snapshot { videos: Video[]; done: boolean; scroll: number }

const PAGE = 24;
/** Keeps the feed and its position while a video is open. */
const snapshots = new Map<string, Snapshot>();

async function loadPage(view: HomeView, feed: string, where: Where, shown: Video[]): Promise<{ videos: Video[]; done: boolean }> {
  if (view === 'foryou') return nextVideos(feed, shown.map((video) => video.id), PAGE);
  const path = view === 'following' ? `following?where=${where}&` : 'downloaded?';
  const res = await fetch(`/api/feeds/${path}offset=${shown.length}&limit=${PAGE}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const videos: Video[] = await res.json();
  return { videos, done: videos.length < PAGE };
}

const Skeletons: React.FC<{ count: number }> = ({ count }) => (
  <>
    {Array.from({ length: count }, (_, index) => (
      <div key={index} aria-hidden className="animate-pulse">
        <div className="aspect-video rounded-[14px] bg-surface" />
        <div className="mt-3 flex gap-3">
          <div className="w-[38px] h-[38px] rounded-full bg-surface" />
          <div className="flex-1 space-y-2"><div className="h-4 w-5/6 rounded bg-surface" /><div className="h-3.5 w-1/2 rounded bg-surface" /></div>
        </div>
      </div>
    ))}
  </>
);

export const Home: React.FC = () => {
  const { nav, goTo, localOnly, feeds, feedQuestion, refreshFeeds, dataVersion } = useVidArch();
  const { t } = useI18n();
  const view: HomeView = localOnly && nav.view === 'downloaded' ? 'foryou' : nav.view || 'foryou';
  const feed = nav.feedId && (feeds.length === 0 || feeds.some((item) => item.id === nav.feedId)) ? nav.feedId : 'mix';
  const [where, setWhere] = useState<Where>('all');
  const [panel, setPanel] = useState(false);
  const [asked, setAsked] = useState(false);
  const key = `${localOnly ? 'local' : 'online'}:${view}:${view === 'foryou' ? feed : where}`;

  const restored = useRef(navigation.wentBack ? snapshots.get(key) : undefined);
  const [videos, setVideos] = useState<Video[]>(restored.current?.videos || []);
  const [done, setDone] = useState(restored.current?.done || false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = useRef(0);
  const busy = useRef(false);
  const current = useRef<{ key: string; videos: Video[]; done: boolean }>({ key, videos, done });
  current.current = { key, videos, done };
  const sentinel = useRef<HTMLDivElement>(null);

  const load = useCallback(async (shown: Video[], reset: boolean) => {
    if (busy.current && !reset) return;
    const id = (run.current += 1);
    busy.current = true;
    setLoading(true);
    setFailed(false);
    try {
      const page = await loadPage(view, feed, where, shown);
      if (id !== run.current) return;
      const known = new Set(shown.map((video) => video.id));
      setVideos([...shown, ...page.videos.filter((video) => !known.has(video.id))]);
      setDone(page.done);
    } catch {
      if (id === run.current) setFailed(true);
    } finally {
      if (id === run.current) {
        busy.current = false;
        setLoading(false);
      }
    }
  }, [view, feed, where]);

  const reload = useCallback(() => {
    setVideos([]);
    setDone(false);
    void load([], true);
  }, [load]);

  useEffect(() => {
    if (restored.current) {
      restored.current = undefined;
      return;
    }
    reload();
  }, [reload, localOnly]);

  // Downloads and deletions change the two disk views, never the running recommendations.
  const version = useRef(dataVersion);
  useEffect(() => {
    if (version.current === dataVersion) return;
    version.current = dataVersion;
    if (view !== 'foryou') reload();
  }, [dataVersion, reload, view]);

  useLayoutEffect(() => {
    const saved = restored.current;
    if (saved) window.scrollTo({ top: saved.scroll });
    let scroll = saved?.scroll ?? window.scrollY;
    // Leaving the page also scrolls to the top: that last jump is not a position to remember.
    const onScroll = () => { if (window.location.pathname === '/') scroll = window.scrollY; };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      const { key: last, videos: list, done: ended } = current.current;
      snapshots.clear();
      snapshots.set(last, { videos: list, done: ended, scroll });
    };
  }, []);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || done || loading || failed) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) void load(current.current.videos, false);
    }, { rootMargin: '1200px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [done, failed, load, loading, videos.length]);

  const views = useMemo(() => [
    { id: 'foryou' as const, label: t('home.forYou') },
    { id: 'following' as const, label: t('home.following') },
    ...(localOnly ? [] : [{ id: 'downloaded' as const, label: t('home.downloaded') }]),
  ], [localOnly, t]);

  const answer = async (less: boolean) => {
    if (!feedQuestion) return;
    setAsked(true);
    await answerQuestion(feedQuestion.feed_id, less);
    await refreshFeeds();
    if (less) reload();
  };
  const question = !asked && view === 'foryou' && feed === 'mix' ? feedQuestion : null;
  const selected = feeds.find((item) => item.id === feed);

  return (
    <div className="flex-1 w-full px-4 sm:px-6 lg:pl-4 lg:pr-8 pt-2 pb-10 space-y-5">
      <h1 className="sr-only">{t('nav.home')}</h1>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div role="tablist" aria-label={t('nav.home')} className="flex gap-5 sm:gap-7 overflow-x-auto no-scrollbar">
          {views.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={view === item.id}
              onClick={() => goTo('home', { view: item.id === 'foryou' ? undefined : item.id })}
              className={`h-11 whitespace-nowrap text-xl sm:text-[1.875rem] font-semibold tracking-[-0.035em] transition-colors ${view === item.id ? 'text-ink' : 'text-[#7f8a97] hover:text-soft'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {view === 'foryou' && !localOnly && (
          <button type="button" aria-expanded={panel} onClick={() => setPanel((open) => !open)} className="va-btn !bg-surface hover:!bg-raise">
            <SlidersHorizontal className="w-[18px] h-[18px]" />{t('feeds.tune')}
          </button>
        )}
      </div>

      {view === 'foryou' && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
          <button type="button" aria-pressed={feed === 'mix'} onClick={() => goTo('home')} className="va-chip">{t('feeds.all')}</button>
          {feeds.map((item) => (
            <button key={item.id} type="button" aria-pressed={feed === item.id} onClick={() => goTo('home', { feedId: item.id })} className="va-chip">{feedTitle(item, t)}</button>
          ))}
          <button type="button" onClick={() => goTo('feed', { feedId: 'new' })} className="va-chip !bg-transparent !text-soft hover:!text-ink"><Plus className="w-4 h-4" />{t('feeds.new')}</button>
          {selected && !localOnly && <button type="button" onClick={() => goTo('feed', { feedId: selected.id })} className="va-chip !bg-transparent !text-soft hover:!text-ink">{t('feeds.edit')}</button>}
        </div>
      )}

      {view === 'following' && !localOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            {([['all', t('search.filterAll')], ['online', t('nav.modeOnline')], ['disk', t('home.downloaded')]] as Array<[Where, string]>).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={where === id} onClick={() => setWhere(id)} className="va-chip">{label}</button>
            ))}
          </div>
          <p className="text-sm text-soft">{t('home.followingHint')}</p>
        </div>
      )}
      {localOnly && <p className="text-sm text-soft">{t('home.localHint')}</p>}

      <div className="flex flex-col-reverse xl:flex-row items-start gap-7">
        <div className="flex-1 min-w-0 w-full">
          <div className="va-grid">
            {videos.map((video, index) => (
              <React.Fragment key={video.id}>
                {index === 5 && question && (
                  <section className="va-panel !rounded-[14px] p-6 min-h-[210px] flex flex-col justify-between gap-5">
                    <p className="text-[1.3rem] leading-tight font-semibold tracking-tight text-pretty">{t('feeds.question', { count: question.count, feed: feedTitle({ id: question.feed_id, title: question.title }, t) })}</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="va-btn is-primary" onClick={() => void answer(true)}>{t('feeds.questionLess')}</button>
                      <button type="button" className="va-btn" onClick={() => void answer(false)}>{t('feeds.questionKeep')}</button>
                    </div>
                  </section>
                )}
                <VideoCard video={video} showFileSize={localOnly || view === 'downloaded'} onDelete={view === 'foryou' ? undefined : reload} />
              </React.Fragment>
            ))}
            {loading && <Skeletons count={videos.length ? 3 : 9} />}
          </div>

          {!loading && !failed && videos.length === 0 && (
            <div className="max-w-lg py-16 space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight">{t(localOnly || view === 'downloaded' ? 'home.emptyDisk' : view === 'following' ? 'home.emptyFollowing' : 'home.emptyFeed')}</h2>
              <p className="text-soft">{t(localOnly || view === 'downloaded' ? 'home.emptyDiskHint' : view === 'following' ? 'home.emptyFollowingHint' : 'home.emptyFeedHint')}</p>
            </div>
          )}
          {failed && (
            <div role="alert" className="py-10 flex flex-wrap items-center gap-4">
              <p className="text-soft">{t('home.loadError')}</p>
              <button type="button" className="va-btn" onClick={() => void load(videos, videos.length === 0)}>{t('common.retry')}</button>
            </div>
          )}
          {done && videos.length > 0 && view === 'foryou' && !!selected?.daily_limit && <p className="pt-10 text-center text-soft">{t('feeds.dailyDone')}</p>}
          <div ref={sentinel} className="h-px" />
        </div>
        {panel && view === 'foryou' && !localOnly && <MixPanel onClose={() => setPanel(false)} onChange={reload} />}
      </div>
    </div>
  );
};
