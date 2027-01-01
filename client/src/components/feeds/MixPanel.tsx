import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Pencil, X } from 'lucide-react';
import type { Feed } from '../../types';
import { useVidArch } from '../../context/VidArchContext';
import { useI18n } from '../../i18n/I18nProvider';
import { feedTitle, setWeight } from '../../utils/feeds';
import { FeedCover } from '../common/FeedCover';
import { RejectedDialog } from './RejectedDialog';

interface MixPanelProps {
  onClose: () => void;
  /** Called once the new mix is saved, so the page can rebuild the feed. */
  onChange: () => void;
}

export const MixPanel: React.FC<MixPanelProps> = ({ onClose, onChange }) => {
  const { feeds, refreshFeeds, settings, updateSettings, goTo } = useVidArch();
  const { t } = useI18n();
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [showRejected, setShowRejected] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const valueOf = (feed: Feed) => weights[feed.id] ?? feed.weight;
  const total = feeds.reduce((sum, feed) => sum + valueOf(feed), 0) || 1;
  const rejected = feeds.reduce((sum, feed) => sum + (feed.rejected || 0), 0);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const change = (feed: Feed, value: number) => {
    const next = { ...weights, [feed.id]: value };
    setWeights(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      await Promise.allSettled(Object.entries(next).map(([id, weight]) => setWeight(id, weight)));
      await refreshFeeds();
      setWeights({});
      onChange();
    }, 450);
  };

  const rule = async (key: string, value: boolean) => {
    await updateSettings({ [key]: value ? 'true' : 'false' });
    onChange();
  };

  const toggle = (key: string, label: string, hint: string, fallback: boolean) => (
    <label className="flex items-center justify-between gap-4 cursor-pointer">
      <span><span className="block text-sm font-medium">{label}</span><span className="block text-[13px] text-soft">{hint}</span></span>
      <input type="checkbox" role="switch" className="va-switch" checked={(settings[key] ?? String(fallback)) === 'true'} onChange={(event) => void rule(key, event.target.checked)} />
    </label>
  );

  return (
    <aside aria-label={t('feeds.mix')} className="va-panel w-full xl:w-[324px] flex-shrink-0 p-5 space-y-6 xl:sticky xl:top-[88px] xl:max-h-[calc(100dvh-104px)] xl:overflow-y-auto">
      <div className="flex items-center justify-between -mr-2 -mt-1">
        <h2 className="text-xl font-semibold tracking-tight">{t('feeds.mix')}</h2>
        <button type="button" onClick={onClose} aria-label={t('common.close')} className="va-btn is-round is-quiet"><X className="w-5 h-5" /></button>
      </div>

      <div className="space-y-4">
        {feeds.map((feed) => (
          <div key={feed.id} className="flex items-center gap-3">
            <FeedCover feed={feed} className="w-10 h-10 rounded-[10px]" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 text-sm font-medium">
                <label htmlFor={`mix-${feed.id}`} className="flex-1 min-w-0 truncate">{feedTitle(feed, t)}</label>
                <button type="button" onClick={() => goTo('feed', { feedId: feed.id })} aria-label={t('feeds.edit')} title={t('feeds.edit')} className="text-mute hover:text-ink"><Pencil className="w-3.5 h-3.5" /></button>
                <span className="w-10 text-right text-soft tabular-nums">{Math.round((valueOf(feed) / total) * 100)} %</span>
              </div>
              <input id={`mix-${feed.id}`} type="range" min={0} max={100} step={5} value={valueOf(feed)} onChange={(event) => change(feed, Number(event.target.value))} className="w-full h-5" />
            </div>
          </div>
        ))}
        {feeds.length < 2 && <p className="text-[13px] text-soft">{t('feeds.mixHint')}</p>}
      </div>

      <div className="space-y-4">
        {toggle('feed_no_shorts', t('feeds.noShorts'), t('feeds.noShortsHint'), true)}
        {toggle('feed_no_clickbait', t('feeds.noClickbait'), t('feeds.noClickbaitHint'), true)}
        {toggle('hide_counts', t('feeds.hideCounts'), t('feeds.hideCountsHint'), false)}
      </div>

      {rejected > 0 && (
        <button type="button" onClick={() => setShowRejected(true)} className="w-full min-h-11 flex items-center justify-between text-sm font-medium">
          {t('feeds.rejectedCount', { count: rejected })}
          <ChevronRight className="w-4 h-4 text-soft" />
        </button>
      )}
      {showRejected && <RejectedDialog feedId="mix" onClose={() => { setShowRejected(false); onChange(); }} />}
    </aside>
  );
};
