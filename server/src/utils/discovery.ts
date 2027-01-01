import { assertOnline } from './settings.js';
import { isYouTubeVideoId } from './youtube.js';

const INNERTUBE_URL = 'https://www.youtube.com/youtubei/v1';
const CLIENT = { clientName: 'WEB', clientVersion: '2.20260101.00.00', hl: 'en' };

export interface FoundVideo {
  id: string;
  title: string;
  channelId: string;
  channelTitle: string;
  channelAvatar: string;
  duration: number;
  uploadDate: string;
  viewCount: number;
  short: boolean;
}

function collect(node: any, key: string, out: any[] = [], depth = 0): any[] {
  if (!node || typeof node !== 'object' || depth > 40) return out;
  if (Array.isArray(node)) {
    for (const item of node) collect(item, key, out, depth + 1);
    return out;
  }
  for (const [name, value] of Object.entries(node)) {
    if (name === key) out.push(value);
    else collect(value, key, out, depth + 1);
  }
  return out;
}

export function parseClock(text: string): number {
  if (!/^\d+(:\d{2}){1,2}$/.test(text.trim())) return 0;
  return text.trim().split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

export function parseCount(text: string): number {
  const match = text.replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
  if (!match) return 0;
  const scale: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9 };
  return Math.round(Number(match[1]) * (scale[(match[2] || '').toUpperCase()] || 1)) || 0;
}

/** "3 weeks ago" → an approximate YYYYMMDD, the format stored for every video. */
export function parseAge(text: string, now = new Date()): string {
  const match = text.match(/(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i);
  if (!match) return '';
  const days: Record<string, number> = { second: 0, minute: 0, hour: 0, day: 1, week: 7, month: 30, year: 365 };
  const date = new Date(now.getTime() - Number(match[1]) * days[match[2].toLowerCase()] * 86400000);
  return date.toISOString().slice(0, 10).replace(/-/g, '');
}

function fromTexts(texts: string[]) {
  const views = texts.find((text) => /\bviews?\b/i.test(text)) || '';
  const age = texts.find((text) => /\bago\b/i.test(text)) || '';
  return { viewCount: parseCount(views), uploadDate: parseAge(age) };
}

function parseLockup(item: any): FoundVideo | null {
  if (!isYouTubeVideoId(item?.contentId) || !/VIDEO/.test(String(item.contentType || ''))) return null;
  const meta = item.metadata?.lockupMetadataViewModel;
  const title = String(meta?.title?.content || '').trim();
  if (!title) return null;
  const rows = collect(meta?.metadata, 'metadataParts').flat();
  const texts = rows.map((part: any) => String(part?.text?.content || '')).filter(Boolean);
  const badges = collect(item.contentImage, 'thumbnailBadgeViewModel').map((badge: any) => String(badge?.text || ''));
  const duration = badges.map(parseClock).find((value: number) => value > 0) || 0;
  const avatar = collect(meta?.image, 'sources').flat().map((source: any) => String(source?.url || '')).find(Boolean) || '';
  return {
    id: item.contentId,
    title,
    channelId: collect(meta, 'browseId').map(String).find((id) => id.startsWith('UC')) || '',
    channelTitle: texts[0] || '',
    channelAvatar: avatar,
    duration,
    ...fromTexts(texts),
    short: badges.some((text) => /^shorts$/i.test(text)),
  };
}

function runs(node: any): string {
  if (typeof node?.simpleText === 'string') return node.simpleText;
  return Array.isArray(node?.runs) ? node.runs.map((run: any) => run?.text || '').join('') : '';
}

function parseRenderer(item: any): FoundVideo | null {
  if (!isYouTubeVideoId(item?.videoId)) return null;
  const title = runs(item.title).trim();
  if (!title) return null;
  const owner = item.ownerText || item.longBylineText || item.shortBylineText;
  return {
    id: item.videoId,
    title,
    channelId: collect(owner, 'browseId').map(String).find((id) => id.startsWith('UC')) || '',
    channelTitle: runs(owner),
    channelAvatar: String(collect(item.channelThumbnailSupportedRenderers, 'url')[0] || ''),
    duration: parseClock(runs(item.lengthText)),
    ...fromTexts([runs(item.viewCountText), runs(item.publishedTimeText)]),
    short: JSON.stringify(item.navigationEndpoint || {}).includes('/shorts/'),
  };
}

export function parseVideos(json: unknown): FoundVideo[] {
  const found = new Map<string, FoundVideo>();
  const scope = (json as any)?.contents?.twoColumnWatchNextResults?.secondaryResults || json;
  for (const item of collect(scope, 'lockupViewModel')) {
    const video = parseLockup(item);
    if (video && !found.has(video.id)) found.set(video.id, video);
  }
  for (const key of ['videoRenderer', 'compactVideoRenderer']) {
    for (const item of collect(scope, key)) {
      const video = parseRenderer(item);
      if (video && !found.has(video.id)) found.set(video.id, video);
    }
  }
  return [...found.values()];
}

function decode(text: string): string {
  return text
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
}

export function parseChannelRss(xml: string, channelId: string): FoundVideo[] {
  return xml.split('<entry>').slice(1).flatMap((entry) => {
    const pick = (pattern: RegExp) => decode(entry.match(pattern)?.[1] || '').trim();
    const id = pick(/<yt:videoId>([^<]+)</);
    const title = pick(/<title>([^<]*)</);
    if (!isYouTubeVideoId(id) || !title) return [];
    return [{
      id,
      title,
      channelId,
      channelTitle: pick(/<name>([^<]*)</),
      channelAvatar: '',
      duration: 0,
      uploadDate: pick(/<published>(\d{4}-\d{2}-\d{2})/).replace(/-/g, ''),
      viewCount: Number(pick(/<media:statistics views="(\d+)"/)) || 0,
      short: /href="https:\/\/www\.youtube\.com\/shorts\//.test(entry),
    }];
  });
}

async function call(endpoint: 'next' | 'search', body: Record<string, unknown>): Promise<any> {
  assertOnline();
  const res = await fetch(`${INNERTUBE_URL}/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
    body: JSON.stringify({ context: { client: CLIENT }, ...body }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Discovery failed (${res.status})`);
  return res.json();
}

export async function relatedVideos(videoId: string, pages = 1): Promise<FoundVideo[]> {
  if (!isYouTubeVideoId(videoId)) return [];
  let json = await call('next', { videoId });
  const out = parseVideos(json);
  for (let page = 1; page < pages; page += 1) {
    const scope = json?.contents?.twoColumnWatchNextResults?.secondaryResults || json;
    const token = collect(scope, 'continuationCommand').map((item: any) => item?.token).filter(Boolean).pop();
    if (!token) break;
    json = await call('next', { continuation: token });
    out.push(...parseVideos(json));
  }
  return out;
}

export async function searchVideos(query: string): Promise<FoundVideo[]> {
  // "EgIQAQ==" asks for videos only.
  return parseVideos(await call('search', { query, params: 'EgIQAQ==' }));
}

export async function channelUploads(channelId: string): Promise<FoundVideo[]> {
  if (!/^UC[\w-]{22}$/.test(channelId)) return [];
  assertOnline();
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) return [];
  return parseChannelRss(await res.text(), channelId);
}
