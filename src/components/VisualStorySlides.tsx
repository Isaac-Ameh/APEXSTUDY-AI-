import { TouchEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CompareMatrixPayload,
  DiagramPayload,
  TimelinePayload,
  VisualPayload,
} from '../types';
import { useSpeechReader } from '../lib/speechReader';
import { RichInlineText, stripMarkdownForPlainText } from './MathText';
import { InteractiveVisualCard } from './InteractiveVisualCard';
import { DiagramCard } from './DiagramCard';
import { CompareMatrixBlock, TimelineProcessBlock } from './InteractiveStudyBlocks';

export type StorySlideKind = 'gist' | 'concept' | 'steps' | 'warning' | 'check' | 'visual';

export type SlideVisualAttachment =
  | { type: 'visual'; payload: VisualPayload }
  | { type: 'diagram'; payload: DiagramPayload }
  | { type: 'compare'; payload: CompareMatrixPayload }
  | { type: 'timeline'; payload: TimelinePayload };

export interface StorySlide {
  id: string;
  kind: StorySlideKind;
  badge: string;
  title: string;
  points: string[];
  visual?: SlideVisualAttachment;
  takeaway?: string;
}

const BARE_LATEX_COMMAND_RE =
  /\\(?:frac|sqrt|Delta|Gamma|Lambda|Sigma|Omega|alpha|beta|gamma|delta|theta|lambda|mu|pi|sigma|omega|pm|mp|times|cdot|div|leq|geq|neq|approx|equiv|Rightarrow|rightarrow|Leftarrow|leftrightarrow|sum|int|prod|lim|infty|partial|nabla|vec|hat|bar|overline|underline|text|mathrm|mathbf|left|right|begin|end)\b/;

function safeParseSlideJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Merge multi-line $$...$$ and \[...\] display math blocks into single-line $$...$$ tokens
 * BEFORE line-by-line slide parsing so KaTeX delimiters are never lost across lines.
 */
function mergeMultilineMathBlocks(markdown: string): string {
  return markdown
    .replace(/\$\$([\s\S]*?)\$\$/g, (_match, inner: string) => {
      const compact = inner.replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
      return compact ? `\n$$${compact}$$\n` : '';
    })
    .replace(/\\\[([\s\S]*?)\\\]/g, (_match, inner: string) => {
      const compact = inner.replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
      return compact ? `\n$$${compact}$$\n` : '';
    });
}

function cleanLineForCard(line: string): string {
  const cleaned = line
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/^\s*[-*+•]\s+/, '')
    .replace(/^\s*\d+[.)]\s+/, '')
    .replace(/^\s*>\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  // Drop stray delimiter-only fragments if any remain
  if (cleaned === '$$' || cleaned === '$' || cleaned === '\\[' || cleaned === '\\]') {
    return '';
  }

  // If a line contains raw LaTeX commands without any math delimiters, wrap cleanly for KaTeX
  const hasMathDelimiters =
    cleaned.includes('$') || cleaned.includes('\\(') || cleaned.includes('\\[');
  if (!hasMathDelimiters && BARE_LATEX_COMMAND_RE.test(cleaned)) {
    return `$$${cleaned}$$`;
  }

  return cleaned;
}

function stripMathForSpeech(text: string): string {
  return stripMarkdownForPlainText(
    text
      .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
      .replace(/\\\[([\s\S]*?)\\\]/g, '$1')
      .replace(/\\\(([\s\S]*?)\\\)/g, '$1')
      .replace(/\$([^$]+)\$/g, '$1')
      .replace(/\\[a-zA-Z]+/g, ' ')
      .replace(/[{}]/g, '')
  );
}

function isDisplayMathPoint(point: string): boolean {
  const trimmed = point.trim();
  return (
    (trimmed.startsWith('$$') && trimmed.endsWith('$$')) ||
    (trimmed.startsWith('\\[') && trimmed.endsWith('\\]'))
  );
}

