import type { Feed, FeedReason, FeedRecipe, Video } from '../types';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export const AUTO_FEED = 'auto';

export const EMPTY_RECIPE: FeedRecipe = {
  title: '', goal: '', channels: [], videos: [], want: '', avoid: '', min_minutes: 0, level: 'normal', discovery: 2, daily_limit: 0, weight: 50,
};

/** The automatic feed has no stored name, so it follows the interface language. */
export function feedTitle(feed: Pick<Feed, 'id' | 'title'>, t: Translate): string {
  return feed.title || (feed.id === AUTO_FEED ? t('feeds.auto') : t('feeds.untitled'));
}

export function reasonText(reason: FeedReason | null | undefined, t: Translate): string {
  if (!reason) return '';
  if (reason.kind === 'near' && !reason.label) return t('feeds.why.neighbour');
  return t(`feeds.why.${reason.kind}`, { label: reason.label });
}

async function post(url: string, body: unknown, method = 'POST'): Promise<Response> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  return res;
}

export async function nextVideos(feed: string, seen: string[], limit = 24): Promise<{ videos: Video[]; done: boolean }> {
  return (await post('/api/feeds/next', { feed, seen, limit })).json();
}

export async function sendFeedback(videoId: string, value: 'more' | 'less' | 'channel' | 'undo', feedId = ''): Promise<void> {
  await post('/api/feeds/feedback', { videoId, value, feedId });
}

export async function setWeight(feedId: string, weight: number): Promise<void> {
  await post(`/api/feeds/${encodeURIComponent(feedId)}/weight`, { weight }, 'PUT');
}

export async function answerQuestion(feedId: string, less: boolean): Promise<void> {
  await post('/api/feeds/question', { feedId, less });
}

export async function saveFeed(recipe: FeedRecipe, id?: string): Promise<Feed> {
  return (await post(id ? `/api/feeds/${encodeURIComponent(id)}` : '/api/feeds', recipe, id ? 'PUT' : 'POST')).json();
}

export async function previewFeed(recipe: FeedRecipe): Promise<{ kept: Video[]; rejected: Array<Video & { rejected: string }> }> {
  return (await post('/api/feeds/preview', recipe)).json();
}
