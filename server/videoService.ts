import { Request, Response } from 'express';
import crypto from 'crypto';
import {
  getFounderAdminEmails,
  isMissingTableError,
  lookupSupabaseProfileId,
  verifyFounderRequest,
} from './clerkAuth.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabaseClient.js';

export const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

export interface SuggestedVideoItem {
  id: string;
  videoId: string;
  title: string;
  channelTitle: string;
  summary: string;
  thumbnailUrl: string;
  embedUrl: string;
  watchUrl: string;
  source: 'curated' | 'youtube_api';
  durationSeconds?: number;
  durationLabel?: string;
  courseCode?: string;
  topicKeyword?: string;
  createdAt?: string;
}

export interface FounderCuratedVideo {
  id: string;
  videoId: string;
  courseCode: string;
  topicKeyword: string;
  title: string;
  channelTitle: string;
  summary: string;
  thumbnailUrl: string;
  embedUrl: string;
  watchUrl: string;
  durationSeconds?: number;
  durationLabel?: string;
  createdByEmail: string;
  createdAt: string;
}

interface CachedSearchEntry {
  cacheKey: string;
  query: string;
  videos: SuggestedVideoItem[];
  cachedAt: string;
}

const SEARCH_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const CURATED_CACHE_TTL_MS = 60 * 1000; // 1 min memory refresh from Supabase

let curatedHydratedAt = 0;
const memoryCuratedVideos = new Map<string, FounderCuratedVideo>();
const memoryDeletedCuratedIds = new Set<string>();
const memorySearchCache = new Map<string, CachedSearchEntry>();

// Lightweight sliding-window rate limiter for /api/videos/suggest (protects optional YouTube API quota)
const SUGGEST_WINDOW_MS = 5 * 60 * 1000;
const SUGGEST_MAX_PER_WINDOW = 45;
const suggestRateBuckets = new Map<string, number[]>();

function isSuggestRateLimited(key: string): boolean {
  const now = Date.now();
  const prev = suggestRateBuckets.get(key) || [];
  const recent = prev.filter((ts) => now - ts < SUGGEST_WINDOW_MS);
  if (recent.length >= SUGGEST_MAX_PER_WINDOW) {
    suggestRateBuckets.set(key, recent);
    return true;
  }
  recent.push(now);
  suggestRateBuckets.set(key, recent);
  return false;
}

export function isYouTubeApiConfigured(): boolean {
  const key = (process.env.YOUTUBE_API_KEY || '').trim();
  return Boolean(key && !key.startsWith('MY_') && key.length >= 20);
}