function isLeadInFragment(point: string): boolean {
  const trimmed = point.trim();
  if (!trimmed || trimmed.length > 110 || isDisplayMathPoint(trimmed)) return false;
  return (
    trimmed.endsWith(':') ||
    /\b(?:as|is|equals|becomes|gives|yields|where|by|follows|form|equation|formula)\s*$/i.test(trimmed)
  );
}

function classifySlideKind(heading: string, bodyText: string, index: number): StorySlideKind {
  const combined = `${heading} ${bodyText}`.toLowerCase();
  if (
    /common mistake|watch out|exam trap|caution|warning|pitfall|don['’]t confuse|avoid|remember this/i.test(
      combined
    )
  ) {
    return 'warning';
  }
  if (
    /quick check|understanding check|check your|practice question|your turn|try this|self-check|mini quiz/i.test(
      combined
    )
  ) {
    return 'check';
  }
  if (
    /step|how it works|process|procedure|mechanism|worked example|calculation|formula|stages|pathway|method|solve/i.test(
      combined
    )
  ) {
    return 'steps';
  }
  if (index === 0) {
    return 'gist';
  }
  return 'concept';
}

function badgeForKind(kind: StorySlideKind): string {
  switch (kind) {
    case 'gist':
      return 'The Big Idea';
    case 'steps':
      return 'Step-by-Step';
    case 'warning':
      return 'Exam Watchout';
    case 'check':
      return 'Quick Check';
    case 'visual':
      return 'Visual Diagram';
    default:
      return 'Key Concept';
  }
}

function splitToConcisePoints(blockLines: string[]): string[] {
  const rawPoints: string[] = [];
  for (const rawLine of blockLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^[-*_]{3,}$/.test(trimmed)) continue;

    // Skip markdown table separator rows
    if (/^\|?[\s:-]+\|[\s|:-]+$/.test(trimmed)) continue;

    // Convert markdown table rows cleanly into readable comparisons
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const cells = trimmed
        .split('|')
        .map((c) => cleanLineForCard(c))
        .filter(Boolean);
      if (cells.length >= 2) {
        rawPoints.push(`${cells[0]}: ${cells.slice(1).join(' · ')}`);
      }
      continue;
    }

    const cleaned = cleanLineForCard(trimmed);
    if (!cleaned || cleaned.length < 3) continue;

    // Do NOT break display-math equations on periods inside formulas
    if (isDisplayMathPoint(cleaned)) {
      rawPoints.push(cleaned);
      continue;
    }

    // If it's a long paragraph (without heavy inline math), break into 1-2 short digestible sentences
    if (cleaned.length > 220 && !cleaned.includes('$$')) {
      const sentences = cleaned.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 4);
      let chunk = '';
      for (const sentence of sentences) {
        if ((chunk + ' ' + sentence).trim().length <= 200) {
          chunk = (chunk + ' ' + sentence).trim();
        } else {
          if (chunk) rawPoints.push(chunk);
          chunk = sentence.trim();
        }
      }
      if (chunk) rawPoints.push(chunk);
    } else {
      rawPoints.push(cleaned);
    }
  }

  // Pair short lead-in sentences with their immediately following display equation
  // so a slide never ends with an orphan like "Rewrite the quadratic as"
  const paired: string[] = [];
  for (let i = 0; i < rawPoints.length; i++) {
    const current = rawPoints[i];
    const next = rawPoints[i + 1];
    if (next && isLeadInFragment(current) && isDisplayMathPoint(next)) {
      paired.push(`${current} ${next}`);
      i += 1;
    } else {
      paired.push(current);
    }
  }

  return paired;
}

