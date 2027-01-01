import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clickbaitScore, interleave, judge, matchesTerm, splitTerms, spreadChannels, type FeedRules, type Signals } from './feedRules.js';
import { parseAge, parseChannelRss, parseClock, parseCount, parseVideos } from './discovery.js';

const signals = (patch: Partial<Signals> = {}): Signals => ({
  title: 'How sailing ships were built', channelTitle: 'Workshop', duration: 900, short: false, near: 0, seedChannel: false,
  topic: null, subscribed: false, channelTaste: 0, ageDays: null, timesShown: 0, ...patch,
});
const rules = (patch: Partial<FeedRules> = {}): FeedRules => ({
  want: [], avoid: [], minMinutes: 0, level: 'normal', noShorts: true, noClickbait: true, hasSources: false, ...patch,
});

describe('feed rules', () => {
  it('matches whole words without accents', () => {
    assert.equal(matchesTerm('Les matériaux du décor', 'materiaux'), true);
    assert.equal(matchesTerm('Two sailing ships', 'ship'), true);
    assert.equal(matchesTerm('Shipping news', 'ship'), false);
    assert.equal(matchesTerm('C++ (advanced)', 'c++'), true);
    assert.deepEqual(splitTerms('Render, animation,render,, a'), ['render', 'animation']);
  });

  it('spots bait and leaves plain titles alone', () => {
    assert.ok(clickbaitScore('This SHOCKING trick DESTROYS everything!!') >= 3);
    assert.ok(clickbaitScore('Elle DÉTRUIT tout en dix minutes') >= 2);
    for (const title of ['NASA explains the Artemis launch', 'Descente de gradient, chapitre 2', 'What is a neural network?']) {
      assert.equal(clickbaitScore(title) < 2, true, title);
    }
  });

  it('needs more than one weak link, and gives a reason', () => {
    assert.equal(judge(signals({ near: 1 }), rules()).rejected, 'offtopic');
    assert.equal(judge(signals({ near: 1 }), rules({ level: 'soft' })).rejected, null);
    assert.equal(judge(signals({ near: 1, topic: 'word' }), rules({ want: ['sailing'] })).rejected, null);
    assert.equal(judge(signals({ subscribed: true, near: 2 }), rules({ want: ['pottery'] })).rejected, 'offtopic');
    assert.equal(judge(signals({ topic: 'word' }), rules({ want: ['sailing'], hasSources: true })).rejected, 'offtopic');
    assert.equal(judge(signals({ topic: 'phrase' }), rules({ want: ['boat building'], hasSources: true })).rejected, null);
    assert.equal(judge(signals({ near: 1 }), rules({ want: ['sailing'], hasSources: true })).rejected, null);
    assert.equal(judge(signals({ seedChannel: true }), rules({ avoid: ['ships'] })).rejected, 'avoid');
    assert.equal(judge(signals({ seedChannel: true, duration: 40 }), rules()).rejected, 'short');
    assert.equal(judge(signals({ seedChannel: true, duration: 300 }), rules({ minMinutes: 10 })).rejected, 'duration');
    assert.equal(judge(signals({ near: 3, title: 'The truth about SHIPS nobody knows' }), rules()).rejected, 'clickbait');
  });

  it('lets feedback and repeated showings lower a channel', () => {
    const base = judge(signals({ subscribed: true, near: 1 }), rules()).score;
    assert.ok(judge(signals({ subscribed: true, near: 1, channelTaste: -2 }), rules()).score < base);
    assert.ok(judge(signals({ subscribed: true, near: 1, timesShown: 3 }), rules()).score < base);
  });

  it('respects the mix and never shows a muted feed', () => {
    const many = (name: string) => Array.from({ length: 20 }, (_, i) => `${name}${i}`);
    const out = interleave([{ weight: 75, items: many('a') }, { weight: 25, items: many('b') }, { weight: 0, items: many('c') }], 12);
    assert.equal(out.filter((id) => id.startsWith('a')).length, 9);
    assert.equal(out.filter((id) => id.startsWith('b')).length, 3);
    assert.equal(interleave([{ weight: 0, items: ['x'] }], 5).length, 0);
  });

  it('separates videos of one channel', () => {
    const order = spreadChannels([{ channel_id: 'a', n: 1 }, { channel_id: 'a', n: 2 }, { channel_id: 'b', n: 3 }]).map((item) => item.n);
    assert.deepEqual(order, [1, 3, 2]);
  });
});

describe('discovery parsing', () => {
  it('reads clocks, counts and ages', () => {
    assert.equal(parseClock('1:02:03'), 3723);
    assert.equal(parseClock('LIVE'), 0);
    assert.equal(parseCount('1.2M views'), 1_200_000);
    assert.equal(parseAge('2 weeks ago', new Date('2026-05-15T12:00:00Z')), '20260501');
    assert.equal(parseAge('Streamed live'), '');
  });

  it('reads both result shapes and drops anything that is not a video', () => {
    const found = parseVideos({ items: [
      { lockupViewModel: {
        contentId: 'aaaaaaaaaaa', contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
        contentImage: { thumbnailBadgeViewModel: { text: '12:30' } },
        metadata: { lockupMetadataViewModel: {
          title: { content: 'A title' },
          image: { sources: [{ url: 'https://yt3.ggpht.com/a' }], browseEndpoint: { browseId: 'UCabc' } },
          metadata: { metadataRows: [{ metadataParts: [{ text: { content: 'A channel' } }] }, { metadataParts: [{ text: { content: '5K views' } }, { text: { content: '1 day ago' } }] }] },
        } },
      } },
      { lockupViewModel: { contentId: 'PLxyz', contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST' } },
      { videoRenderer: {
        videoId: 'bbbbbbbbbbb', title: { runs: [{ text: 'Second' }] }, lengthText: { simpleText: '0:45' },
        ownerText: { runs: [{ text: 'Other', navigationEndpoint: { browseEndpoint: { browseId: 'UCdef' } } }] },
      } },
    ] });
    assert.deepEqual(found.map((video) => [video.id, video.channelId, video.channelTitle, video.duration, video.viewCount]), [
      ['aaaaaaaaaaa', 'UCabc', 'A channel', 750, 5000],
      ['bbbbbbbbbbb', 'UCdef', 'Other', 45, 0],
    ]);
  });

  it('reads channel uploads and marks shorts', () => {
    const [video] = parseChannelRss(
      '<feed><entry><yt:videoId>ccccccccccc</yt:videoId><title>Salt &amp; sea</title><link href="https://www.youtube.com/shorts/ccccccccccc"/><name>Boats</name><published>2026-04-03T10:00:00+00:00</published></entry></feed>',
      'UCabc',
    );
    assert.equal(video.title, 'Salt & sea');
    assert.equal(video.uploadDate, '20260403');
    assert.equal(video.short, true);
  });
});
