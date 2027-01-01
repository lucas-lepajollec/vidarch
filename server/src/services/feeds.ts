import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { getSetting, isLocalOnly } from '../utils/settings.js';
import { isYouTubeVideoId } from '../utils/youtube.js';
import { applyVideoLocales } from '../utils/contentLocale.js';
import { hydrateOriginalVideos } from '../utils/innertube.js';
import { channelUploads, relatedVideos, searchVideos, type FoundVideo } from '../utils/discovery.js';
import { interleave, judge, matchesTerm, splitTerms, spreadChannels, type FeedLevel, type FeedRules, type ReasonKind, type RejectReason } from '../utils/feedRules.js';
import { formatDuration } from './ytdlp.js';

/** Built from what the viewer watches, likes and follows. It always exists and cannot be deleted. */
export const AUTO_FEED = 'auto';
const STALE_HOURS = 6;
const MAX_ITEMS = 700;

export interface FeedInput {
  title: string;
  goal: string;
  channels: Array<{ id: string; title: string }>;
  videos: string[];
  want: string;
  avoid: string;
  min_minutes: number;
  level: FeedLevel;
  discovery: number;
  daily_limit: number;
  weight: number;
}

export interface Feed extends FeedInput {
  id: string;
  refreshed_at: string | null;
}

interface Reason { kind: ReasonKind; label: string }
interface Judged extends FoundVideo { score: number; reason: Reason; rejected: RejectReason | null }

function list<T>(raw: unknown): T[] {
  try {
    const value = JSON.parse(String(raw || '[]'));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function readFeed(row: any): Feed {
  return { ...row, channels: list(row.channels), videos: list(row.videos) };
}

export function cleanFeedInput(body: any): FeedInput {
  const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
  const number = (value: unknown, min: number, max: number, fallback: number) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };
  return {
    title: text(body?.title, 60),
    goal: text(body?.goal, 600),
    channels: (Array.isArray(body?.channels) ? body.channels : [])
      .map((item: any) => ({ id: text(item?.id, 64), title: text(item?.title, 120) }))
      .filter((item: { id: string }) => /^UC[\w-]{22}$/.test(item.id))
      .slice(0, 20),
    videos: (Array.isArray(body?.videos) ? body.videos : []).map(String).filter(isYouTubeVideoId).slice(0, 20),
    want: text(body?.want, 400),
    avoid: text(body?.avoid, 400),
    min_minutes: number(body?.min_minutes, 0, 180, 0),
    level: ['soft', 'normal', 'strict'].includes(body?.level) ? body.level : 'normal',
    discovery: number(body?.discovery, 0, 10, 2),
    daily_limit: number(body?.daily_limit, 0, 50, 0),
    weight: number(body?.weight, 0, 100, 50),
  };
}

export function getFeed(id: string): Feed | null {
  const row = db.prepare('SELECT * FROM feeds WHERE id = ?').get(id);
  return row ? readFeed(row) : null;
}

export function listFeeds() {
  const rows = db.prepare(`SELECT * FROM feeds ORDER BY CASE WHEN id = '${AUTO_FEED}' THEN 0 ELSE 1 END, created_at`).all() as any[];
  const cover = db.prepare(`
    SELECT video_id FROM feed_items WHERE feed_id = ? AND rejected IS NULL ORDER BY score DESC LIMIT 1
  `);
  const counts = db.prepare(`
    SELECT SUM(rejected IS NULL) AS kept, SUM(rejected IS NOT NULL) AS rejected FROM feed_items WHERE feed_id = ?
  `);
  return rows.map((row) => {
    const count = counts.get(row.id) as { kept: number | null; rejected: number | null };
    return {
      ...readFeed(row),
      cover_video_id: (cover.get(row.id) as { video_id: string } | undefined)?.video_id || null,
      kept: count.kept || 0,
      rejected: count.rejected || 0,
    };
  });
}

export function saveFeed(input: FeedInput, id: string = uuidv4()): Feed {
  const previous = getFeed(id);
  db.prepare(`
    INSERT INTO feeds (id, title, goal, channels, videos, want, avoid, min_minutes, level, discovery, daily_limit, weight)
    VALUES (@id, @title, @goal, @channels, @videos, @want, @avoid, @min_minutes, @level, @discovery, @daily_limit, @weight)
    ON CONFLICT(id) DO UPDATE SET title = @title, goal = @goal, channels = @channels, videos = @videos, want = @want,
      avoid = @avoid, min_minutes = @min_minutes, level = @level, discovery = @discovery,
      daily_limit = @daily_limit, weight = @weight, updated_at = datetime('now')
  `).run({ ...input, id, channels: JSON.stringify(input.channels), videos: JSON.stringify(input.videos) });
  const recipe = (feed: FeedInput) => JSON.stringify([feed.channels, feed.videos, feed.want, feed.avoid, feed.min_minutes, feed.level]);
  if (!previous || recipe(previous) !== recipe(input)) {
    db.prepare('DELETE FROM feed_items WHERE feed_id = ?').run(id);
    db.prepare('UPDATE feeds SET refreshed_at = NULL WHERE id = ?').run(id);
  }
  return getFeed(id) as Feed;
}

export function setFeedWeight(id: string, weight: number): boolean {
  return db.prepare('UPDATE feeds SET weight = ? WHERE id = ?').run(Math.max(0, Math.min(100, Math.round(weight) || 0)), id).changes > 0;
}

export function deleteFeed(id: string): boolean {
  if (id === AUTO_FEED) return false;
  db.prepare('DELETE FROM feed_items WHERE feed_id = ?').run(id);
  return db.prepare('DELETE FROM feeds WHERE id = ?').run(id).changes > 0;
}

function rulesOf(feed: FeedInput): FeedRules {
  return {
    want: splitTerms(feed.want),
    avoid: splitTerms(feed.avoid),
    minMinutes: feed.min_minutes,
    level: feed.level,
    noShorts: getSetting('feed_no_shorts', 'true') !== 'false',
    noClickbait: getSetting('feed_no_clickbait', 'true') !== 'false',
    hasSources: feed.channels.length + feed.videos.length > 0,
  };
}

function ageInDays(date: string): number | null {
  const match = date.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) return null;
  return Math.max(0, (Date.now() - Date.UTC(+match[1], +match[2] - 1, +match[3])) / 86400000);
}