export function parseLessonToStorySlides(markdown: string, fallbackTopicTitle?: string): StorySlide[] {
  const visualSlides: Array<{ marker: string; slide: StorySlide }> = [];
  let visualIdx = 0;

  // 1. Extract visual/diagram/compare/timeline interactive blocks as dedicated Visual Slides
  const withMarkers = (markdown || '').replace(
    /```(apex-visual|apex-diagram|apex-compare|apex-timeline)\s*\n([\s\S]*?)```/gi,
    (_full, rawLang: string, body: string) => {
      const lang = rawLang.toLowerCase();
      const idx = visualIdx++;
      const marker = `__APEX_SLIDE_VISUAL_${idx}__`;

      if (lang === 'apex-visual') {
        const parsed = safeParseSlideJson<VisualPayload>(body.trim());
        if (parsed && parsed.title && parsed.kind) {
          visualSlides.push({
            marker,
            slide: {
              id: `slide-visual-${idx}`,
              kind: 'visual',
              badge: 'Visual Diagram',
              title: parsed.title,
              points: parsed.subtitle ? [parsed.subtitle] : [],
              visual: { type: 'visual', payload: parsed },
            },
          });
          return `\n${marker}\n`;
        }
      } else if (lang === 'apex-diagram') {
        const parsed = safeParseSlideJson<DiagramPayload>(body.trim());
        if (parsed && parsed.title && Array.isArray(parsed.nodes)) {
          visualSlides.push({
            marker,
            slide: {
              id: `slide-diagram-${idx}`,
              kind: 'visual',
              badge: 'Concept Diagram',
              title: parsed.title,
              points: parsed.subtitle ? [parsed.subtitle] : [],
              visual: { type: 'diagram', payload: parsed },
            },
          });
          return `\n${marker}\n`;
        }
      } else if (lang === 'apex-compare') {
        const parsed = safeParseSlideJson<CompareMatrixPayload>(body.trim());
        if (parsed && parsed.title && Array.isArray(parsed.rows)) {
          visualSlides.push({
            marker,
            slide: {
              id: `slide-compare-${idx}`,
              kind: 'visual',
              badge: 'Compare & Contrast',
              title: parsed.title,
              points: parsed.subtitle ? [parsed.subtitle] : [],
              visual: { type: 'compare', payload: parsed },
            },
          });
          return `\n${marker}\n`;
        }
      } else if (lang === 'apex-timeline') {
        const parsed = safeParseSlideJson<TimelinePayload>(body.trim());
        if (parsed && parsed.title && Array.isArray(parsed.steps)) {
          visualSlides.push({
            marker,
            slide: {
              id: `slide-timeline-${idx}`,
              kind: 'visual',
              badge: 'Process Flow',
              title: parsed.title,
              points: parsed.subtitle ? [parsed.subtitle] : [],
              visual: { type: 'timeline', payload: parsed },
            },
          });
          return `\n${marker}\n`;
        }
      }

      return '';
    }
  );

  // 2. Strip remaining non-slide code blocks, then merge multi-line math blocks before splitting lines
  const stripped = mergeMultilineMathBlocks(
    withMarkers
      .replace(/```apex-(?:3d|flashcards|case|trace|proof|quiz|callout)\b[\s\S]*?```/gi, '')
      .replace(/```[\s\S]*?```/g, '')
      .trim()
  );

  if (!stripped) {
    return visualSlides.map((v) => v.slide);
  }

  const visualMap = new Map(visualSlides.map((v) => [v.marker, v.slide]));
  const lines = stripped.split('\n');

  type RawSegment =
    | { type: 'section'; heading: string; lines: string[] }
    | { type: 'visual'; slide: StorySlide };

  const rawSegments: RawSegment[] = [];
  let currentHeading = fallbackTopicTitle?.trim() || 'Core Idea';
  let currentLines: string[] = [];

  const flushSection = () => {
    if (currentLines.some((l) => l.trim().length > 0)) {
      rawSegments.push({
        type: 'section',
        heading: cleanLineForCard(currentHeading) || fallbackTopicTitle?.trim() || 'Core Idea',
        lines: currentLines,
      });
    }
    currentLines = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (visualMap.has(trimmed)) {
      flushSection();
      rawSegments.push({ type: 'visual', slide: visualMap.get(trimmed)! });
      continue;
    }

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    const boldHeadingMatch =
      !headingMatch && /^\*\*[^*]{3,80}\*\*:?\s*$/.test(trimmed)
        ? trimmed.replace(/^\*\*|\*\*:?$/g, '').trim()
        : null;

    if (headingMatch || boldHeadingMatch) {
      flushSection();
      currentHeading = headingMatch ? headingMatch[1] : boldHeadingMatch || currentHeading;
    } else {
      currentLines.push(line);
    }
  }
  flushSection();

  const slides: StorySlide[] = [];
  const MAX_POINTS_PER_SLIDE = 4;
  const MAX_SLIDES = 10;

  rawSegments.forEach((seg, segIdx) => {
    if (slides.length >= MAX_SLIDES) return;
    if (seg.type === 'visual') {
      slides.push(seg.slide);
      return;
    }

    const points = splitToConcisePoints(seg.lines);
    if (points.length === 0) return;

    const kind = classifySlideKind(seg.heading, points.join(' '), slides.length);

    // Paginate cleanly without stranding a lead-in line at the bottom of a card
    const chunks: string[][] = [];
    let cursor = 0;
    while (cursor < points.length) {
      let end = Math.min(cursor + MAX_POINTS_PER_SLIDE, points.length);
      if (end < points.length && end - cursor > 1 && isLeadInFragment(points[end - 1])) {
        end -= 1;
      }
      chunks.push(points.slice(cursor, end));
      cursor = end;
    }

    chunks.forEach((slice, partIdx) => {
      if (slides.length >= MAX_SLIDES) return;
      const title =
        chunks.length > 1
          ? `${seg.heading} (${partIdx + 1}/${chunks.length})`
          : seg.heading || `Key Idea ${segIdx + 1}`;
      const effectiveKind = slides.length === 0 && kind === 'concept' ? 'gist' : kind;
      slides.push({
        id: `slide-${segIdx}-${partIdx}`,
        kind: effectiveKind,
        badge: badgeForKind(effectiveKind),
        title,
        points: slice,
      });
    });
  });

  // Fallback if the lesson had no headings at all
  if (slides.length === 0) {
    const allPoints = splitToConcisePoints(lines);
    for (let i = 0; i < allPoints.length && slides.length < 6; i += 3) {
      const idx = slides.length;
      const kind: StorySlideKind = idx === 0 ? 'gist' : 'concept';
      slides.push({
        id: `fallback-${i}`,
        kind,
        badge: badgeForKind(kind),
        title: idx === 0 ? fallbackTopicTitle || 'The Big Idea' : `Key Point ${idx + 1}`,
        points: allPoints.slice(i, i + 3),
      });
    }
  }

  return slides;
}

