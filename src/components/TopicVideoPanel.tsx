import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  fetchTopicVideosApi,
  SuggestedTopicVideo,
  TopicVideoSuggestionsResponse,
} from '../lib/api';

const SAFE_YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

interface TopicVideoPanelProps {
  courseCode?: string;
  courseTitle: string;
  topicTitle?: string;
  subTopicTitle?: string;
  compact?: boolean;
  onConnectToNotes?: (videoTitle: string, subTopicLabel: string) => void;
  onTestMeOnThis?: (subTopicLabel: string) => void;
}

export function TopicVideoPanel({
  courseCode,
  courseTitle,
  topicTitle,
  subTopicTitle,
  compact = false,
  onConnectToNotes,
  onTestMeOnThis,
}: TopicVideoPanelProps) {
  const effectiveSubTopic = (subTopicTitle || '').trim();
  const effectiveTopic = (topicTitle || courseTitle || '').trim();
  const displayFocus = effectiveSubTopic || effectiveTopic || courseTitle;

  const [customQuery, setCustomQuery] = useState(displayFocus);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<TopicVideoSuggestionsResponse | null>(null);
  const [playingVideo, setPlayingVideo] = useState<SuggestedTopicVideo | null>(null);

  const loadVideos = useCallback(
    async (queryTopic: string, querySubTopic: string) => {
      setLoading(true);
      setError('');
      try {
        const res = await fetchTopicVideosApi({
          courseCode,
          topicTitle: queryTopic || effectiveTopic,
          subTopicTitle: querySubTopic || undefined,
          courseTitle,
        });
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load video suggestions.');
      } finally {
        setLoading(false);
      }
    },
    [courseCode, courseTitle, effectiveTopic]
  );

  useEffect(() => {
    setCustomQuery(displayFocus);
    setPlayingVideo(null);
    void loadVideos(effectiveTopic, effectiveSubTopic);
  }, [displayFocus, effectiveSubTopic, effectiveTopic, loadVideos]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPlayingVideo(null);
    const trimmed = customQuery.trim();
    void loadVideos(effectiveTopic, trimmed || effectiveSubTopic);
  };

  const validPlayingId =
    playingVideo && SAFE_YT_ID_RE.test(playingVideo.videoId) ? playingVideo.videoId : null;

  const renderMasteryButtons = (videoTitle?: string) => {
    if (!onConnectToNotes && !onTestMeOnThis) return null;
    return (
      <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-stretch sm:items-center gap-2 pt-2.5 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
        {onConnectToNotes && (
          <button
            type="button"
            onClick={() => onConnectToNotes(videoTitle || displayFocus, displayFocus)}
            className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-primary/40 dark:border-dark-primary/45 bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-4 py-1.5 font-label text-label-sm text-light-primary dark:text-dark-primary hover:bg-light-primary/[0.06] dark:hover:bg-dark-primary/15 transition-colors whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px] shrink-0" aria-hidden="true">
              description
            </span>
            <span>Connect to my notes</span>
          </button>
        )}
        {onTestMeOnThis && (
          <button
            type="button"
            onClick={() => onTestMeOnThis(displayFocus)}
            className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-sm hover:opacity-95 transition-opacity whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px] shrink-0" aria-hidden="true">
              quiz
            </span>
            <span>Test me on this</span>
          </button>
        )}
      </div>
    );
  };

  return (
    <div className={`flex flex-col ${compact ? 'gap-3' : 'gap-4'} min-w-0 max-w-full`}>
      {!compact && (
        <div className="rounded-DEFAULT border border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface-container-low/70 dark:bg-dark-surface-container p-3.5 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className="material-symbols-outlined text-[18px] text-light-secondary dark:text-dark-secondary"
                aria-hidden="true"
              >
                smart_display
              </span>
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Sub-Topic Video Explanations
              </span>
            </div>
            <span className="rounded-full bg-light-surface-container dark:bg-dark-surface-container-high px-2.5 py-0.5 font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              1–20 min only
            </span>
          </div>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Focused explanations for{' '}
            <strong className="font-medium text-light-on-surface dark:text-dark-on-surface">
              {displayFocus}
            </strong>
            . Shorts (&lt;1 min) and long lectures (&gt;20 min) are automatically filtered out.
          </p>

          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 pt-1 min-w-0">
            <input
              type="text"
              value={customQuery}
              onChange={(e) => setCustomQuery(e.target.value)}
              placeholder="Refine sub-topic (e.g. Osmosis, Eigenvalues)..."
              className="flex-1 min-w-0 min-h-[40px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3.5 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading}
              className="min-h-[40px] inline-flex items-center justify-center rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-sm hover:opacity-95 disabled:opacity-50 shrink-0 whitespace-nowrap"
            >
              Find
            </button>
          </form>
        </div>
      )}

      {/* Inline Privacy-Enhanced YouTube Player + Direct Mastery Loop Buttons */}
      {playingVideo && validPlayingId && (
        <div className="rounded-md overflow-hidden border border-light-primary/40 dark:border-dark-primary/40 bg-light-surface-container-lowest dark:bg-dark-surface-container flex flex-col">
          <div className="relative w-full aspect-video bg-black">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${validPlayingId}?rel=0&modestbranding=1`}
              title={playingVideo.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="absolute inset-0 w-full h-full border-0"
            />
          </div>
          <div className="p-3.5 flex flex-col gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface leading-snug break-words">
                  {playingVideo.title}
                </h3>
                <div className="flex flex-wrap items-center gap-2 mt-0.5">
                  <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {playingVideo.channelTitle}
                  </span>
                  {playingVideo.durationLabel && (
                    <span className="rounded bg-light-surface-container dark:bg-dark-surface-container-high px-1.5 py-0.5 font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                      {playingVideo.durationLabel}
                    </span>
                  )}
                  <a
                    href={playingVideo.watchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 font-label text-xs text-light-primary dark:text-dark-primary hover:underline"
                  >
                    <span>YouTube</span>
                    <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                      open_in_new
                    </span>
                  </a>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPlayingVideo(null)}
                aria-label="Close video player"
                className="inline-flex items-center justify-center w-9 h-9 -mr-1 -mt-1 rounded-full text-light-on-surface-variant hover:bg-light-surface-container shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            {/* Mastery Loop directly underneath the player */}
            {renderMasteryButtons(playingVideo.title)}
          </div>
        </div>
      )}

      {loading && (
        <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant p-4 flex items-center gap-2.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <span
            className="material-symbols-outlined text-[18px] animate-spin text-light-primary dark:text-dark-primary"
            aria-hidden="true"
          >
            progress_activity
          </span>
          <span className="font-body text-body-sm">
            Finding 1–20 min videos for {displayFocus}...
          </span>
        </div>
      )}

      {error && !loading && (
        <div
          role="alert"
          className="rounded-DEFAULT border border-light-error/30 bg-light-error-container/40 p-3 font-body text-body-sm text-light-error dark:text-red-300"
        >
          {error}
        </div>
      )}

      {!loading && data && data.videos.length > 0 && (
        <div
          className={
            compact
              ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
              : 'flex flex-col gap-3'
          }
        >
          {data.videos.map((video) => {
            if (!SAFE_YT_ID_RE.test(video.videoId)) return null;
            const isPlaying = playingVideo?.videoId === video.videoId;
            return (
              <article
                key={video.id}
                className={`rounded-md border overflow-hidden transition-colors flex flex-col justify-between ${
                  isPlaying
                    ? 'border-light-primary dark:border-dark-primary bg-light-primary/[0.04] dark:bg-dark-primary/10'
                    : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setPlayingVideo(video)}
                  className="w-full text-left group"
                >
                  <div className="relative aspect-video w-full bg-light-surface-container dark:bg-dark-surface-container overflow-hidden">
                    <img
                      src={video.thumbnailUrl}
                      alt={video.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                    />
                    <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors flex items-center justify-center">
                      <span className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-black/75 text-white shadow-md">
                        <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                          play_arrow
                        </span>
                      </span>
                    </div>
                    <span className="absolute top-2 left-2 rounded-full bg-black/75 text-white px-2 py-0.5 font-label text-[10px]">
                      {video.source === 'curated' ? 'ApexStudy Pick' : 'Verified'}
                    </span>
                    <span className="absolute bottom-2 right-2 rounded bg-black/85 text-white px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
                      {video.durationLabel || '1–20 min'}
                    </span>
                  </div>
                </button>

                <div className="p-3 flex flex-col gap-2 flex-1 justify-between">
                  <div className="flex flex-col gap-0.5">
                    <h4 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface leading-snug line-clamp-2">
                      {video.title}
                    </h4>
                    <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      {video.channelTitle}
                    </span>
                  </div>

                  {!compact && video.summary && (
                    <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2">
                      {video.summary}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setPlayingVideo(video)}
                      className="min-h-[36px] inline-flex items-center gap-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 py-1 font-label text-xs hover:opacity-95 whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        play_circle
                      </span>
                      <span>{isPlaying ? 'Playing' : 'Play'}</span>
                    </button>
                    <a
                      href={video.watchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1 font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container whitespace-nowrap"
                    >
                      <span>YouTube</span>
                      <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                        open_in_new
                      </span>
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Show Mastery Loop actions below compact list even before tapping Play, or on fallback */}
      {!loading && data && data.videos.length > 0 && !playingVideo && (onConnectToNotes || onTestMeOnThis) && (
        <div className="rounded-DEFAULT bg-light-surface-container-low/70 dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 px-3 py-2.5">
          {renderMasteryButtons(data.videos[0]?.title)}
        </div>
      )}

      {!loading && data && data.videos.length === 0 && (
        <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low p-3.5 flex flex-col gap-3">
          <div className="flex items-start gap-2.5">
            <span
              className="material-symbols-outlined text-[20px] text-light-primary dark:text-dark-primary shrink-0 mt-0.5"
              aria-hidden="true"
            >
              ondemand_video
            </span>
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Quick YouTube videos on {displayFocus}
              </span>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Open a focused YouTube search for this sub-topic, then connect it back to your notes or test yourself right here.
              </p>
            </div>
          </div>

          <a
            href={data.youtubeSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-2 font-label text-label-sm hover:opacity-95"
          >
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              play_circle
            </span>
            <span>Search YouTube for this sub-topic</span>
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              open_in_new
            </span>
          </a>

          {renderMasteryButtons(displayFocus)}
        </div>
      )}

      {!loading && data && data.videos.length > 0 && !compact && (
        <a
          href={data.youtubeSearchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary hover:bg-light-surface-container-low"
        >
          <span>Explore more on YouTube</span>
          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
            open_in_new
          </span>
        </a>
      )}
    </div>
  );
}