function fromCatalog(row: any): FoundVideo {
  return {
    id: row.id, title: row.title, channelId: row.channel_id || '', channelTitle: row.channel_title || '', channelAvatar: '',
    duration: row.duration || 0, uploadDate: row.upload_date || '', viewCount: row.view_count || 0, short: false,
  };
}

let uploadsCheckedAt = 0;

/**
 * Channel listings carry no dates. The public channel feeds do, so they order "My channels" and feed the automatic feed.
 * Missing videos are left to the scanner, which decides on automatic downloads when it first sees them.
 */
export async function followedUploads(force = false): Promise<FoundVideo[]> {
  if (isLocalOnly() || (!force && Date.now() - uploadsCheckedAt < 20 * 60000)) return [];
  uploadsCheckedAt = Date.now();
  const channels = db.prepare(`SELECT channel_id AS id FROM subscriptions WHERE channel_id LIKE 'UC%' LIMIT 150`).all() as Array<{ id: string }>;
  const uploads = (await settle(channels.map((channel) => () => channelUploads(channel.id)), 8)).flat();
  const date = db.prepare(`UPDATE videos SET upload_date = ? WHERE id = ? AND IFNULL(upload_date, '') = ''`);
  db.transaction(() => { for (const video of uploads) if (video.uploadDate) date.run(video.uploadDate, video.id); })();
  return uploads;
}

interface Seed { id: string; label: string }

async function seedsOf(feed: FeedInput, auto: boolean): Promise<{ followed: FoundVideo[]; seeds: Seed[] }> {
  const title = db.prepare('SELECT title FROM videos WHERE id = ?');
  const seeds: Seed[] = feed.videos.map((id) => ({ id, label: (title.get(id) as { title: string } | undefined)?.title || '' }));
  if (!auto) return { followed: [], seeds };
  const taste = db.prepare(`
    SELECT id, title FROM videos
    WHERE length(id) = 11 AND (liked = 1 OR is_watched = 1 OR IFNULL(watch_progress, 0) > 60)
    ORDER BY liked DESC, last_watched_at DESC LIMIT 10
  `).all() as Array<{ id: string; title: string }>;
  seeds.push(...taste.map((row) => ({ id: row.id, label: row.title })));
  if (seeds.length < 4) {
    const recent = db.prepare(`
      SELECT id, title FROM videos WHERE length(id) = 11 AND is_downloaded = 1 ORDER BY downloaded_at DESC LIMIT 6
    `).all() as Array<{ id: string; title: string }>;
    seeds.push(...recent.map((row) => ({ id: row.id, label: row.title })));
  }
  const followed = (db.prepare(`
    SELECT v.* FROM videos v JOIN subscriptions s ON s.channel_id = v.channel_id
    WHERE v.upload_date != '' ORDER BY v.upload_date DESC LIMIT 60
  `).all() as any[]).map(fromCatalog);
  const uploads = await followedUploads(true);
  followed.push(...uploads);
  if (seeds.length < 4) seeds.push(...uploads.filter((video) => !video.short).slice(0, 4).map((video) => ({ id: video.id, label: video.title })));
  return { followed, seeds };
}

