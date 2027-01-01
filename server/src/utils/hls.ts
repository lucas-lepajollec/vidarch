import crypto from 'crypto';

/** Per-process key: relayed URLs stop working after a restart, the player then asks for a fresh playlist. */
const KEY = crypto.randomBytes(32);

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

function mac(encoded: string): string {
  return crypto.createHmac('sha256', KEY).update(encoded).digest('base64url');
}

export function signStreamUrl(raw: string): string {
  if (!isStreamUrl(raw)) throw new Error('Unexpected stream host');
  const encoded = Buffer.from(raw, 'utf8').toString('base64url');
  return `/media/stream/part?u=${encoded}&s=${mac(encoded)}`;
}

export function readSignedStreamUrl(encoded: unknown, signature: unknown): string | null {
  if (typeof encoded !== 'string' || typeof signature !== 'string') return null;
  const expected = Buffer.from(mac(encoded));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) return null;
  const raw = Buffer.from(encoded, 'base64url').toString('utf8');
  return isStreamUrl(raw) ? raw : null;
}

/** Points every playlist, key, map and segment address at this server. */
export function rewritePlaylist(text: string, sign: (url: string) => string = signStreamUrl): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      if (/^https?:\/\//i.test(line)) return sign(line.trim());
      return line.replace(/URI="(https?:[^"]+)"/g, (_all, url: string) => `URI="${sign(url)}"`);
    })
    .join('\n');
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
