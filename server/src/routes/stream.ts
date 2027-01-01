import { Router } from 'express';
import { masterPlaylist, relayPart } from '../services/stream.js';
import { streamRegistry } from '../utils/hls.js';
import { isLocalOnly } from '../utils/settings.js';

const router = Router();

router.use((_req, res, next) => {
  if (isLocalOnly()) return res.status(403).send('Mode local');
  next();
});

router.get('/part/:list/:position', async (req, res) => {
  const url = streamRegistry.find(req.params.list, Number(req.params.position));
  if (!url) return res.status(404).end();
  try {
    await relayPart(url, req, res);
  } catch {
    if (!res.headersSent) res.status(502).end();
    else if (!res.destroyed) res.destroy();
  }
});

router.get('/:id/master.m3u8', async (req, res) => {
  try {
    const playlist = await masterPlaylist(req.params.id, Number(req.query.max) || undefined);
    res.type('application/vnd.apple.mpegurl').setHeader('Cache-Control', 'no-store');
    res.send(playlist);
  } catch (err: any) {
    res.status(502).send(err.message);
  }
});

export default router;
