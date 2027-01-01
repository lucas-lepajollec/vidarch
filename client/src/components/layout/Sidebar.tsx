import React, { useEffect } from 'react';
import {
  CirclePlay, CloudDownload, FolderHeart, History, House, ListVideo, Menu, Plus, RefreshCw, Settings as SettingsIcon, TvMinimal,
} from 'lucide-react';
import type { NavigationState, PageRoute } from '../../types';
import { useDownloadQueue, useVidArch } from '../../context/VidArchContext';
import { useI18n } from '../../i18n/I18nProvider';
import { ownerDisplayTitle } from '../../utils/channelTitle';
import { feedTitle } from '../../utils/feeds';
import { navToPath } from '../../utils/routes';
import { ChannelAvatar } from '../common/ChannelAvatar';
import { FeedCover } from '../common/FeedCover';
import { VidArchLogo } from '../common/VidArchLogo';

type Icon = React.FC<{ className?: string }>;

interface ItemProps {
  to: NavigationState;
  active?: boolean;
  compact?: boolean;
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
  onGo?: () => void;
}

const Item: React.FC<ItemProps> = ({ to, active, compact, label, hint, children, onGo }) => {
  const { goTo } = useVidArch();
  return (
    <a
      href={navToPath(to)}
      title={compact ? label : undefined}
      aria-current={active ? 'page' : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        const { page, ...params } = to;
        goTo(page, params);
        onGo?.();
      }}
      className={`va-nav ${active ? 'is-active' : ''} ${compact ? 'justify-center !px-0' : ''}`}
    >
      {children}
      {compact ? <span className="sr-only">{label}</span> : <span className="flex-1 min-w-0 truncate">{label}</span>}
      {!compact && hint}
    </a>
  );
};

const Navigation: React.FC<{ compact?: boolean; onGo?: () => void }> = ({ compact, onGo }) => {
  const { nav, subscriptions, myChannel, feeds, localOnly, scanEnabled, isScanning, triggerScan } = useVidArch();
  const { activeTask } = useDownloadQueue();
  const { t } = useI18n();
  const size = compact ? 'w-6 h-6' : 'w-[22px] h-[22px]';
  const title = (text: string, action?: React.ReactNode) => (compact ? null : (
    <div className="flex items-center justify-between min-h-8 pl-3 pr-1 pb-1 text-sm font-semibold text-soft">{text}{action}</div>
  ));
  const page = (id: PageRoute, label: string, Glyph: Icon, hint?: React.ReactNode) => (
    <Item key={id} to={{ page: id }} active={nav.page === id && !nav.feedId && !nav.view} compact={compact} label={label} hint={hint} onGo={onGo}>
      <Glyph className={`${size} flex-shrink-0`} />
    </Item>
  );
  const channels = subscriptions.filter((channel) => channel.id !== myChannel?.id && !String(channel.id).startsWith('custom_')).slice(0, 30);

  return (
    <>
      <div className="space-y-0.5">
        {page('home', t('nav.home'), House)}
        {page('subscriptions', t('nav.subscriptions'), TvMinimal)}
        {page('downloads', t('nav.downloads'), CloudDownload, activeTask && !localOnly
          ? <span className="text-[13px] tabular-nums text-soft">{Math.round(activeTask.progress || 0)} %</span>
          : undefined)}
      </div>

      <div className="space-y-0.5">
        {title(t('nav.you'))}
        {page('mychannel', ownerDisplayTitle(myChannel?.title, t('mych.defaultTitle')), CirclePlay)}
        {page('library', t('nav.library'), FolderHeart)}
        {page('playlists', t('nav.playlists'), ListVideo)}
        {page('history', t('nav.history'), History)}
      </div>

      <div className="space-y-0.5">
        {title(t('feeds.mine'))}
        {feeds.map((feed) => (
          <Item key={feed.id} to={{ page: 'home', feedId: feed.id }} active={(nav.page === 'home' || nav.page === 'feed') && nav.feedId === feed.id} compact={compact} label={feedTitle(feed, t)} onGo={onGo}>
            <FeedCover feed={feed} className="w-7 h-7 rounded-[7px]" />
          </Item>
        ))}
        <Item to={{ page: 'feed', feedId: 'new' }} active={nav.page === 'feed' && nav.feedId === 'new'} compact={compact} label={t('feeds.new')} onGo={onGo}>
          <span className="w-7 h-7 flex-shrink-0 rounded-[7px] bg-raise flex items-center justify-center"><Plus className="w-4 h-4" /></span>
        </Item>
      </div>

      {channels.length > 0 && (
        <div className="space-y-0.5">
          {title(t('search.filterChannels'), !localOnly && scanEnabled ? (
            <button
              type="button"
              onClick={() => void triggerScan()}
              disabled={isScanning}
              aria-label={isScanning ? t('nav.scanning') : t('nav.scan')}
              title={isScanning ? t('nav.scanning') : t('nav.scan')}
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-raise hover:text-ink"
            >
              <RefreshCw className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
            </button>
          ) : undefined)}
          {channels.map((channel) => (
            <Item key={channel.id} to={{ page: 'channel', channelId: channel.id }} active={nav.page === 'channel' && nav.channelId === channel.id} compact={compact} label={channel.title} onGo={onGo}>
              <ChannelAvatar channelId={channel.id} url={channel.avatar_url} title={channel.title} className="w-7 h-7 rounded-full" />
            </Item>
          ))}
        </div>
      )}

      <div>{page('settings', t('nav.settings'), SettingsIcon)}</div>
    </>
  );
};

interface SidebarProps {
  isOpen: boolean;
  isOverlay?: boolean;
  onClose?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, isOverlay = false, onClose }) => {
  const { t } = useI18n();

  useEffect(() => {
    if (!isOverlay || !isOpen) return;
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.documentElement.style.overflow = previous;
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen, isOverlay, onClose]);

  if (isOverlay) {
    return (
      <div className={`fixed inset-0 z-[60] ${isOpen ? '' : 'pointer-events-none'}`} aria-hidden={!isOpen} inert={!isOpen}>
        <div onClick={onClose} className={`absolute inset-0 bg-black/70 transition-opacity duration-200 ${isOpen ? 'opacity-100' : 'opacity-0'}`} />
        <aside className={`relative w-72 max-w-[84vw] h-full bg-ground overflow-y-auto transition-transform duration-200 ease-out-smooth ${isOpen ? '' : '-translate-x-full'}`}>
          <div className="h-[72px] px-4 flex items-center gap-1">
            <button type="button" onClick={onClose} className="va-btn is-round is-quiet !text-ink" aria-label={t('nav.closeMenu')}><Menu className="w-[22px] h-[22px]" /></button>
            <VidArchLogo size="md" />
          </div>
          <nav aria-label={t('nav.menu')} className="px-4 pt-1 pb-8 space-y-5"><Navigation onGo={onClose} /></nav>
        </aside>
      </div>
    );
  }

  return (
    <nav
      aria-label={t('nav.menu')}
      className={`hidden lg:block fixed top-[72px] left-0 bottom-0 z-40 overflow-y-auto no-scrollbar pl-4 pr-3 pt-2 pb-6 ${isOpen ? 'w-64 space-y-5' : 'w-[84px] space-y-4'}`}
    >
      <Navigation compact={!isOpen} />
    </nav>
  );
};