const KIND_STYLES: Record<
  StorySlideKind,
  { icon: string; cardBg: string; badgeClass: string; bulletDot: string }
> = {
  gist: {
    icon: 'lightbulb',
    cardBg:
      'bg-gradient-to-br from-[#F4F8F5] to-[#FAF8F2] dark:from-[#12261E] dark:to-[#181C1A] border-[#C8DED1] dark:border-[#27493B]',
    badgeClass:
      'bg-[#1B4332]/10 text-[#1B4332] dark:bg-[#9FD3B8]/15 dark:text-[#A9DFC2]',
    bulletDot: 'bg-[#1B4332] dark:bg-[#82C9A4]',
  },
  concept: {
    icon: 'auto_stories',
    cardBg:
      'bg-light-surface-container-lowest dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant',
    badgeClass:
      'bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant',
    bulletDot: 'bg-light-primary dark:bg-dark-primary',
  },
  steps: {
    icon: 'format_list_numbered',
    cardBg:
      'bg-light-surface-container-lowest dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant',
    badgeClass:
      'bg-[#003629]/10 text-[#003629] dark:bg-[#82C9A4]/15 dark:text-[#A9DFC2]',
    bulletDot: 'bg-[#003629] dark:bg-[#82C9A4]',
  },
  warning: {
    icon: 'warning_amber',
    cardBg:
      'bg-[#FFF9F0] dark:bg-[#261D12] border-[#E8C99A] dark:border-[#5C411E]',
    badgeClass:
      'bg-[#C87D32]/15 text-[#8E4E00] dark:bg-[#E7A863]/20 dark:text-[#F0BE82]',
    bulletDot: 'bg-[#C87D32] dark:bg-[#E7A863]',
  },
  check: {
    icon: 'verified',
    cardBg:
      'bg-[#F1F7F4] dark:bg-[#13241D] border-[#BDD6C7] dark:border-[#2B4E3E]',
    badgeClass:
      'bg-[#1B4332] text-white dark:bg-[#82C9A4] dark:text-[#0E2219]',
    bulletDot: 'bg-[#1B4332] dark:bg-[#82C9A4]',
  },
  visual: {
    icon: 'hub',
    cardBg:
      'bg-light-surface-container-lowest dark:bg-dark-surface-container border-[#BDD6C7] dark:border-[#2B4E3E]',
    badgeClass:
      'bg-[#1B4332]/12 text-[#1B4332] dark:bg-[#9FD3B8]/15 dark:text-[#A9DFC2]',
    bulletDot: 'bg-[#1B4332] dark:bg-[#82C9A4]',
  },
};

