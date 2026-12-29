import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  deleteFounderCuratedVideoApi,
  fetchFounderCuratedVideosApi,
  FounderCuratedVideoRecord,
  saveFounderCuratedVideoApi,
} from '../lib/api';

const PRESET_COURSE_CODES = [
  'BIO 101',
  'PBB 111',
  'CHM 101',
  'PHY 101',
  'MTH 101',
  'GST 111',
  'CSC 101',
  'ECO 101',
];

export function FounderVideosManager() {
  const [videos, setVideos] = useState<FounderCuratedVideoRecord[]>([]);
  const [youtubeApiConfigured, setYoutubeApiConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [courseCode, setCourseCode] = useState('BIO 101');
  const [topicKeyword, setTopicKeyword] = useState('');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadCurated = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchFounderCuratedVideosApi();
      setVideos(res.videos || []);
      setYoutubeApiConfigured(Boolean(res.youtubeApiConfigured));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load curated videos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCurated();
  }, [loadCurated]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const res = await saveFounderCuratedVideoApi({
        youtubeUrl: youtubeUrl.trim(),
        courseCode: courseCode.trim(),
        topicKeyword: topicKeyword.trim(),
        title: title.trim() || undefined,
        summary: summary.trim() || undefined,
      });
      setVideos((prev) => [res.video, ...prev]);
      setYoutubeUrl('');
      setTopicKeyword('');
      setTitle('');
      setSummary('');
      setNotice(
        res.verifiedViaOEmbed
          ? `Added & verified "${res.video.title}" via YouTube.`
          : `Added "${res.video.title}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save curated video.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError('');
    setNotice('');
    setDeletingId(id);
    try {
      await deleteFounderCuratedVideoApi(id);
      setVideos((prev) => prev.filter((v) => v.id !== id));
      setNotice('Removed curated video.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete curated video.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4 sm:p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span
              className="material-symbols-outlined text-[19px] text-light-secondary dark:text-dark-secondary"
              aria-hidden="true"
            >
              smart_display
            </span>
            <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Curated Topic Videos (₦0 Cost)
            </h3>
          </div>
          <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Pin verified YouTube explanations for any Prepared Course or topic. Leave Title blank to auto-fetch it from YouTube.
          </p>
        </div>

        <span
          className={`rounded-full px-2.5 py-1 font-label text-[11px] ${
            youtubeApiConfigured
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant'
          }`}
        >
          {youtubeApiConfigured ? 'Auto YouTube Search: Active' : 'Manual Curated + Search Link Mode'}
        </span>
      </div>

      {/* Add Curated Video Form */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="rounded-DEFAULT border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface-container-low/60 dark:bg-dark-surface-container p-3.5 sm:p-4 grid grid-cols-1 sm:grid-cols-2 gap-3"
      >
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
            YouTube Link or Video ID
          </span>
          <input
            type="text"
            required
            value={youtubeUrl}
            onChange={(e) => setYoutubeUrl(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
            className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-sm sm:text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
            Course Code
          </span>
          <input
            type="text"
            list="apexstudy-preset-courses"
            value={courseCode}
            onChange={(e) => setCourseCode(e.target.value)}
            placeholder="e.g. BIO 101"
            className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-sm sm:text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
          />
          <datalist id="apexstudy-preset-courses">
            {PRESET_COURSE_CODES.map((code) => (
              <option key={code} value={code} />
            ))}
          </datalist>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
            Topic Keyword (optional for course-wide)
          </span>
          <input
            type="text"
            value={topicKeyword}
            onChange={(e) => setTopicKeyword(e.target.value)}
            placeholder="e.g. Cell Theory, Stoichiometry, Limits"
            className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-sm sm:text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
            Custom Title (optional — auto-filled from YouTube)
          </span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Leave empty to auto-fetch real YouTube title"
            className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-sm sm:text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
            What students will learn (optional)
          </span>
          <input
            type="text"
            maxLength={200}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="e.g. Clear 8-min visual breakdown with diagrams"
            className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-sm sm:text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
          />
        </label>

        <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Every link is verified via YouTube before saving — students play it directly inside Study Space.
          </span>
          <button
            type="submit"
            disabled={saving || !youtubeUrl.trim()}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-1.5 font-label text-xs hover:opacity-95 disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              add_circle
            </span>
            <span>{saving ? 'Verifying & saving...' : 'Add verified video'}</span>
          </button>
        </div>
      </form>

      {notice && (
        <p role="status" className="font-body text-xs text-light-primary dark:text-dark-primary">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="font-body text-xs text-light-error dark:text-red-300">
          {error}
        </p>
      )}

      {/* Curated Videos List */}
      {loading ? (
        <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Loading curated videos...
        </p>
      ) : videos.length === 0 ? (
        <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          No curated videos pinned yet. Paste a great YouTube lecture link above and it will immediately appear inside students&apos; Watch Video drawer for that course/topic.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {videos.map((video) => (
            <div
              key={video.id}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container p-3 flex gap-3 items-start"
            >
              <a
                href={video.watchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-24 sm:w-28 aspect-video rounded overflow-hidden bg-black/10 shrink-0 block"
              >
                <img
                  src={video.thumbnailUrl}
                  alt={video.title}
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
              </a>
              <div className="min-w-0 flex-1 flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {video.courseCode && (
                    <span className="rounded-full bg-light-primary/10 dark:bg-dark-primary/20 text-light-primary dark:text-dark-primary px-2 py-0.5 font-mono text-[10px]">
                      {video.courseCode}
                    </span>
                  )}
                  {video.topicKeyword && (
                    <span className="rounded-full bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant px-2 py-0.5 font-body text-[10px] truncate max-w-[160px]">
                      {video.topicKeyword}
                    </span>
                  )}
                </div>
                <h4 className="font-label text-xs text-light-on-surface dark:text-dark-on-surface line-clamp-2 leading-snug">
                  {video.title}
                </h4>
                <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                  {video.channelTitle}
                </span>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <a
                    href={video.watchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-label text-[11px] text-light-primary dark:text-dark-primary hover:underline"
                  >
                    Preview
                  </a>
                  <button
                    type="button"
                    disabled={deletingId === video.id}
                    onClick={() => void handleDelete(video.id)}
                    className="font-label text-[11px] text-light-error dark:text-red-300 hover:underline disabled:opacity-50"
                  >
                    {deletingId === video.id ? 'Removing...' : 'Remove'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
