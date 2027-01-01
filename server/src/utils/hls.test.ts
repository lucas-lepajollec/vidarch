import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isStreamUrl, qualityOf, readSignedStreamUrl, rewritePlaylist, selectVariants, signStreamUrl } from './hls.js';

const HOST = 'https://manifest.googlevideo.com/api/manifest';
const MASTER = [
  '#EXTM3U',
  `#EXT-X-MEDIA:URI="${HOST}/audio",TYPE=AUDIO,GROUP-ID="234",NAME="Default",DEFAULT=YES`,
  '#EXT-X-STREAM-INF:BANDWIDTH=900,CODECS="vp09.00",RESOLUTION=1920x1080,AUDIO="234"',
  `${HOST}/vp9-1080`,
  '#EXT-X-STREAM-INF:BANDWIDTH=700,CODECS="avc1.64",RESOLUTION=1920x1080,AUDIO="234"',
  `${HOST}/avc-1080`,
  '#EXT-X-STREAM-INF:BANDWIDTH=300,CODECS="avc1.4D",RESOLUTION=1280x720,AUDIO="234"',
  `${HOST}/avc-720`,
  '#EXT-X-STREAM-INF:BANDWIDTH=9000,CODECS="vp09.00",RESOLUTION=3840x2160,AUDIO="234"',
  `${HOST}/vp9-2160`,
].join('\n');

describe('stream relay', () => {
  it('only accepts HTTPS addresses on the media hosts', () => {
    assert.equal(isStreamUrl('https://rr1---sn-abc.googlevideo.com/videoplayback?x=1'), true);
    for (const bad of [
      'http://rr1.googlevideo.com/x',
      'https://googlevideo.com.example.org/x',
      'https://evilgooglevideo.com/x',
      'https://user:pw@rr1.googlevideo.com/x',
      'https://rr1.googlevideo.com:8443/x',
      'https://127.0.0.1/x',
      'file:///etc/passwd',
    ]) assert.equal(isStreamUrl(bad), false, bad);
  });

  it('round-trips a signed address and refuses a forged one', () => {
    const url = 'https://rr1.googlevideo.com/videoplayback?id=1&n=2';
    const query = new URLSearchParams(signStreamUrl(url).split('?')[1]);
    assert.equal(readSignedStreamUrl(query.get('u'), query.get('s')), url);
    const forged = Buffer.from('https://rr1.googlevideo.com/other').toString('base64url');
    assert.equal(readSignedStreamUrl(forged, query.get('s')), null);
    assert.equal(readSignedStreamUrl(query.get('u'), 'x'), null);
    assert.equal(readSignedStreamUrl(undefined, undefined), null);
    assert.throws(() => signStreamUrl('https://example.org/x'));
  });

  it('keeps one variant per height, prefers H.264 and respects the cap', () => {
    const capped = selectVariants(MASTER, 1080);
    assert.deepEqual(capped.heights, [720, 1080]);
    assert.match(capped.playlist, /avc-1080/);
    assert.doesNotMatch(capped.playlist, /vp9/);
    assert.match(capped.playlist, /TYPE=AUDIO/);
    assert.deepEqual(selectVariants(MASTER, 2160).heights, [720, 1080, 2160]);
    assert.deepEqual(selectVariants(MASTER, 240).heights, [720]);
  });

  it('names wide and vertical videos after their usual quality', () => {
    assert.equal(qualityOf(1920, 804), 1080);
    assert.equal(qualityOf(2048, 858), 1080);
    assert.equal(qualityOf(854, 480), 480);
    assert.equal(qualityOf(1080, 1920), 1080);
  });

  it('rewrites every remote address', () => {
    const out = rewritePlaylist(`#EXT-X-MAP:URI="${HOST}/init"\n#EXTINF:5,\n${HOST}/seg-1`, (url) => `/local/${url.split('/').pop()}`);
    assert.equal(out, '#EXT-X-MAP:URI="/local/init"\n#EXTINF:5,\n/local/seg-1');
  });
});