async function settle<T>(jobs: Array<() => Promise<T>>, size = 4): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < jobs.length; i += size) {
    const results = await Promise.allSettled(jobs.slice(i, i + size).map((job) => job()));
    for (const result of results) {
      if (result.status === 'fulfilled') out.push(result.value);
      else console.warn('Feed source skipped:', result.reason?.message || result.reason);
    }
  }
  return out;
}

/** Collects candidates around the recipe, then keeps or rejects each one with a reason. */
async function gather(feed: FeedInput, options: { auto?: boolean; extraSeeds?: Seed[]; pages?: number } = {}): Promise<Judged[]> {
  const found = new Map<string, { video: FoundVideo; near: Map<string, string>; channel: boolean; topic: string; followed: boolean }>();
  const add = (video: FoundVideo) => {
    const entry = found.get(video.id);
    if (!entry) {
      const fresh = { video: { ...video }, near: new Map<string, string>(), channel: false, topic: '', followed: false };
      found.set(video.id, fresh);
      return fresh;
    }
    for (const key of ['channelId', 'channelTitle', 'channelAvatar', 'uploadDate'] as const) entry.video[key] ||= video[key];
    entry.video.duration ||= video.duration;
    entry.video.viewCount ||= video.viewCount;
    entry.video.short ||= video.short;
    return entry;
  };

  const extending = !!options.extraSeeds;
  const base = extending ? { followed: [], seeds: options.extraSeeds as Seed[] } : await seedsOf(feed, !!options.auto);
  for (const video of base.followed) add(video).followed = true;

  const seeds = [...base.seeds];
  if (!extending) {
    const uploads = await settle(feed.channels.map((channel) => async () => ({ channel, videos: await channelUploads(channel.id) })));
    for (const { channel, videos } of uploads) {
      for (const video of videos) add(video).channel = true;
      seeds.push(...videos.filter((video) => !video.short).slice(0, 2).map((video) => ({ id: video.id, label: channel.title || video.channelTitle })));
    }
    const searches = await settle(splitTerms(feed.want).slice(0, 5).map((term) => async () => ({ term, videos: await searchVideos(term) })));
    for (const { term, videos } of searches) {
      for (const video of videos) {
        const entry = add(video);
        if (!entry.topic || (term.includes(' ') && !entry.topic.includes(' '))) entry.topic = term;
      }
    }
  }

  const unique = [...new Map(seeds.map((seed) => [seed.id, seed])).values()].slice(0, 12);
  const near = await settle(unique.map((seed) => async () => ({ seed, videos: await relatedVideos(seed.id, options.pages ?? 2) })));
  for (const { seed, videos } of near) for (const video of videos) if (video.id !== seed.id) add(video).near.set(seed.id, seed.label);

  const subscribed = new Set((db.prepare('SELECT channel_id FROM subscriptions').all() as Array<{ channel_id: string }>).map((row) => row.channel_id));
  const chosen = new Set(feed.channels.map((channel) => channel.id));
  const taste = new Map<string, number>();
  for (const row of db.prepare(`SELECT channel_id, COUNT(*) AS n FROM videos WHERE liked = 1 GROUP BY channel_id`).all() as any[]) taste.set(row.channel_id, Math.min(2, row.n));
  for (const row of db.prepare(`SELECT channel_id, value, COUNT(*) AS n FROM feed_feedback GROUP BY channel_id, value`).all() as any[]) {
    const sign = row.value === 'more' ? 1 : row.value === 'less' ? -1 : 0;
    taste.set(row.channel_id, (taste.get(row.channel_id) || 0) + sign * row.n);
  }
  const blocked = new Set((db.prepare(`SELECT channel_id FROM feed_feedback WHERE value = 'channel'`).all() as any[]).map((row) => row.channel_id));
  const hidden = new Set((db.prepare(`
    SELECT video_id AS id FROM feed_feedback WHERE value = 'less'
    UNION SELECT id FROM videos WHERE is_watched = 1 OR (duration > 0 AND watch_progress > duration * 0.85)
  `).all() as any[]).map((row) => row.id));

  const rules = rulesOf(feed);
  const out: Judged[] = [];
  for (const entry of found.values()) {
    const { video } = entry;
    if (hidden.has(video.id) || (video.channelId && blocked.has(video.channelId))) continue;
    const verdict = judge({
      title: video.title,
      channelTitle: video.channelTitle,
      duration: video.duration,
      short: video.short,
      near: entry.near.size,
      seedChannel: entry.channel || entry.followed || chosen.has(video.channelId),
      topic: entry.topic ? (entry.topic.includes(' ') ? 'phrase' : 'word') : null,
      subscribed: subscribed.has(video.channelId),
      channelTaste: taste.get(video.channelId) || 0,
      ageDays: ageInDays(video.uploadDate),
      timesShown: 0,
    }, rules);
    const reason: Reason = entry.channel || chosen.has(video.channelId) ? { kind: 'channel', label: video.channelTitle }
      : entry.topic ? { kind: 'topic', label: entry.topic }
      : entry.followed || subscribed.has(video.channelId) ? { kind: 'followed', label: video.channelTitle }
      : { kind: 'near', label: [...entry.near.values()].find(Boolean) || '' };
    out.push({ ...video, ...verdict, reason });
  }
  return out.sort((a, b) => b.score - a.score);
}