export function extractYouTubeVideoId(input: string): string | null {
  const raw = (input || '').trim();
  if (!raw) return null;
  if (YOUTUBE_VIDEO_ID_RE.test(raw)) {
    return raw;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`);
  } catch {
    return null;
  }

  const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  let candidate: string | null = null;

  if (host === 'youtu.be') {
    candidate = parsedUrl.pathname.replace(/^\/+/, '').split('/')[0] || null;
  } else if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    const pathParts = parsedUrl.pathname.replace(/^\/+/, '').split('/');
    if (parsedUrl.pathname === '/watch') {
      candidate = parsedUrl.searchParams.get('v');
    } else if (['embed', 'shorts', 'live', 'v'].includes(pathParts[0] || '')) {
      candidate = pathParts[1] || null;
    }
  }

  if (candidate && YOUTUBE_VIDEO_ID_RE.test(candidate.trim())) {
    return candidate.trim();
  }
  return null;
}

const MIN_VIDEO_DURATION_SECONDS = 60; // Filter out YouTube Shorts (< 1 min)
const MAX_VIDEO_DURATION_SECONDS = 20 * 60; // Filter out long lectures (> 20 mins)

function parseIsoDurationToSeconds(iso: string): number | null {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec((iso || '').trim());
  if (!match) return null;
  const hours = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  const total = hours * 3600 + mins * 60 + secs;
  return Number.isFinite(total) && total > 0 ? total : null;
}

function formatDurationLabel(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function isAllowedStudyDuration(seconds: number | undefined): boolean {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return true;
  return seconds >= MIN_VIDEO_DURATION_SECONDS && seconds <= MAX_VIDEO_DURATION_SECONDS;
}

function buildVideoUrls(videoId: string) {
  return {
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

function normalizeCourseCode(raw: string): string {
  return (raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

function compactCode(raw: string): string {
  return normalizeCourseCode(raw).replace(/[\s-]+/g, '');
}

function normalizeTopicText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'that',
  'this',
  'introduction',
  'intro',
  'overview',
  'topic',
  'part',
  'unit',
  'chapter',
  'module',
  'lecture',
  'lesson',
  'basics',
  'basic',
  'principles',
  'general',
  'study',
  'course',
  'of',
  'to',
  'in',
  'on',
  'at',
  'by',
  'an',
  'as',
  'is',
  'are',
  'its',
]);

function extractMeaningfulKeywords(text: string): string[] {
  return Array.from(
    new Set(
      normalizeTopicText(text)
        .split(' ')
        .filter((word) => word.length >= 3 && !STOP_WORDS.has(word))
    )
  );
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

async function resolvePersistenceProfileId(preferredClerkUserId?: string): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;

  if (preferredClerkUserId) {
    try {
      const lookup = await lookupSupabaseProfileId(preferredClerkUserId);
      if (lookup.profileId) return lookup.profileId;
    } catch {
      // Fall through to founder email lookup
    }
  }

  try {
    const founderEmails = getFounderAdminEmails();
    if (founderEmails.length > 0) {
      const { data, error } = await supabaseAdmin
        .from('user_profiles')
        .select('id, email')
        .in('email', founderEmails)
        .limit(1);
      if (!error && Array.isArray(data) && data[0]?.id) {
        return String(data[0].id);
      }
    }

    const { data: fallbackRow, error: fallbackErr } = await supabaseAdmin
      .from('user_profiles')
      .select('id')
      .limit(1)
      .maybeSingle();
    if (!fallbackErr && fallbackRow?.id) {
      return String(fallbackRow.id);
    }
  } catch {
    // Ignore and keep in-memory store active
  }

  return null;
}

async function hydrateCuratedVideos(force = false): Promise<FounderCuratedVideo[]> {
  const now = Date.now();
  if (force || now - curatedHydratedAt > CURATED_CACHE_TTL_MS) {
    curatedHydratedAt = now;
    if (isSupabaseConfigured()) {
      try {
        const { data, error } = await supabaseAdmin
          .from('subscription_history')
          .select('event_type, details, created_at')
          .in('event_type', ['CURATED_TOPIC_VIDEO', 'CURATED_TOPIC_VIDEO_DELETED'])
          .order('created_at', { ascending: true })
          .limit(600);

        if (!error && Array.isArray(data)) {
          const rebuilt = new Map<string, FounderCuratedVideo>();
          const deleted = new Set<string>();
          for (const row of data) {
            const details = (row.details || {}) as Record<string, unknown>;
            if (row.event_type === 'CURATED_TOPIC_VIDEO_DELETED') {
              const delId = String(details.id || '').trim();
              if (delId) {
                deleted.add(delId);
                rebuilt.delete(delId);
              }
              continue;
            }
            const id = String(details.id || '').trim();
            const videoId = String(details.videoId || '').trim();
            if (!id || !YOUTUBE_VIDEO_ID_RE.test(videoId) || deleted.has(id)) continue;
            const urls = buildVideoUrls(videoId);
            const rawDurationSecs =
              typeof details.durationSeconds === 'number' && Number.isFinite(details.durationSeconds)
                ? Math.floor(details.durationSeconds)
                : undefined;
            const rawDurationLabel =
              typeof details.durationLabel === 'string' && details.durationLabel.trim()
                ? details.durationLabel.trim().slice(0, 12)
                : rawDurationSecs
                  ? formatDurationLabel(rawDurationSecs)
                  : undefined;
            rebuilt.set(id, {
              id,
              videoId,
              courseCode: normalizeCourseCode(String(details.courseCode || '')),
              topicKeyword: String(details.topicKeyword || '').trim().slice(0, 140),
              title: String(details.title || 'Verified Study Video').trim().slice(0, 160),
              channelTitle: String(details.channelTitle || 'YouTube Educator').trim().slice(0, 100),
              summary: String(details.summary || '').trim().slice(0, 220),
              thumbnailUrl: urls.thumbnailUrl,
              embedUrl: urls.embedUrl,
              watchUrl: urls.watchUrl,
              durationSeconds: rawDurationSecs,
              durationLabel: rawDurationLabel,
              createdByEmail: String(details.createdByEmail || '').trim(),
              createdAt: String(details.createdAt || row.created_at || new Date().toISOString()),
            });
          }

          for (const id of deleted) {
            memoryDeletedCuratedIds.add(id);
            memoryCuratedVideos.delete(id);
          }
          for (const [id, item] of rebuilt.entries()) {
            if (!memoryDeletedCuratedIds.has(id)) {
              memoryCuratedVideos.set(id, item);
            }
          }
        }
      } catch (err) {
        if (!isMissingTableError(err as { code?: string; message?: string })) {
          console.warn(
            '[VideoService] Unable to hydrate curated videos from Supabase:',
            err instanceof Error ? err.message : String(err)
          );
        }
      }
    }
  }

  return Array.from(memoryCuratedVideos.values())
    .filter((item) => !memoryDeletedCuratedIds.has(item.id))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

function scoreCuratedMatch(
  video: FounderCuratedVideo,
  courseCode: string,
  topicTitle: string,
  courseTitle: string,
  subTopicTitle = ''
): number {
  const reqCode = compactCode(courseCode);
  const vidCode = compactCode(video.courseCode);
  const reqSubNorm = normalizeTopicText(subTopicTitle);
  const reqTopicNorm = normalizeTopicText(topicTitle);
  const reqCourseNorm = normalizeTopicText(courseTitle);
  const vidTopicNorm = normalizeTopicText(video.topicKeyword);
  const vidTitleNorm = normalizeTopicText(video.title);

  let score = 0;

  if (reqCode && vidCode) {
    if (reqCode === vidCode) {
      score += 40;
    } else if (reqCode.slice(0, 3) === vidCode.slice(0, 3)) {
      score += 8;
    } else {
      // Different explicit course code: only match if topic keyword is a very strong direct hit
      score -= 20;
    }
  } else if (vidCode && reqCourseNorm.includes(vidCode.toLowerCase())) {
    score += 25;
  }

  if (vidTopicNorm) {
    if (reqSubNorm && (reqSubNorm.includes(vidTopicNorm) || vidTopicNorm.includes(reqSubNorm))) {
      score += 75;
    } else if (reqTopicNorm && (reqTopicNorm.includes(vidTopicNorm) || vidTopicNorm.includes(reqTopicNorm))) {
      score += 60;
    } else {
      const reqKeywords = extractMeaningfulKeywords(`${subTopicTitle} ${topicTitle} ${courseTitle}`);
      const vidKeywords = extractMeaningfulKeywords(`${video.topicKeyword} ${video.title}`);
      if (reqKeywords.length > 0 && vidKeywords.length > 0) {
        const overlap = vidKeywords.filter((kw) => reqKeywords.includes(kw));
        score += overlap.length * 22;
      }
    }
  } else if (reqCode && vidCode && reqCode === vidCode) {
    // Course-wide overview video curated for this course code
    score += 18;
  }

  if ((reqSubNorm || reqTopicNorm) && vidTitleNorm) {
    const subWords = extractMeaningfulKeywords(subTopicTitle);
    const topicWords = extractMeaningfulKeywords(topicTitle);
    const subHits = subWords.filter((w) => vidTitleNorm.includes(w)).length;
    const titleHits = topicWords.filter((w) => vidTitleNorm.includes(w)).length;
    score += Math.min(subHits * 16 + titleHits * 10, 42);
  }

  return score;
}

async function fetchYouTubeOEmbed(videoId: string): Promise<{
  ok: boolean;
  title?: string;
  authorName?: string;
}> {
  if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) return { ok: false };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const target = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}`;
    const response = await fetch(target, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      return { ok: false };
    }
    const data = (await response.json().catch(() => null)) as {
      title?: string;
      author_name?: string;
    } | null;
    if (!data?.title) return { ok: false };
    return {
      ok: true,
      title: decodeHtmlEntities(String(data.title)).slice(0, 160),
      authorName: decodeHtmlEntities(String(data.author_name || 'YouTube Educator')).slice(0, 100),
    };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

async function lookupCachedYouTubeSearch(cacheKey: string): Promise<SuggestedVideoItem[] | null> {
  const now = Date.now();
  const mem = memorySearchCache.get(cacheKey);
  if (mem && now - new Date(mem.cachedAt).getTime() < SEARCH_CACHE_TTL_MS) {
    return mem.videos;
  }

  if (!isSupabaseConfigured()) return null;

  try {
    const cutoffIso = new Date(now - SEARCH_CACHE_TTL_MS).toISOString();
    const { data, error } = await supabaseAdmin
      .from('subscription_history')
      .select('details, created_at')
      .eq('event_type', 'YOUTUBE_SEARCH_CACHE')
      .gte('created_at', cutoffIso)
      .order('created_at', { ascending: false })
      .limit(200);

    if (error || !Array.isArray(data)) return null;

    for (const row of data) {
      const details = (row.details || {}) as Record<string, unknown>;
      if (String(details.cacheKey || '') !== cacheKey) continue;
      const rawVideos = Array.isArray(details.videos) ? details.videos : [];
      const sanitized: SuggestedVideoItem[] = [];
      for (const item of rawVideos) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const videoId = String(rec.videoId || '').trim();
        if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) continue;
        const rawSecs =
          typeof rec.durationSeconds === 'number' && Number.isFinite(rec.durationSeconds)
            ? Math.floor(rec.durationSeconds)
            : undefined;
        if (!isAllowedStudyDuration(rawSecs)) continue;
        const durationLabel =
          typeof rec.durationLabel === 'string' && rec.durationLabel.trim()
            ? rec.durationLabel.trim().slice(0, 12)
            : rawSecs
              ? formatDurationLabel(rawSecs)
              : undefined;
        const urls = buildVideoUrls(videoId);
        sanitized.push({
          id: `yt-${videoId}`,
          videoId,
          title: String(rec.title || 'Educational Video').slice(0, 160),
          channelTitle: String(rec.channelTitle || 'YouTube').slice(0, 100),
          summary: String(rec.summary || '').slice(0, 220),
          thumbnailUrl: urls.thumbnailUrl,
          embedUrl: urls.embedUrl,
          watchUrl: urls.watchUrl,
          durationSeconds: rawSecs,
          durationLabel,
          source: 'youtube_api',
        });
      }
      if (sanitized.length > 0) {
        memorySearchCache.set(cacheKey, {
          cacheKey,
          query: String(details.query || ''),
          videos: sanitized,
          cachedAt: String(row.created_at || new Date().toISOString()),
        });
        return sanitized;
      }
    }
  } catch {
    // Ignore cache read failures
  }

  return null;
}

