import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { db } from '../db/database.js';
import { applyVideoLocales } from '../utils/contentLocale.js';
import { isLocalOnly } from '../utils/settings.js';
import { isYouTubeVideoId } from '../utils/youtube.js';
import {
  AUTO_FEED, answerQuestion, cleanFeedInput, deleteFeed, followedUploads, getFeed, keepRejected, listFeedback, listFeeds,
  nearVideos, nextVideos, pendingQuestion, previewFeed, recordFeedback, rejectedVideos, saveFeed, setFeedWeight,
} from '../services/feeds.js';

const router = Router();
const previewLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });

router.get('/', (_req, res) => res.json({ feeds: listFeeds(), question: isLocalOnly() ? null : pendingQuestion() }));

router.post('/', (req, res) => {
  const input = cleanFeedInput(req.body);
  if (!input.title) return res.status(400).json({ error: 'Nom du feed requis' });
  if (listFeeds().length >= 40) return res.status(400).json({ error: 'Trop de feeds' });
  res.status(201).json(saveFeed(input));
});

router.post('/next', async (req, res) => {
  const seen = (Array.isArray(req.body?.seen) ? req.body.seen : []).map(String).slice(-2000);
  const limit = Math.max(1, Math.min(48, Number(req.body?.limit) || 24));
  try {
    res.json(await nextVideos(String(req.body?.feed || 'mix'), seen, limit));
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

router.post('/preview', previewLimiter, async (req, res) => {
  try {
    res.json(await previewFeed(cleanFeedInput(req.body)));
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

router.get('/near/:videoId', async (req, res) => {
  try {
    res.json(await nearVideos(req.params.videoId));
  } catch (err: any) {
    res.status(502).json({ error: err.message });
  }
});

router.get('/rejected', (req, res) => res.json(rejectedVideos(String(req.query.feed || 'mix'))));
router.post('/rejected/:videoId/keep', (req, res) => res.json({ success: keepRejected(req.params.videoId) }));

router.get('/feedback', (_req, res) => res.json(listFeedback()));
router.post('/feedback', (req, res) => {
  const { videoId, value, feedId } = req.body || {};
  if (!isYouTubeVideoId(videoId) || !['more', 'less', 'channel', 'undo'].includes(value)) {
    return res.status(400).json({ error: 'Retour invalide' });
  }
  recordFeedback(videoId, value, String(feedId || ''));
  res.json({ success: true });
});

router.post('/question', (req, res) => {
  answerQuestion(String(req.body?.feedId || ''), req.body?.less === true);
  res.json({ success: true });
});

/** Followed channels in publication order, without any ranking. */
router.get('/following', async (req, res) => {
  const limit = Math.max(1, Math.min(60, Number(req.query.limit) || 24));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  // Dates arrive in the background when the channels answer slowly.
  if (!offset) await Promise.race([followedUploads().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 2500))]);
  const where = isLocalOnly() || req.query.where === 'disk' ? 'AND v.is_downloaded = 1'
    : req.query.where === 'online' ? 'AND v.is_downloaded = 0' : '';
  res.json(applyVideoLocales(db.prepare(`
    SELECT v.*, c.avatar_url AS channel_avatar FROM videos v
    JOIN subscriptions s ON s.channel_id = v.channel_id LEFT JOIN channels c ON c.id = v.channel_id
    WHERE 1 = 1 ${where} ORDER BY v.upload_date DESC, v.created_at DESC, v.rowid LIMIT ? OFFSET ?
  `).all(limit, offset) as any[]));
});

router.get('/downloaded', (req, res) => {
  const limit = Math.max(1, Math.min(60, Number(req.query.limit) || 24));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  res.json(applyVideoLocales(db.prepare(`
    SELECT v.*, c.avatar_url AS channel_avatar FROM videos v LEFT JOIN channels c ON c.id = v.channel_id
    WHERE v.is_downloaded = 1 ORDER BY v.downloaded_at DESC, v.created_at DESC LIMIT ? OFFSET ?
  `).all(limit, offset) as any[]));
});

router.get('/:id', (req, res) => {
  const feed = getFeed(req.params.id);
  if (!feed) return res.status(404).json({ error: 'Feed introuvable' });
  res.json(feed);
});

router.put('/:id', (req, res) => {
  const current = getFeed(req.params.id);
  if (!current) return res.status(404).json({ error: 'Feed introuvable' });
  const input = cleanFeedInput({ ...current, ...req.body });
  if (!input.title && current.id !== AUTO_FEED) return res.status(400).json({ error: 'Nom du feed requis' });
  res.json(saveFeed(input, current.id));
});

router.put('/:id/weight', (req, res) => res.json({ success: setFeedWeight(req.params.id, Number(req.body?.weight)) }));

router.delete('/:id', (req, res) => {
  if (!deleteFeed(req.params.id)) return res.status(400).json({ error: 'Suppression impossible' });
  res.json({ success: true });
});

export default router;