function store(feedId: string, items: Judged[]) {
  const insert = db.prepare(`
    INSERT INTO feed_items (feed_id, video_id, channel_id, channel_title, channel_avatar, title, duration, upload_date, view_count, score, reason, rejected)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(feed_id, video_id) DO UPDATE SET
      score = MAX(excluded.score, feed_items.score),
      rejected = CASE WHEN feed_items.rejected IS NULL THEN NULL ELSE excluded.rejected END,
      reason = excluded.reason,
      duration = CASE WHEN excluded.duration > 0 THEN excluded.duration ELSE feed_items.duration END
  `);
  db.transaction(() => {
    for (const item of items) {
      insert.run(feedId, item.id, item.channelId, item.channelTitle, item.channelAvatar, item.title, item.duration, item.uploadDate, item.viewCount, item.score, JSON.stringify(item.reason), item.rejected);
    }
  })();
}

const running = new Map<string, Promise<void>>();

function once(key: string, work: () => Promise<void>): Promise<void> {
  const current = running.get(key);
  if (current) return current;
  const job = work().finally(() => running.delete(key));
  running.set(key, job);
  return job;
}

export function refreshFeed(id: string): Promise<void> {
  return once(id, async () => {
    const feed = getFeed(id);
    if (!feed || isLocalOnly()) return;
    const items = await gather(feed, { auto: id === AUTO_FEED });
    if (!items.length) return;
    db.prepare(`DELETE FROM feed_items WHERE feed_id = ? AND datetime(created_at) < datetime('now', '-5 days')`).run(id);
    store(id, items);
    db.prepare(`UPDATE feeds SET refreshed_at = datetime('now') WHERE id = ?`).run(id);
  });
}

/** Keeps the scroll going: the best videos not explored yet become the next starting points. */
function extendFeed(id: string): Promise<void> {
  return once(`${id}:more`, async () => {
    const feed = getFeed(id);
    const size = (db.prepare('SELECT COUNT(*) AS n FROM feed_items WHERE feed_id = ?').get(id) as { n: number }).n;
    if (!feed || isLocalOnly() || size >= MAX_ITEMS) return;
    const seeds = db.prepare(`
      SELECT video_id AS id, title AS label FROM feed_items
      WHERE feed_id = ? AND rejected IS NULL AND expanded = 0 ORDER BY score DESC LIMIT 6
    `).all(id) as Seed[];
    if (!seeds.length) return;
    const mark = db.prepare('UPDATE feed_items SET expanded = 1 WHERE feed_id = ? AND video_id = ?');
    for (const seed of seeds) mark.run(id, seed.id);
    store(id, await gather(feed, { extraSeeds: seeds, pages: 1 }));
  });
}

