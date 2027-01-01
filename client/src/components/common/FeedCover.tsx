import React from 'react';
import { Sparkles } from 'lucide-react';
import type { Feed } from '../../types';
import { MediaThumb } from './MediaThumb';

export const FeedCover: React.FC<{ feed: Pick<Feed, 'cover_video_id' | 'cover_url' | 'videos'>; className?: string }> = ({ feed, className = '' }) => {
  const id = feed.cover_video_id || feed.videos?.[0] || (feed.cover_url ? 'cover' : '');
  return (
    <span aria-hidden className={`block flex-shrink-0 overflow-hidden bg-raise ${className}`}>
      {id
        ? <MediaThumb video={{ id, thumbnail_url: feed.cover_url }} className="w-full h-full object-cover scale-[1.36]" />
        : <span className="w-full h-full flex items-center justify-center text-soft"><Sparkles className="w-1/2 h-1/2" /></span>}
    </span>
  );
};
