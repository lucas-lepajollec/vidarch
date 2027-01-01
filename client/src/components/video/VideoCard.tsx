import React, { useRef, useState } from 'react';
import { CloudDownload, EllipsisVertical, ExternalLink, ListPlus, ThumbsDown, ThumbsUp, Trash2, UserX } from 'lucide-react';
import type { NavigationState, Video } from '../../types';
import { useVidArch } from '../../context/VidArchContext';
import { useI18n } from '../../i18n/I18nProvider';
import { formatFileSize, formatUploadDate, formatViews } from '../../utils/format';
import { feedTitle, reasonText, sendFeedback } from '../../utils/feeds';
import { navToPath } from '../../utils/routes';
import { AnchoredPopover } from '../common/AnchoredPopover';
import { ChannelAvatar } from '../common/ChannelAvatar';
import { MediaThumb } from '../common/MediaThumb';
import { AddToPlaylistModal } from '../playlist/AddToPlaylistModal';

interface VideoCardProps {
  video: Video;
  layout?: 'grid' | 'horizontal';
  onDelete?: () => void;
  showFileSize?: boolean;
  hideProgress?: boolean;
  hideMeta?: boolean;
}

export const VideoCard: React.FC<VideoCardProps> = ({
  video, layout = 'grid', onDelete, showFileSize = false, hideProgress = false, hideMeta = false,
}) => {
  const { goTo, openDownloadModal, localOnly, settings, feeds, notifyDataChanged } = useVidArch();
  const { t, locale } = useI18n();
  const [showMenu, setShowMenu] = useState(false);
  const [showPlaylists, setShowPlaylists] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<'more' | 'less' | 'channel' | null>(null);
  const menuRef = useRef<HTMLButtonElement>(null);

  const downloaded = video.is_downloaded === 1;
  const target: NavigationState = { page: 'watch', videoId: video.id, feedId: video.feed_id };
  const horizontal = layout === 'horizontal';
  const feed = feeds.find((item) => item.id === video.feed_id);
  const percent = !hideProgress && video.duration && video.watch_progress > 5
    ? Math.min(100, Math.round((video.watch_progress / video.duration) * 100)) : 0;

  const follow = (to: NavigationState) => (event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    const { page, ...params } = to;
    goTo(page, params);
  };

  const react = async (value: 'more' | 'less' | 'channel' | 'undo') => {
    setShowMenu(false);
    const previous = feedback;
    setFeedback(value === 'undo' ? null : value);
    try {
      await sendFeedback(video.id, value, video.feed_id);
    } catch {
      setFeedback(previous);
    }
  };

  const remove = async () => {
    if (!confirm(t('card.deleteConfirm', { title: video.title }))) return;
    setDeleting(true);
    try {
      await fetch(`/api/videos/${video.id}`, { method: 'DELETE' });
      onDelete?.();
      notifyDataChanged();
    } finally {
      setDeleting(false);
      setShowMenu(false);
    }
  };

  const meta = hideMeta ? [] : [
    settings.hide_counts !== 'true' && !showFileSize && video.view_count ? formatViews(video.view_count, locale) : '',
    !showFileSize && video.upload_date ? formatUploadDate(video.upload_date, locale) : '',
    showFileSize && downloaded ? [video.resolution, formatFileSize(video.file_size, locale)].filter(Boolean).join(', ') : '',
  ].filter(Boolean);
  const state = downloaded && !localOnly && !showFileSize ? t('card.onDisk') : '';

  if (feedback === 'less' || feedback === 'channel') {
    return (
      <div className="aspect-video va-panel !rounded-[14px] p-5 flex flex-col items-start justify-center gap-3">
        <p className="font-semibold">{feedback === 'channel' ? t('feeds.channelHidden') : t('feeds.lessDone')}</p>
        <button type="button" className="va-btn" onClick={() => void react('undo')}>{t('common.undo')}</button>
      </div>
    );
  }

  const menu = (
    <>
      <button
        ref={menuRef}
        type="button"
        onClick={() => setShowMenu((open) => !open)}
        aria-label={t('card.options')}
        aria-expanded={showMenu}
        className="w-9 h-9 -mt-1.5 -mr-2 flex-shrink-0 rounded-full flex items-center justify-center text-soft hover:bg-raise hover:text-ink transition-colors"
      >
        <EllipsisVertical className="w-5 h-5" />
      </button>
      <AnchoredPopover open={showMenu} onClose={() => setShowMenu(false)} anchorRef={menuRef} align="end" preferredSide="bottom" className="w-72">
        {video.reason && feed && (
          <>
            <div className="px-3 pt-2 pb-2.5">
              <p className="text-sm font-semibold">{t('feeds.whyTitle')}</p>
              <p className="mt-0.5 text-sm text-soft">{reasonText(video.reason, t)}</p>
              <p className="mt-0.5 text-[13px] text-mute">{t('feeds.from', { feed: feedTitle(feed, t) })}</p>
            </div>
            {!localOnly && (
              <>
                <button type="button" className="va-menu-item" onClick={() => void react('more')}><ThumbsUp className="va-menu-icon" />{t('feeds.more')}</button>
                <button type="button" className="va-menu-item" onClick={() => void react('less')}><ThumbsDown className="va-menu-icon" />{t('feeds.less')}</button>
                <button type="button" className="va-menu-item" onClick={() => void react('channel')}><UserX className="va-menu-icon" />{t('feeds.hideChannel')}</button>
              </>
            )}
            <div className="va-menu-sep" />
          </>
        )}
        <button type="button" className="va-menu-item" onClick={() => { setShowMenu(false); setShowPlaylists(true); }}>
          <ListPlus className="va-menu-icon" />{t('card.addToPlaylist')}
        </button>
        {downloaded ? (
          <button type="button" className="va-menu-item is-danger" disabled={deleting} onClick={() => void remove()}>
            <Trash2 className="va-menu-icon" />{deleting ? t('card.deleting') : t('card.delete')}
          </button>
        ) : !localOnly && (
          <button
            type="button"
            className="va-menu-item"
            onClick={() => {
              setShowMenu(false);
              openDownloadModal({
                videoId: video.id, url: `https://www.youtube.com/watch?v=${video.id}`, title: video.title, channelTitle: video.channel_title,
                channelId: video.channel_id, thumbnailUrl: video.thumbnail_url, durationString: video.duration_string,
              });
            }}
          >
            <CloudDownload className="va-menu-icon" />{t('card.download')}
          </button>
        )}
        {!localOnly && (
          <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noopener noreferrer" className="va-menu-item">
            <ExternalLink className="va-menu-icon" />{t('card.openYoutube')}
          </a>
        )}
      </AnchoredPopover>
      <AddToPlaylistModal open={showPlaylists} videoId={video.id} onClose={() => setShowPlaylists(false)} />
    </>
  );

  const thumb = (
    <a href={navToPath(target)} onClick={follow(target)} tabIndex={-1} aria-hidden className={`va-thumb ${horizontal ? 'w-36 sm:w-44 flex-shrink-0 !rounded-xl' : ''}`}>
      <MediaThumb video={video} alt="" className="w-full h-full object-cover" />
      {video.duration_string && <span className={`va-time ${percent ? '!bottom-3' : ''}`}>{video.duration_string}</span>}
      {percent > 0 && <span className="va-progress"><span style={{ width: `${percent}%` }} /></span>}
    </a>
  );

  const channel: NavigationState = { page: 'channel', channelId: video.channel_id };
  const text = (
    <div className="flex-1 min-w-0 space-y-0.5">
      <h3 className={`font-semibold tracking-[-0.012em] leading-snug text-pretty line-clamp-2 ${horizontal ? 'text-[15px]' : 'text-base'}`}>
        <a href={navToPath(target)} onClick={follow(target)} title={video.title}>{video.title}</a>
      </h3>
      {video.channel_title && (video.channel_id
        ? <a href={navToPath(channel)} onClick={follow(channel)} className="block w-fit max-w-full truncate text-sm text-soft hover:text-ink">{video.channel_title}</a>
        : <span className="block truncate text-sm text-soft">{video.channel_title}</span>)}
      <p className="text-sm text-mute">
        {feedback === 'more' ? <span className="text-ink font-medium">{t('feeds.moreDone')}</span> : [state, ...meta].filter(Boolean).join(' · ')}
      </p>
    </div>
  );

  if (horizontal) {
    return <article className="va-video-card flex gap-3.5">{thumb}{text}{menu}</article>;
  }
  return (
    <article className="va-video-card min-w-0">
      {thumb}
      <div className="mt-3 flex items-start gap-3">
        <a href={navToPath(channel)} onClick={follow(channel)} tabIndex={-1} aria-hidden className="flex-shrink-0">
          <ChannelAvatar channelId={video.channel_id} url={video.channel_avatar} title={video.channel_title} className="w-[38px] h-[38px] rounded-full" />
        </a>
        {text}
        {menu}
      </div>
    </article>
  );
};