interface VisualStorySlidesProps {
  messageId: string;
  markdown: string;
  topicTitle?: string;
  isStreaming?: boolean;
  onExitSlides: () => void;
  onOpenVideos?: () => void;
  onSimplifyEvenMore?: () => void;
}

export function VisualStorySlides({
  messageId,
  markdown,
  topicTitle,
  isStreaming,
  onExitSlides,
  onOpenVideos,
  onSimplifyEvenMore,
}: VisualStorySlidesProps) {
  const slides = useMemo(
    () => parseLessonToStorySlides(markdown, topicTitle),
    [markdown, topicTitle]
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const speech = useSpeechReader(`slides-${messageId}`);

  const safeIndex = Math.min(activeIndex, Math.max(0, slides.length - 1));
  const currentSlide = slides[safeIndex];

  const clearAutoTimer = useCallback(() => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  }, []);

  const stopAutoPlay = useCallback(() => {
    clearAutoTimer();
    setIsAutoPlaying(false);
    speech.stop();
  }, [clearAutoTimer, speech]);

  const goPrev = useCallback(() => {
    stopAutoPlay();
    setActiveIndex((prev) => Math.max(0, prev - 1));
  }, [stopAutoPlay]);

  const goNext = useCallback(() => {
    stopAutoPlay();
    setActiveIndex((prev) => Math.min(slides.length - 1, prev + 1));
  }, [slides.length, stopAutoPlay]);

  // Opt-in Narrated Auto-Play: speaks current slide and advances smoothly until the final slide
  useEffect(() => {
    clearAutoTimer();
    if (!isAutoPlaying || !currentSlide || !speech.supported) return;

    const spokenText = stripMathForSpeech(
      `${currentSlide.badge}. ${currentSlide.title}. ${currentSlide.points.join('. ')}`
    );

    speech.speak(spokenText, undefined, () => {
      if (safeIndex < slides.length - 1) {
        autoAdvanceTimerRef.current = window.setTimeout(() => {
          setActiveIndex((prev) => Math.min(slides.length - 1, prev + 1));
        }, 850);
      } else {
        setIsAutoPlaying(false);
      }
    });

    return () => {
      clearAutoTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAutoPlaying, safeIndex, slides.length]);

  useEffect(() => {
    return () => {
      clearAutoTimer();
    };
  }, [clearAutoTimer]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev]);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (delta <= -45) goNext();
    if (delta >= 45) goPrev();
  };

  if (!currentSlide) {
    return null;
  }

  const style = KIND_STYLES[currentSlide.kind];
  const slideSpeechText = stripMathForSpeech(
    `${currentSlide.badge}. ${currentSlide.title}. ${currentSlide.points.join('. ')}`
  );

  return (
    <section
      aria-label="Visual story slides"
      className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/70 dark:bg-dark-surface-container-low p-3.5 sm:p-5 flex flex-col gap-4 max-w-full min-w-0 overflow-x-clip"
    >
      {/* Top Bar: Mode label, Progress bars, Exit button */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0"
            aria-hidden="true"
          >
            view_carousel
          </span>
          <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface truncate">
            Visual Slides · Easy Read
          </span>
          <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
            {safeIndex + 1} / {slides.length}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            stopAutoPlay();
            onExitSlides();
          }}
          className="min-h-[36px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high whitespace-nowrap shrink-0 transition-colors"
        >
          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
            article
          </span>
          <span>Full notes</span>
        </button>
      </div>

      {/* Story Progress Segments */}
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${slides.length}, minmax(0, 1fr))` }}>
        {slides.map((slide, idx) => (
          <button
            key={slide.id}
            type="button"
            aria-label={`Go to slide ${idx + 1}: ${stripMarkdownForPlainText(slide.title)}`}
            onClick={() => {
              stopAutoPlay();
              setActiveIndex(idx);
            }}
            className={`h-1.5 rounded-full transition-colors ${
              idx === safeIndex
                ? 'bg-light-primary dark:bg-dark-primary'
                : idx < safeIndex
                  ? 'bg-light-primary/45 dark:bg-dark-primary/45'
                  : 'bg-light-outline-variant/70 dark:bg-dark-outline-variant/70'
            }`}
          />
        ))}
      </div>

      {/* Main Swipeable Visual Card */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`rounded-md border p-4 sm:p-6 min-h-[220px] flex flex-col justify-between gap-4 transition-colors select-text min-w-0 max-w-full overflow-x-clip ${style.cardBg}`}
      >
        <div className="flex flex-col gap-3.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-label text-label-sm ${style.badgeClass}`}
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                {style.icon}
              </span>
              <span>{currentSlide.badge}</span>
            </span>

            {speech.supported && (
              <div className="flex flex-wrap items-center gap-1.5">
                {slides.length > 1 && (
                  <button
                    type="button"
                    aria-pressed={isAutoPlaying}
                    onClick={() => {
                      if (isAutoPlaying) {
                        stopAutoPlay();
                      } else {
                        if (safeIndex >= slides.length - 1) {
                          setActiveIndex(0);
                        }
                        setIsAutoPlaying(true);
                      }
                    }}
                    className={`min-h-[36px] inline-flex items-center gap-1 rounded-full border px-3 py-1 font-label text-label-sm transition-colors whitespace-nowrap shrink-0 ${
                      isAutoPlaying
                        ? 'border-light-primary dark:border-dark-primary bg-light-primary/12 dark:bg-dark-primary/20 text-light-primary dark:text-dark-primary font-semibold'
                        : 'border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface-container-lowest/90 dark:bg-dark-surface-container-low/90 text-light-on-surface dark:text-dark-on-surface hover:border-light-primary'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      {isAutoPlaying ? 'stop_circle' : 'play_circle'}
                    </span>
                    <span>{isAutoPlaying ? 'Stop auto-play' : 'Auto-play'}</span>
                  </button>
                )}

                {!isAutoPlaying && (
                  <button
                    type="button"
                    onClick={() => speech.toggle(slideSpeechText)}
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface-container-lowest/90 dark:bg-dark-surface-container-low/90 px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-light-primary whitespace-nowrap shrink-0 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                      {speech.isSpeaking ? 'pause_circle' : 'volume_up'}
                    </span>
                    <span>
                      {speech.isSpeaking ? 'Pause' : speech.isPaused ? 'Resume' : 'Listen'}
                    </span>
                  </button>
                )}

                {speech.isActive && !isAutoPlaying && (
                  <button
                    type="button"
                    onClick={stopAutoPlay}
                    aria-label="Stop reading"
                    className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      stop
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {currentSlide.visual ? (
            <div className="min-w-0 max-w-full overflow-x-auto">
              {currentSlide.visual.type === 'visual' && (
                <InteractiveVisualCard payload={currentSlide.visual.payload} />
              )}
              {currentSlide.visual.type === 'diagram' && (
                <DiagramCard diagram={currentSlide.visual.payload} />
              )}
              {currentSlide.visual.type === 'compare' && (
                <CompareMatrixBlock payload={currentSlide.visual.payload} />
              )}
              {currentSlide.visual.type === 'timeline' && (
                <TimelineProcessBlock payload={currentSlide.visual.payload} />
              )}
            </div>
          ) : (
            <>
              <h3 className="font-headline text-headline-sm sm:text-headline-md text-light-on-surface dark:text-dark-on-surface leading-snug text-pretty min-w-0 break-words">
                <RichInlineText text={currentSlide.title} />
              </h3>

              {currentSlide.kind === 'steps' ? (
                <ol className="flex flex-col gap-2.5 min-w-0">
                  {currentSlide.points.map((point, idx) => (
                    <li
                      key={`${currentSlide.id}-pt-${idx}`}
                      className="flex items-start gap-3 font-body text-body-md text-light-on-surface dark:text-dark-on-surface leading-relaxed min-w-0"
                    >
                      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-light-primary/12 dark:bg-dark-primary/20 text-light-primary dark:text-dark-primary font-mono text-xs font-bold shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span className="text-pretty min-w-0 flex-1 break-words">
                        <RichInlineText text={point} />
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <ul className="flex flex-col gap-2.5 min-w-0">
                  {currentSlide.points.map((point, idx) => (
                    <li
                      key={`${currentSlide.id}-pt-${idx}`}
                      className="flex items-start gap-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface leading-relaxed min-w-0"
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 mt-2 ${style.bulletDot}`}
                        aria-hidden="true"
                      />
                      <span className="text-pretty min-w-0 flex-1 break-words">
                        <RichInlineText text={point} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Tip: Swipe left/right on phone or use arrow keys to breeze through this lesson.
        </p>
      </div>

      {/* Navigation & Stress-Free Shortcuts */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={safeIndex === 0}
            onClick={goPrev}
            className="min-h-[38px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 py-1.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              chevron_left
            </span>
            <span>Prev</span>
          </button>
          <button
            type="button"
            disabled={safeIndex >= slides.length - 1}
            onClick={goNext}
            className="min-h-[38px] inline-flex items-center gap-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md hover:opacity-95 disabled:opacity-40"
          >
            <span>{safeIndex >= slides.length - 1 ? 'Done' : 'Next card'}</span>
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              chevron_right
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenVideos && (
            <button
              type="button"
              onClick={onOpenVideos}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-light-primary"
            >
              <span className="material-symbols-outlined text-[16px] text-light-secondary dark:text-dark-secondary" aria-hidden="true">
                smart_display
              </span>
              <span>Watch video</span>
            </button>
          )}
          {onSimplifyEvenMore && (
            <button
              type="button"
              disabled={isStreaming}
              onClick={() => {
                stopAutoPlay();
                onSimplifyEvenMore();
              }}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full border border-light-primary/35 dark:border-dark-primary/40 bg-light-primary/[0.06] dark:bg-dark-primary/15 px-3 py-1 font-label text-label-sm text-light-primary dark:text-dark-primary hover:bg-light-primary/12 disabled:opacity-45"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                bolt
              </span>
              <span>30-sec ultra-simple gist</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
