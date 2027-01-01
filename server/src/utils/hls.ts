import crypto from 'crypto';

export function isStreamHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'googlevideo.com' || host.endsWith('.googlevideo.com');
}

export function isStreamUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && isStreamHost(url.hostname);
  } catch {
    return false;
  }
}

const MAX_LISTS = 120;
const MAX_ADDRESSES = 40_000;

/**
 * Remote addresses never leave the server. A playlist receives an identifier, its parts a position, and the player only
 * sends those back. Everything is forgotten on restart or when unused: the player then asks for a fresh playlist.
 */
export class StreamRegistry {
  private lists = new Map<string, string[]>();
  private size = 0;

  /** Stable for a given playlist address, so that several viewers and reloads share one entry. */
  register(source: string, urls: string[]): string {
    const bad = urls.find((url) => !isStreamUrl(url));
    if (bad !== undefined) throw new Error('Unexpected stream host');
    const id = crypto.createHash('sha256').update(source).digest('hex').slice(0, 32);
    this.forget(id);
    this.lists.set(id, urls);
    this.size += urls.length;
    for (const oldest of this.lists.keys()) {
      if (oldest === id || (this.lists.size <= MAX_LISTS && this.size <= MAX_ADDRESSES)) break;
      this.forget(oldest);
    }
    return id;
  }

  find(id: string, position: number): string | null {
    const urls = this.lists.get(id);
    if (!urls) return null;
    this.lists.delete(id);
    this.lists.set(id, urls);
    return urls[position] ?? null;
  }

  private forget(id: string) {
    this.size -= this.lists.get(id)?.length || 0;
    this.lists.delete(id);
  }
}

export const streamRegistry = new StreamRegistry();

/** Points every playlist, key, map and segment address at this server. */
export function rewritePlaylist(text: string, source: string, registry: StreamRegistry = streamRegistry): string {
  const urls: string[] = [];
  const keep = (url: string) => `{{part:${urls.push(url) - 1}}}`;
  const body = text
    .split(/\r?\n/)
    .map((line) => {
      if (/^https?:\/\//i.test(line)) return keep(line.trim());
      return line.replace(/URI="(https?:[^"]+)"/g, (_all, url: string) => `URI="${keep(url)}"`);
    })
    .join('\n');
  const id = registry.register(source, urls);
  return body.replace(/\{\{part:(\d+)\}\}/g, (_all, position: string) => `/media/stream/part/${id}/${position}`);
}

const QUALITIES = [144, 240, 360, 480, 720, 1080, 1440, 2160, 4320];

/** Wide films are shorter than their usual name: 1920×804 is still the 1080p version. */
export function qualityOf(width: number, height: number): number {
  const size = width >= height ? Math.max(height, (width * 9) / 16) : width;
  return QUALITIES.reduce((best, quality) => (Math.abs(quality - size) < Math.abs(best - size) ? quality : best));
}

interface Variant {
  info: string;
  url: string;
  height: number;
  bandwidth: number;
  avc: boolean;
}

function readQuality(line: string): number {
  const match = line.match(/RESOLUTION=(\d+)x(\d+)/);
  return match ? qualityOf(Number(match[1]), Number(match[2])) : 0;
}

function readVariants(lines: string[]): Variant[] {
  const variants: Variant[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF:')) continue;
    const url = (lines[i + 1] || '').trim();
    if (!url || url.startsWith('#')) continue;
    variants.push({
      info: lines[i],
      url,
      height: readQuality(lines[i]),
      bandwidth: Number(lines[i].match(/[:,]BANDWIDTH=(\d+)/)?.[1]) || 0,
      avc: /avc1/i.test(lines[i]),
    });
  }
  return variants;
}

/** One variant per quality, H.264 first because every browser plays it, and nothing above the cap. */
export function selectVariants(text: string, maxHeight: number): { playlist: string; heights: number[] } {
  const lines = text.split(/\r?\n/);
  const best = new Map<number, Variant>();
  for (const variant of readVariants(lines)) {
    const current = best.get(variant.height);
    if (!current || (variant.avc && !current.avc) || (variant.avc === current.avc && variant.bandwidth > current.bandwidth)) {
      best.set(variant.height, variant);
    }
  }
  const all = [...best.values()].sort((a, b) => a.height - b.height);
  const allowed = all.filter((variant) => variant.height <= maxHeight);
  const kept = allowed.length ? allowed : all.slice(0, 1);
  const head = lines.filter((line) => line.startsWith('#EXT') && !line.startsWith('#EXT-X-STREAM-INF:'));
  return {
    playlist: [...head, ...kept.flatMap((variant) => [variant.info, variant.url]), ''].join('\n'),
    heights: kept.map((variant) => variant.height).filter(Boolean),
  };
}
