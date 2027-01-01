import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vidarch-feeds-'));
process.env.DATA_DIR = path.join(root, 'data');
process.env.DOWNLOADS_DIR = path.join(root, 'downloads');

const id = (prefix: string, n: number) => `${prefix}${String(n).padStart(11 - prefix.length, '0')}`;
const CHANNEL = `UC${'a'.repeat(22)}`;
const OTHER = `UC${'b'.repeat(22)}`;
let calls = 0;

function renderer(videoId: string, title: string, channelId: string, length = '12:00') {
  return { videoRenderer: {
    videoId, title: { simpleText: title }, lengthText: { simpleText: length },
    ownerText: { runs: [{ text: channelId === CHANNEL ? 'Harbour' : 'Elsewhere', navigationEndpoint: { browseEndpoint: { browseId: channelId } } }] },
  } };
}

const nativeFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: any) => {
  calls += 1;
  const url = String(input);
  if (url.includes('/feeds/videos.xml')) {
    const entries = Array.from({ length: 5 }, (_, n) => `<entry><yt:videoId>${id('up', n)}</yt:videoId><title>Harbour lesson ${n}</title><name>Harbour</name><published>2026-04-0${n + 1}T00:00:00Z</published></entry>`);
    return new Response(`<feed>${entries.join('')}</feed>`);
  }
  const body = JSON.parse(init.body);
  if (url.includes('/search')) {
    return Response.json({ items: [renderer(id('se', 1), 'Sailing knots for beginners', OTHER), renderer(id('se', 2), 'Sailing in SHOCKING weather nobody knows!!', OTHER)] });
  }
  return Response.json({ items: [renderer(id('re', body.videoId?.length || 0), 'Cooking pasta at home', OTHER), renderer(id('sh', 1), 'Sailing short', OTHER, '0:30')] });
}) as typeof fetch;

const { initDatabase, db } = await import('../db/database.js');
const feeds = await import('./feeds.js');

describe('personal feeds', () => {
  let feedId = '';
  before(() => { initDatabase(); });
  after(() => {
    globalThis.fetch = nativeFetch;
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('cleans the recipe it receives', () => {
    const input = feeds.cleanFeedInput({ title: ' Boats ', channels: [{ id: 'nope' }, { id: CHANNEL, title: 'Harbour' }], videos: ['bad'], level: 'x', weight: 900, discovery: -3 });
    assert.deepEqual([input.title, input.channels.length, input.videos.length, input.level, input.weight, input.discovery], ['Boats', 1, 0, 'normal', 100, 0]);
  });

  it('keeps what fits and explains what does not', async () => {
    const feed = feeds.saveFeed(feeds.cleanFeedInput({ title: 'Boats', channels: [{ id: CHANNEL, title: 'Harbour' }], want: 'sailing, sailing knot', discovery: 5 }));
    feedId = feed.id;
    const { videos } = await feeds.nextVideos(feedId, [], 20);
    const titles = videos.map((video: any) => video.title);
    assert.ok(titles.includes('Harbour lesson 0'), titles.join(' | '));
    assert.ok(titles.includes('Sailing knots for beginners'));
    assert.ok(!titles.includes('Cooking pasta at home'));
    const reasons = new Map(feeds.rejectedVideos(feedId).map((row: any) => [row.title, row.rejected]));
    assert.equal(reasons.get('Cooking pasta at home'), 'offtopic');
    assert.equal(reasons.get('Sailing short'), 'short');
    assert.equal(reasons.get('Sailing in SHOCKING weather nobody knows!!'), 'clickbait');
  });

  it('never repeats a video already on screen', async () => {
    const first = (await feeds.nextVideos(feedId, [], 3)).videos.map((video: any) => video.id);
    const second = (await feeds.nextVideos(feedId, first, 3)).videos.map((video: any) => video.id);
    assert.equal(second.some((video: string) => first.includes(video)), false);
  });

  it('applies feedback and can undo it', async () => {
    const ids = async () => (await feeds.nextVideos(feedId, [], 20)).videos.map((video: any) => video.id);
    feeds.recordFeedback(id('up', 0), 'less', feedId);
    assert.ok(!(await ids()).includes(id('up', 0)));
    feeds.recordFeedback(id('up', 0), 'undo');
    assert.ok((await ids()).includes(id('up', 0)));
  });

  it('stops a finite feed after its daily count', async () => {
    feeds.saveFeed({ ...(feeds.getFeed(feedId) as any), daily_limit: 2 }, feedId);
    const first = await feeds.nextVideos(feedId, [], 20);
    assert.equal(first.videos.length, 2);
    const next = await feeds.nextVideos(feedId, first.videos.map((video: any) => video.id), 20);
    assert.equal(next.videos.length, 0);
    assert.equal(next.done, true);
  });

  it('asks before changing the mix, then halves the weight on request', () => {
    for (let n = 0; n < 3; n += 1) feeds.recordFeedback(id('up', n), 'less', feedId);
    assert.equal(feeds.pendingQuestion()?.feed_id, feedId);
    feeds.answerQuestion(feedId, true);
    assert.equal(feeds.pendingQuestion(), null);
    assert.equal(feeds.getFeed(feedId)?.weight, 25);
  });

  it('uses only the disk and makes no request in local mode', async () => {
    db.prepare(`INSERT INTO channels (id, title) VALUES (?, 'Elsewhere')`).run(OTHER);
    db.prepare(`INSERT INTO videos (id, channel_id, title, is_downloaded) VALUES ('diskvideo01', ?, 'Sailing at dusk', 1), ('diskvideo02', ?, 'Cooking', 1)`).run(OTHER, OTHER);
    db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('local_only', 'true')`).run();
    calls = 0;
    assert.deepEqual((await feeds.nextVideos(feedId, [], 20)).videos.map((video: any) => video.id), ['diskvideo01']);
    assert.equal((await feeds.nextVideos('mix', [], 20)).videos.length, 2);
    assert.deepEqual(await feeds.previewFeed(feeds.cleanFeedInput({ title: 'x', want: 'sailing' })), { kept: [], rejected: [] });
    assert.equal(calls, 0);
  });

  it('protects the automatic feed', () => {
    assert.equal(feeds.deleteFeed(feeds.AUTO_FEED), false);
    assert.equal(feeds.deleteFeed(feedId), true);
  });
});
