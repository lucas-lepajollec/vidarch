import { Readable } from 'stream';
import type { Request, Response } from 'express';
import { db } from '../db/database.js';
import { formatDuration, readVideoJson } from './ytdlp.js';
import { isStreamUrl, rewritePlaylist, selectVariants, signStreamUrl } from '../utils/hls.js';
import { assertOnline, getStreamMaxHeight } from '../utils/settings.js';
import { isYouTubeVideoId } from '../utils/youtube.js';

interface ResolvedStream {
  master: string;
  expiresAt: number;
  chapters: Array<{ title: string; start_time: number; end_time: number }>;
  description: string;
  duration: number;
  viewCount: number;
}

const MAX_CACHED = 60;
const CACHE_MS = 3 * 60 * 60 * 1000;
const cache = new Map<string, ResolvedStream>();
const inflight = new Map<string, Promise<ResolvedStream>>();

async function fetchStream(raw: string, init: RequestInit = {}, hops = 3): Promise<globalThis.Response> {
  assertOnline();
  if (!isStreamUrl(raw)) throw new Error('Unexpected stream host');
  const res = await fetch(raw, { ...init, redirect: 'manual' });
  const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
  if (!next) return res;
  await res.body?.cancel();
  if (hops <= 0) throw new Error('Too many redirects');
  return fetchStream(new URL(next, raw).toString(), init, hops - 1);
}

function saveDetails(id: string, json: any) {
  try {
    if (json.channel_id) {
      db.prepare('INSERT OR IGNORE INTO channels (id, title) VALUES (?, ?)').run(json.channel_id, json.channel || json.uploader || json.channel_id);
    }
    db.prepare(`
      INSERT INTO videos (id, channel_id, channel_title, title, description, duration, duration_string,
        view_count, upload_date, thumbnail_url, is_downloaded, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        description = COALESCE(NULLIF(excluded.description, ''), videos.description),
        duration = CASE WHEN IFNULL(videos.duration, 0) > 0 THEN videos.duration ELSE excluded.duration END,
        duration_string = COALESCE(NULLIF(videos.duration_string, ''), excluded.duration_string),
        view_count = CASE WHEN excluded.view_count > 0 THEN excluded.view_count ELSE videos.view_count END,
        upload_date = COALESCE(NULLIF(excluded.upload_date, ''), videos.upload_date)
    `).run(
      id, json.channel_id || '', json.channel || json.uploader || '', json.title || id, json.description || '',
      json.duration || 0, formatDuration(json.duration), json.view_count || 0, json.upload_date || '', '',
    );
  } catch (err: any) {
    console.warn('Stream details not saved:', err.message);
  }
}

async function resolve(id: string): Promise<ResolvedStream> {
  const json = await readVideoJson(id);
  const url = (json.formats || []).find((format: any) => format?.protocol === 'm3u8_native' && format.manifest_url)?.manifest_url;
  if (!url) throw new Error('Aucun flux lisible pour cette vidéo');
  const res = await fetchStream(url);
  if (!res.ok) throw new Error(`Flux refusé (${res.status})`);
  saveDetails(id, json);
  return {
    master: await res.text(),
    expiresAt: Date.now() + CACHE_MS,
    chapters: Array.isArray(json.chapters) ? json.chapters : [],
    description: String(json.description || ''),
    duration: Number(json.duration) || 0,
    viewCount: Number(json.view_count) || 0,
  };
}

export async function getStream(id: string, fresh = false): Promise<ResolvedStream> {
  if (!isYouTubeVideoId(id)) throw new Error('Identifiant invalide');
  const cached = cache.get(id);
  if (cached && !fresh && cached.expiresAt > Date.now()) return cached;
  const pending = inflight.get(id);
  if (pending) return pending;
  const work = resolve(id)
    .then((stream) => {
      cache.delete(id);
      cache.set(id, stream);
      while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
      return stream;
    })
    .finally(() => inflight.delete(id));
  inflight.set(id, work);
  return work;
}

export async function streamInfo(id: string, fresh = false) {
  const stream = await getStream(id, fresh);
  return {
    url: `/media/stream/${id}/master.m3u8`,
    heights: selectVariants(stream.master, 4320).heights,
    maxHeight: getStreamMaxHeight(),
    chapters: stream.chapters,
    description: stream.description,
    duration: stream.duration,
    viewCount: stream.viewCount,
  };
}

/** Every height is listed: the player caps its automatic choice and lets the viewer go higher. */
export async function masterPlaylist(id: string, maxHeight = 4320): Promise<string> {
  const stream = await getStream(id);
  return rewritePlaylist(selectVariants(stream.master, maxHeight).playlist);
}

/** Relays one playlist or media part. Nothing is written to disk. */
export async function relayPart(raw: string, req: Request, res: Response): Promise<void> {
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  const headers: Record<string, string> = {};
  if (typeof req.headers.range === 'string') headers.Range = req.headers.range;
  const upstream = await fetchStream(raw, { signal: ac.signal, headers });
  const type = upstream.headers.get('content-type') || 'application/octet-stream';
  if (/mpegurl/i.test(type)) {
    const text = await upstream.text();
    res.status(upstream.status).type('application/vnd.apple.mpegurl').setHeader('Cache-Control', 'no-store');
    res.send(rewritePlaylist(text, signStreamUrl));
    return;
  }
  res.status(upstream.status).setHeader('Content-Type', /^(video|audio)\//.test(type) ? type : 'application/octet-stream');
  for (const name of ['content-length', 'content-range', 'accept-ranges']) {
    const value = upstream.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  res.setHeader('Cache-Control', 'private, max-age=600');
  if (!upstream.body) { res.end(); return; }
  Readable.fromWeb(upstream.body as any)
    .on('error', () => { if (!res.destroyed) res.destroy(); })
    .pipe(res);
}