function isStale(feed: Feed): boolean {
  if (!feed.refreshed_at) return true;
  return Date.now() - Date.parse(`${feed.refreshed_at.replace(' ', 'T')}Z`) > STALE_HOURS * 3600000;
}

const CARD = `
  i.video_id AS id, i.feed_id, i.reason, i.score, i.shown,
  COALESCE(NULLIF(v.channel_id, ''), i.channel_id) AS channel_id,
  COALESCE(NULLIF(i.channel_title, ''), v.channel_title) AS channel_title,
  COALESCE(NULLIF(c.avatar_url, ''), i.channel_avatar) AS channel_avatar,
  COALESCE(NULLIF(v.title, ''), i.title) AS title,
  CASE WHEN i.duration > 0 THEN i.duration ELSE IFNULL(v.duration, 0) END AS duration,
  COALESCE(NULLIF(i.upload_date, ''), v.upload_date) AS upload_date,
  MAX(i.view_count, IFNULL(v.view_count, 0)) AS view_count,
  IFNULL(v.is_downloaded, 0) AS is_downloaded, v.local_thumbnail_path, v.file_size, v.resolution,
  IFNULL(v.watch_progress, 0) AS watch_progress, IFNULL(v.is_watched, 0) AS is_watched, IFNULL(v.liked, 0) AS liked`;

function toCard(row: any) {
  let reason: Reason | null = null;
  try { reason = row.reason ? JSON.parse(row.reason) : null; } catch { /* keep null */ }
  return { ...row, reason, duration_string: row.duration ? formatDuration(row.duration) : '' };
}

function onlineItems(feed: Feed, seen: Set<string>, limit: number) {
  if (feed.daily_limit > 0) {
    const today = new Date().toISOString().slice(0, 10);
    const picked = (db.prepare('SELECT COUNT(*) AS n FROM feed_items WHERE feed_id = ? AND picked_on = ?').get(feed.id, today) as { n: number }).n;
    if (picked < feed.daily_limit) {
      db.prepare(`
        UPDATE feed_items SET picked_on = ? WHERE feed_id = ? AND video_id IN (
          SELECT video_id FROM feed_items WHERE feed_id = ? AND rejected IS NULL AND picked_on IS NULL ORDER BY score DESC LIMIT ?
        )
      `).run(today, feed.id, feed.id, feed.daily_limit - picked);
    }
  }
  const daily = feed.daily_limit > 0 ? `AND i.picked_on = date('now')` : '';
  const rows = (db.prepare(`
    SELECT ${CARD}, CASE WHEN s.channel_id IS NOT NULL OR EXISTS (
      SELECT 1 FROM videos k WHERE k.channel_id = i.channel_id AND (k.liked = 1 OR k.is_downloaded = 1 OR k.is_watched = 1)
    ) THEN 1 ELSE 0 END AS known
    FROM feed_items i
    LEFT JOIN videos v ON v.id = i.video_id
    LEFT JOIN channels c ON c.id = i.channel_id
    LEFT JOIN subscriptions s ON s.channel_id = i.channel_id
    WHERE i.feed_id = ? AND i.rejected IS NULL ${daily}
      AND NOT EXISTS (SELECT 1 FROM feed_feedback f WHERE f.video_id = i.video_id AND f.value = 'less')
      AND NOT EXISTS (SELECT 1 FROM feed_feedback f WHERE f.channel_id = i.channel_id AND f.value = 'channel')
    ORDER BY i.score - MIN(4, i.shown * 0.7) DESC LIMIT 700
  `).all(feed.id) as any[]).filter((row) => !seen.has(row.id));
  const chosen = new Set(feed.channels.map((channel) => channel.id));
  const known = rows.filter((row) => row.known || chosen.has(row.channel_id));
  const fresh = rows.filter((row) => !row.known && !chosen.has(row.channel_id));
  const mixed = interleave([{ weight: 10 - feed.discovery, items: known }, { weight: feed.discovery, items: fresh }], limit);
  // A zero or an empty side must not stop the scroll.
  if (mixed.length < limit && feed.discovery > 0) {
    const used = new Set(mixed.map((row) => row.id));
    mixed.push(...rows.filter((row) => !used.has(row.id)).slice(0, limit - mixed.length));
  }
  return spreadChannels(mixed).map(toCard);
}