async function persistCachedYouTubeSearch(
  cacheKey: string,
  query: string,
  videos: SuggestedVideoItem[]
): Promise<void> {
  const cachedAt = new Date().toISOString();
  memorySearchCache.set(cacheKey, { cacheKey, query, videos, cachedAt });

  if (!isSupabaseConfigured() || videos.length === 0) return;

  try {
    const profileId = await resolvePersistenceProfileId();
    if (!profileId) return;
    await supabaseAdmin.from('subscription_history').insert({
      user_id: profileId,
      event_type: 'YOUTUBE_SEARCH_CACHE',
      details: {
        cacheKey,
        query,
        videos: videos.map((v) => ({
          videoId: v.videoId,
          title: v.title,
          channelTitle: v.channelTitle,
          summary: v.summary,
          durationSeconds: v.durationSeconds,
          durationLabel: v.durationLabel,
        })),
        cachedAt,
      },
    });
  } catch {
    // Non-fatal cache write failure
  }
}

async function fetchYouTubeDurationsBatch(
  videoIds: string[],
  apiKey: string
): Promise<Map<string, { durationSeconds: number; durationLabel: string }>> {
  const map = new Map<string, { durationSeconds: number; durationLabel: string }>();
  if (!videoIds.length || !apiKey) return map;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.searchParams.set('part', 'contentDetails');
    url.searchParams.set('id', videoIds.slice(0, 12).join(','));
    url.searchParams.set('key', apiKey);

    const response = await fetch(url.toString(), {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return map;

    const payload = (await response.json().catch(() => null)) as {
      items?: Array<{ id?: string; contentDetails?: { duration?: string } }>;
    } | null;

    for (const item of payload?.items || []) {
      const id = String(item?.id || '').trim();
      const iso = String(item?.contentDetails?.duration || '');
      const secs = parseIsoDurationToSeconds(iso);
      if (id && secs !== null) {
        map.set(id, {
          durationSeconds: secs,
          durationLabel: formatDurationLabel(secs),
        });
      }
    }
  } catch {
    // Keep empty map if duration metadata call times out
  } finally {
    clearTimeout(timer);
  }
  return map;
}

async function searchYouTubeApiVerified(query: string): Promise<SuggestedVideoItem[]> {
  const apiKey = (process.env.YOUTUBE_API_KEY || '').trim();
  if (!isYouTubeApiConfigured() || !apiKey) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url = new URL('https://www.googleapis.com/youtube/v3/search');
    url.searchParams.set('part', 'snippet');
    url.searchParams.set('type', 'video');
    url.searchParams.set('videoEmbeddable', 'true');
    url.searchParams.set('videoDuration', 'medium'); // 4 to 20 minutes — naturally avoids Shorts & 1hr+ lectures
    url.searchParams.set('safeSearch', 'strict');
    url.searchParams.set('relevanceLanguage', 'en');
    url.searchParams.set('maxResults', '8');
    url.searchParams.set('q', query);
    url.searchParams.set('key', apiKey);

    const response = await fetch(url.toString(), {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      console.warn(`[VideoService] YouTube API returned HTTP ${response.status}`);
      return [];
    }

    const data = (await response.json().catch(() => null)) as {
      items?: Array<{
        id?: { videoId?: string };
        snippet?: {
          title?: string;
          channelTitle?: string;
          description?: string;
        };
      }>;
    } | null;

    const items = Array.isArray(data?.items) ? data.items : [];
    const candidates: SuggestedVideoItem[] = [];
    const seen = new Set<string>();

    for (const item of items) {
      const videoId = String(item?.id?.videoId || '').trim();
      if (!YOUTUBE_VIDEO_ID_RE.test(videoId) || seen.has(videoId)) continue;
      seen.add(videoId);
      const urls = buildVideoUrls(videoId);
      candidates.push({
        id: `yt-${videoId}`,
        videoId,
        title: decodeHtmlEntities(String(item?.snippet?.title || 'Study Explanation Video')).slice(0, 160),
        channelTitle: decodeHtmlEntities(String(item?.snippet?.channelTitle || 'YouTube Educator')).slice(0, 100),
        summary: decodeHtmlEntities(String(item?.snippet?.description || '')).slice(0, 200),
        thumbnailUrl: urls.thumbnailUrl,
        embedUrl: urls.embedUrl,
        watchUrl: urls.watchUrl,
        source: 'youtube_api',
      });
    }

    if (candidates.length === 0) return [];

    // Fetch exact durations in 1 cheap batch call (1 quota unit) and strictly filter out <1 min & >20 mins
    const durations = await fetchYouTubeDurationsBatch(
      candidates.map((c) => c.videoId),
      apiKey
    );

    const filtered: SuggestedVideoItem[] = [];
    for (const video of candidates) {
      const dur = durations.get(video.videoId);
      if (dur) {
        if (!isAllowedStudyDuration(dur.durationSeconds)) {
          continue;
        }
        filtered.push({
          ...video,
          durationSeconds: dur.durationSeconds,
          durationLabel: dur.durationLabel,
        });
      } else {
        // videoDuration=medium already filters 4-20 min if contentDetails lookup fails
        filtered.push(video);
      }
      if (filtered.length >= 3) break;
    }

    return filtered;
  } catch (err) {
    console.warn(
      '[VideoService] YouTube search failed:',
      err instanceof Error ? err.message : String(err)
    );
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function handleSuggestTopicVideos(req: Request, res: Response) {
  const clientIp =
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket?.remoteAddress ||
    'unknown';
  if (isSuggestRateLimited(clientIp)) {
    return res.status(429).json({
      ok: false,
      error: 'Too many video lookups right now. Please wait a minute and try again.',
    });
  }

  const courseCode = normalizeCourseCode(String(req.query.courseCode || ''));
  const topicTitle = String(req.query.topicTitle || '').trim().slice(0, 140);
  const subTopicTitle = String(req.query.subTopicTitle || '').trim().slice(0, 140);
  const courseTitle = String(req.query.courseTitle || '').trim().slice(0, 140);

  if (!subTopicTitle && !topicTitle && !courseTitle && !courseCode) {
    return res.status(400).json({
      ok: false,
      error: 'Provide a subTopicTitle, topicTitle, courseTitle, or courseCode.',
    });
  }

  const primaryFocus = subTopicTitle || topicTitle || courseTitle || courseCode;
  const searchQueryParts = [
    subTopicTitle,
    topicTitle &&
    (!subTopicTitle || !normalizeTopicText(subTopicTitle).includes(normalizeTopicText(topicTitle)))
      ? topicTitle
      : '',
    courseTitle &&
    !normalizeTopicText(primaryFocus).includes(normalizeTopicText(courseTitle)) &&
    !normalizeTopicText(topicTitle).includes(normalizeTopicText(courseTitle))
      ? courseTitle
      : '',
    'explained simply',
  ].filter(Boolean);
  const searchQuery = searchQueryParts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 160);
  const youtubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`;

  // 1. Check Founder-curated verified videos first (respecting 1–20 min filter if duration is recorded)
  const curatedAll = await hydrateCuratedVideos();
  const matchedCurated = curatedAll
    .filter((video) => isAllowedStudyDuration(video.durationSeconds))
    .map((video) => ({
      video,
      score: scoreCuratedMatch(video, courseCode, topicTitle, courseTitle, subTopicTitle),
    }))
    .filter((entry) => entry.score >= 30)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map<SuggestedVideoItem>(({ video }) => ({
      id: video.id,
      videoId: video.videoId,
      title: video.title,
      channelTitle: video.channelTitle,
      summary: video.summary,
      thumbnailUrl: video.thumbnailUrl,
      embedUrl: video.embedUrl,
      watchUrl: video.watchUrl,
      durationSeconds: video.durationSeconds,
      durationLabel: video.durationLabel,
      source: 'curated',
      courseCode: video.courseCode,
      topicKeyword: video.topicKeyword,
      createdAt: video.createdAt,
    }));

  const combined: SuggestedVideoItem[] = [...matchedCurated];
  const seenIds = new Set(combined.map((v) => v.videoId));
  let source: 'curated' | 'youtube_cache' | 'youtube_api' | 'search_fallback' =
    matchedCurated.length > 0 ? 'curated' : 'search_fallback';

  // 2. Supplement with cached or live YouTube Data API v3 results when fewer than 3 curated videos match
  if (combined.length < 3) {
    const cacheTarget = subTopicTitle ? `${topicTitle} ${subTopicTitle}` : primaryFocus;
    const cacheKey = `v2::${compactCode(courseCode) || 'GENERAL'}::${normalizeTopicText(cacheTarget).slice(0, 96)}`;
    let ytVideos = await lookupCachedYouTubeSearch(cacheKey);
    let fromLiveApi = false;

    if (!ytVideos && isYouTubeApiConfigured()) {
      ytVideos = await searchYouTubeApiVerified(searchQuery);
      fromLiveApi = true;
      if (ytVideos.length > 0) {
        await persistCachedYouTubeSearch(cacheKey, searchQuery, ytVideos);
      }
    }

    if (ytVideos && ytVideos.length > 0) {
      for (const item of ytVideos) {
        if (!isAllowedStudyDuration(item.durationSeconds)) continue;
        if (!seenIds.has(item.videoId) && combined.length < 4) {
          seenIds.add(item.videoId);
          combined.push(item);
        }
      }
      if (matchedCurated.length === 0) {
        source = fromLiveApi ? 'youtube_api' : 'youtube_cache';
      }
    }
  }

  return res.json({
    ok: true,
    source,
    youtubeApiConfigured: isYouTubeApiConfigured(),
    durationPolicy: '1-20 min (Shorts and >20 min lectures filtered out)',
    subTopicTitle: subTopicTitle || undefined,
    query: searchQuery,
    youtubeSearchUrl,
    videos: combined,
  });
}

export async function handleAdminListCuratedVideos(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  const videos = await hydrateCuratedVideos(true);
  return res.json({
    ok: true,
    youtubeApiConfigured: isYouTubeApiConfigured(),
    videos,
  });
}

export async function handleAdminUpsertCuratedVideo(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  const body = (req.body || {}) as {
    youtubeUrl?: string;
    videoId?: string;
    courseCode?: string;
    topicKeyword?: string;
    title?: string;
    channelTitle?: string;
    summary?: string;
  };

  const extractedId = extractYouTubeVideoId(String(body.youtubeUrl || body.videoId || ''));
  if (!extractedId) {
    return res.status(400).json({
      error: 'Enter a valid YouTube link (e.g. https://www.youtube.com/watch?v=... or youtu.be/...) or 11-character video ID.',
    });
  }

  const courseCode = normalizeCourseCode(String(body.courseCode || ''));
  const topicKeyword = String(body.topicKeyword || '').trim().slice(0, 140);
  if (!courseCode && !topicKeyword) {
    return res.status(400).json({
      error: 'Specify at least a Course Code (e.g. BIO 101) or a Topic Keyword so ApexStudy knows where to recommend this video.',
    });
  }

  // Verify the YouTube video is real & embeddable via free official oEmbed
  const oembed = await fetchYouTubeOEmbed(extractedId);
  const finalTitle = String(body.title || '').trim().slice(0, 160) || oembed.title || '';
  if (!finalTitle) {
    return res.status(400).json({
      error: 'Could not verify that YouTube video automatically. Check that the video is public and embeddable, or provide a clear title.',
    });
  }

  const finalChannel =
    String(body.channelTitle || '').trim().slice(0, 100) || oembed.authorName || 'YouTube Educator';
  const finalSummary = String(body.summary || '').trim().slice(0, 220);
  const urls = buildVideoUrls(extractedId);
  const record: FounderCuratedVideo = {
    id: crypto.randomUUID(),
    videoId: extractedId,
    courseCode,
    topicKeyword,
    title: finalTitle,
    channelTitle: finalChannel,
    summary: finalSummary,
    thumbnailUrl: urls.thumbnailUrl,
    embedUrl: urls.embedUrl,
    watchUrl: urls.watchUrl,
    createdByEmail: founderCheck.email,
    createdAt: new Date().toISOString(),
  };

  memoryCuratedVideos.set(record.id, record);
  memoryDeletedCuratedIds.delete(record.id);

  if (isSupabaseConfigured()) {
    try {
      const profileId = await resolvePersistenceProfileId(founderCheck.clerkUserId);
      if (profileId) {
        await supabaseAdmin.from('subscription_history').insert({
          user_id: profileId,
          event_type: 'CURATED_TOPIC_VIDEO',
          details: {
            id: record.id,
            videoId: record.videoId,
            courseCode: record.courseCode,
            topicKeyword: record.topicKeyword,
            title: record.title,
            channelTitle: record.channelTitle,
            summary: record.summary,
            createdByEmail: record.createdByEmail,
            createdAt: record.createdAt,
          },
        });
      }
    } catch (err) {
      console.warn(
        '[VideoService] Failed to persist curated video to Supabase (kept in memory):',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return res.json({
    ok: true,
    verifiedViaOEmbed: oembed.ok,
    video: record,
  });
}

export async function handleAdminDeleteCuratedVideo(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  const id = String(req.params.id || '').trim();
  if (!id || id.length > 80) {
    return res.status(400).json({ error: 'Invalid video ID.' });
  }

  memoryDeletedCuratedIds.add(id);
  memoryCuratedVideos.delete(id);

  if (isSupabaseConfigured()) {
    try {
      const profileId = await resolvePersistenceProfileId(founderCheck.clerkUserId);
      if (profileId) {
        await supabaseAdmin.from('subscription_history').insert({
          user_id: profileId,
          event_type: 'CURATED_TOPIC_VIDEO_DELETED',
          details: {
            id,
            deletedByEmail: founderCheck.email,
            deletedAt: new Date().toISOString(),
          },
        });
      }
    } catch (err) {
      console.warn(
        '[VideoService] Failed to persist curated video deletion:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return res.json({ ok: true, deleted: true, id });
}
