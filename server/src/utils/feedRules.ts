export type FeedLevel = 'soft' | 'normal' | 'strict';
export type RejectReason = 'clickbait' | 'short' | 'avoid' | 'duration' | 'offtopic';
export type ReasonKind = 'followed' | 'channel' | 'near' | 'topic' | 'disk';

export interface Signals {
  title: string;
  channelTitle: string;
  duration: number;
  short: boolean;
  /** Distinct trusted videos that lead here. */
  near: number;
  /** Comes from a channel chosen for the feed. */
  seedChannel: boolean;
  /** Found while searching for one of the wanted topics. A phrase says much more than a lone word. */
  topic: 'phrase' | 'word' | null;
  subscribed: boolean;
  /** Liked videos minus disliked suggestions for this channel. */
  channelTaste: number;
  ageDays: number | null;
  timesShown: number;
}

export interface FeedRules {
  want: string[];
  avoid: string[];
  minMinutes: number;
  level: FeedLevel;
  noShorts: boolean;
  noClickbait: boolean;
  /** The recipe names channels or videos, not only words. */
  hasSources: boolean;
}

const HOOKS = new RegExp([
  // French
  'choqu', 'choc\\b', 'incroyable', 'terrifiant', 'd[ée]trui', 'personne n', 'ignorent', 'la v[ée]rit[ée]', 'vous n.allez pas', 'ne regardez',
  // English
  'shocking', 'insane', 'terrifying', 'destroy(s|ed)', 'nobody (knows|talks)', 'you won.t believe', 'the truth about', 'gone wrong',
  // Spanish and German
  'incre[íi]ble', 'impactante', 'nadie (sabe|habla)', 'la verdad', 'schockierend', 'unglaublich', 'niemand (wei|spricht)', 'die wahrheit',
].join('|'), 'i');

export function splitTerms(text: string): string[] {
  return [...new Set(text.split(/[,;\n]/).map((term) => term.trim().toLowerCase()).filter((term) => term.length > 1))].slice(0, 20);
}

function fold(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Whole words, accent-insensitive, with a simple plural. */
export function matchesTerm(text: string, term: string): boolean {
  const escaped = fold(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(s|x|es)?($|[^\\p{L}\\p{N}])`, 'u').test(fold(text));
}

export function clickbaitScore(title: string): number {
  let score = 0;
  const words = title.match(/[\p{L}]{4,}/gu) || [];
  const shouted = words.filter((word) => word === word.toUpperCase() && word !== word.toLowerCase()).length;
  if (shouted >= 1 && words.length >= 3) score += 1;
  if (shouted >= 2 && shouted / words.length > 0.2) score += 1;
  if (/[!?]{2,}|…\s*$|\.{3}\s*$/.test(title)) score += 1;
  if (HOOKS.test(title)) score += 2;
  if (/\p{Extended_Pictographic}/u.test(title)) score += 1;
  return score;
}

const NEEDED: Record<FeedLevel, number> = { soft: 1, normal: 3, strict: 5 };
const BAIT_LIMIT: Record<FeedLevel, number> = { soft: 3, normal: 2, strict: 1 };

export function judge(signals: Signals, rules: FeedRules): { score: number; rejected: RejectReason | null } {
  const text = `${signals.title} ${signals.channelTitle}`;
  const matched = rules.want.filter((term) => matchesTerm(text, term));
  const hits = matched.length;
  // A lone word is ambiguous ("rocket" is also a game), so it weighs less when the feed has trusted sources to lean on.
  const weight = matched.reduce((sum, term) => sum + (term.includes(' ') ? 2.5 : rules.hasSources ? 1.5 : 2), 0);
  const bait = clickbaitScore(signals.title);

  // When topics are written down, neighbours alone drift away from them: they need another sign.
  // Following a channel is not a reason to see it in a feed about something else.
  const followed = signals.subscribed && (!rules.want.length || hits > 0);
  const trusted = signals.seedChannel || followed || !!signals.topic || hits > 0;
  let score = Math.min(rules.want.length && !trusted ? 2.5 : 4, signals.near * 1.5);
  if (signals.seedChannel) score += 4;
  if (followed) score += 2;
  if (signals.topic) score += signals.topic === 'phrase' || !rules.hasSources ? 3 : 1;
  score += Math.min(4, weight);
  score += Math.max(-6, Math.min(3, signals.channelTaste * 1.5));
  const relevance = score;
  if (signals.ageDays !== null && signals.ageDays <= 30) score += 1;
  score -= bait * 1.2;
  score -= Math.min(4, signals.timesShown * 0.7);

  let rejected: RejectReason | null = null;
  if (rules.avoid.some((term) => matchesTerm(text, term))) rejected = 'avoid';
  else if (rules.noShorts && (signals.short || (signals.duration > 0 && signals.duration < 60))) rejected = 'short';
  else if (rules.minMinutes > 0 && signals.duration > 0 && signals.duration < rules.minMinutes * 60) rejected = 'duration';
  else if (rules.noClickbait && bait >= BAIT_LIMIT[rules.level] && !signals.subscribed && !signals.seedChannel) rejected = 'clickbait';
  else if (relevance < NEEDED[rules.level]) rejected = 'offtopic';
  return { score, rejected };
}

/** Smooth weighted round-robin: the same weights always give the same, evenly spread order. */
export function interleave<T>(groups: Array<{ weight: number; items: T[] }>, limit: number): T[] {
  const live = groups.filter((group) => group.weight > 0).map((group) => ({ weight: group.weight, items: [...group.items], credit: 0 }));
  const out: T[] = [];
  while (out.length < limit) {
    const open = live.filter((group) => group.items.length);
    if (!open.length) break;
    const total = open.reduce((sum, group) => sum + group.weight, 0);
    for (const group of open) group.credit += group.weight;
    const best = open.reduce((a, b) => (b.credit > a.credit ? b : a));
    best.credit -= total;
    out.push(best.items.shift() as T);
  }
  return out;
}

/** Avoids two videos of one channel in a row whenever another choice exists. */
export function spreadChannels<T extends { channel_id?: string }>(items: T[]): T[] {
  const left = [...items];
  const out: T[] = [];
  while (left.length) {
    const last = out[out.length - 1]?.channel_id;
    const index = left.findIndex((item) => !last || item.channel_id !== last);
    out.push(...left.splice(index < 0 ? 0 : index, 1));
  }
  return out;
}