function diskItems(feed: Feed, seen: Set<string>, limit: number) {
  const rows = db.prepare(`
    SELECT v.*, c.avatar_url AS channel_avatar FROM videos v LEFT JOIN channels c ON c.id = v.channel_id
    WHERE v.is_downloaded = 1 ORDER BY IFNULL(v.is_watched, 0), v.downloaded_at DESC
  `).all() as any[];
  const rules = rulesOf(feed);
  const chosen = new Set(feed.channels.map((channel) => channel.id));
  const known = new Set((db.prepare('SELECT video_id FROM feed_items WHERE feed_id = ? AND rejected IS NULL').all(feed.id) as any[]).map((row) => row.video_id));
  return rows
    .filter((row) => !seen.has(row.id))
    .filter((row) => feed.id === AUTO_FEED || chosen.has(row.channel_id) || known.has(row.id) || feed.videos.includes(row.id)
      || rules.want.some((term) => matchesTerm(`${row.title} ${row.description || ''}`, term)))
    .slice(0, limit)
    .map((row) => ({ ...row, feed_id: feed.id, reason: { kind: 'disk', label: '' } as Reason }));
}

/** Results arrive with translated titles. The originals replace them, without holding the page for more than a moment. */
async function originalTitles(videos: any[]) {
  const before = new Map(videos.map((video) => [video.id, video.title]));
  const work = hydrateOriginalVideos(videos, 8).then(() => {
    const update = db.prepare('UPDATE feed_items SET title = ? WHERE video_id = ?');
    for (const video of videos) if (video.title !== before.get(video.id)) update.run(video.title, video.id);
  }).catch(() => {});
  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, 1500))]);
}

export async function nextVideos(feedId: string, seenIds: string[], limit: number) {
  const seen = new Set(seenIds);
  const local = isLocalOnly();
  const feeds = feedId === 'mix'
    ? (listFeeds() as Feed[]).filter((feed) => feed.weight > 0)
    : [getFeed(feedId)].filter((feed): feed is Feed => !!feed);

  if (local) {
    const items = new Map<string, any>();
    for (const row of interleave(feeds.map((feed) => ({ weight: feedId === 'mix' ? feed.weight : 1, items: diskItems(feed, seen, 200) })), 1000)) {
      if (!items.has(row.id)) items.set(row.id, row);
    }
    return { videos: applyVideoLocales([...items.values()].slice(0, limit)), done: items.size <= limit };
  }

  // Wait only for a feed that has nothing to show yet, refresh the others quietly.
  const empty = feeds.filter((feed) => !feed.refreshed_at);
  for (const feed of feeds) if (feed.refreshed_at && isStale(feed)) void refreshFeed(feed.id).catch(() => {});
  await Promise.allSettled(empty.map((feed) => refreshFeed(feed.id)));

  const collect = () => {
    const out = new Map<string, any>();
    for (const row of interleave(feeds.map((feed) => ({ weight: feedId === 'mix' ? feed.weight : 1, items: onlineItems(feed, seen, limit * 2) })), limit * 3)) {
      if (!out.has(row.id)) out.set(row.id, row);
    }
    return [...out.values()];
  };
  let videos = collect();
  const open = feeds.filter((feed) => !feed.daily_limit);
  if (videos.length < limit && open.length) {
    await Promise.allSettled(open.map((feed) => extendFeed(feed.id)));
    videos = collect();
  } else if (videos.length < limit * 2) {
    for (const feed of open) void extendFeed(feed.id).catch(() => {});
  }
  const page = videos.slice(0, limit);
  const shown = db.prepare('UPDATE feed_items SET shown = shown + 1 WHERE video_id = ?');
  db.transaction(() => { for (const video of page) shown.run(video.id); })();
  await originalTitles(page);
  return { videos: page, done: page.length === 0 };
}

/** What YouTube places next to a video, minus what the viewer refuses. */
export async function nearVideos(videoId: string) {
  if (isLocalOnly()) return [];
  const auto = getFeed(AUTO_FEED) as Feed;
  const items = (await gather({ ...auto, level: 'soft' }, { extraSeeds: [{ id: videoId, label: '' }], pages: 2 })).filter((item) => !item.rejected).slice(0, 16);
  const local = db.prepare('SELECT is_downloaded, watch_progress, liked, local_thumbnail_path FROM videos WHERE id = ?');
  return items.map((item) => ({
    id: item.id, title: item.title, channel_id: item.channelId, channel_title: item.channelTitle, channel_avatar: item.channelAvatar,
    duration: item.duration, duration_string: item.duration ? formatDuration(item.duration) : '', upload_date: item.uploadDate,
    view_count: item.viewCount, is_downloaded: 0, watch_progress: 0, is_watched: 0, liked: 0, ...(local.get(item.id) as object | undefined),
  }));
}

export async function previewFeed(input: FeedInput) {
  if (isLocalOnly()) return { kept: [], rejected: [] };
  const items = await gather(input, { pages: 1 });
  const card = (item: Judged) => ({
    id: item.id, title: item.title, channel_id: item.channelId, channel_title: item.channelTitle, duration: item.duration,
    duration_string: item.duration ? formatDuration(item.duration) : '', reason: item.reason, rejected: item.rejected, is_downloaded: 0,
  });
  return {
    kept: spreadChannels(items.filter((item) => !item.rejected).slice(0, 40).map(card)),
    rejected: items.filter((item) => item.rejected).slice(0, 30).map(card),
  };
}

export function rejectedVideos(feedId: string) {
  const where = feedId === 'mix' ? '' : 'AND i.feed_id = ?';
  return (db.prepare(`
    SELECT i.video_id AS id, i.feed_id, i.title, i.channel_title, i.rejected FROM feed_items i
    WHERE i.rejected IS NOT NULL ${where} GROUP BY i.video_id ORDER BY MAX(i.created_at) DESC, MAX(i.score) DESC LIMIT 100
  `).all(...(feedId === 'mix' ? [] : [feedId])) as any[]);
}

export function keepRejected(videoId: string): boolean {
  return db.prepare('UPDATE feed_items SET rejected = NULL, score = score + 4 WHERE video_id = ?').run(videoId).changes > 0;
}

export function recordFeedback(videoId: string, value: 'more' | 'less' | 'channel' | 'undo', feedId = '') {
  if (value === 'undo') {
    db.prepare('DELETE FROM feed_feedback WHERE video_id = ?').run(videoId);
    return;
  }
  const row = (db.prepare(`
    SELECT COALESCE(NULLIF(channel_id, ''), '') AS channel_id, channel_title, title FROM feed_items WHERE video_id = ?
    UNION ALL SELECT channel_id, channel_title, title FROM videos WHERE id = ? LIMIT 1
  `).get(videoId, videoId) || {}) as { channel_id?: string; channel_title?: string; title?: string };
  db.prepare(`
    INSERT INTO feed_feedback (video_id, value, feed_id, channel_id, channel_title, title) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(video_id) DO UPDATE SET value = excluded.value, feed_id = excluded.feed_id, created_at = datetime('now')
  `).run(videoId, value, feedId, row.channel_id || '', row.channel_title || '', row.title || '');
  const delta = value === 'more' ? 1.5 : -2;
  if (row.channel_id) db.prepare('UPDATE feed_items SET score = score + ? WHERE channel_id = ?').run(delta, row.channel_id);
}

export function listFeedback() {
  return db.prepare(`SELECT * FROM feed_feedback ORDER BY created_at DESC LIMIT 200`).all();
}

/** Asked only after several explicit refusals in a week, and at most once a week per feed. */
export function pendingQuestion(): { feed_id: string; title: string; count: number } | null {
  const rows = db.prepare(`
    SELECT f.feed_id, d.title, COUNT(*) AS count FROM feed_feedback f JOIN feeds d ON d.id = f.feed_id
    WHERE f.value = 'less' AND d.weight > 0 AND datetime(f.created_at) > datetime('now', '-7 days')
      AND (d.asked_at IS NULL OR (datetime(d.asked_at) < datetime('now', '-7 days')))
    GROUP BY f.feed_id HAVING count >= 3 ORDER BY count DESC LIMIT 1
  `).all() as any[];
  return rows[0] || null;
}

export function answerQuestion(feedId: string, less: boolean) {
  db.prepare(`UPDATE feeds SET asked_at = datetime('now'), weight = CASE WHEN ? THEN weight / 2 ELSE weight END WHERE id = ?`).run(less ? 1 : 0, feedId);
}
