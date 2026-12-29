import { memo, useMemo } from 'react';
import katex from 'katex';

interface MathSegment {
  kind: 'text' | 'inline-math' | 'display-math';
  value: string;
}

const MATH_TOKEN_RE = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)(?:\\.|[^$\n])+?(?<!\s)\$)/g;

function tokenizeMathText(input: string): MathSegment[] {
  if (!input) return [];
  const segments: MathSegment[] = [];
  let lastIndex = 0;

  for (const match of input.matchAll(MATH_TOKEN_RE)) {
    const idx = match.index ?? 0;
    const raw = match[0];

    if (idx > lastIndex) {
      segments.push({ kind: 'text', value: input.slice(lastIndex, idx) });
    }

    if (raw.startsWith('$$') && raw.endsWith('$$') && raw.length > 4) {
      segments.push({ kind: 'display-math', value: raw.slice(2, -2).trim() });
    } else if (raw.startsWith('\\[') && raw.endsWith('\\]') && raw.length > 4) {
      segments.push({ kind: 'display-math', value: raw.slice(2, -2).trim() });
    } else if (raw.startsWith('\\(') && raw.endsWith('\\)') && raw.length > 4) {
      segments.push({ kind: 'inline-math', value: raw.slice(2, -2).trim() });
    } else if (raw.startsWith('$') && raw.endsWith('$') && raw.length > 2) {
      const inner = raw.slice(1, -1).trim();
      // Skip plain currency amounts like "$50" or "$10,000" so prices don't render as italic math
      if (/^\d[\d,.]*$/.test(inner)) {
        segments.push({ kind: 'text', value: raw });
      } else {
        segments.push({ kind: 'inline-math', value: inner });
      }
    } else {
      segments.push({ kind: 'text', value: raw });
    }

    lastIndex = idx + raw.length;
  }

  if (lastIndex < input.length) {
    segments.push({ kind: 'text', value: input.slice(lastIndex) });
  }

  return segments;
}

function renderKatexSafe(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return '';
  }
}

interface MathTextProps {
  text: string;
  className?: string;
}

/**
 * Lightweight, XSS-safe KaTeX renderer for short UI surfaces (Visual Slides,
 * Quiz/Exam questions, Options, Explanations) with strict mobile overflow containment.
 */
export const MathText = memo(function MathText({ text, className }: MathTextProps) {
  const segments = useMemo(() => tokenizeMathText(text), [text]);

  if (!text) return null;

  const hasMath = segments.some((s) => s.kind !== 'text');
  if (!hasMath) {
    return className ? <span className={className}>{text}</span> : <>{text}</>;
  }

  return (
    <span className={className ? `apex-math-text ${className}` : 'apex-math-text'}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'text') {
          return <span key={idx}>{seg.value}</span>;
        }
        const isDisplay = seg.kind === 'display-math';
        const html = renderKatexSafe(seg.value, isDisplay);
        if (!html) {
          return <span key={idx}>{seg.value}</span>;
        }
        if (isDisplay) {
          return (
            <span
              key={idx}
              className="block my-2 max-w-full overflow-x-auto overflow-y-hidden py-0.5"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }
        return (
          <span
            key={idx}
            className="inline-block max-w-full align-baseline overflow-x-auto overflow-y-hidden [vertical-align:-0.15em]"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
});

const INLINE_PROSE_TOKEN_RE =
  /(`[^`\n]+`|\*\*(?!\s)(?:[^*\n]|\*(?!\*))+?(?<!\s)\*\*|__(?!\s)(?:[^_\n]|_(?!_))+?(?<!\s)__|\*(?!\s)[^*\n]+?(?<!\s)\*|\b_(?!\s)[^_\n]+?(?<!\s)_\b)/g;

function renderProseFormatting(prose: string, keyPrefix: string) {
  if (!prose) return null;
  const parts: Array<{ kind: 'text' | 'code' | 'bold' | 'italic'; value: string }> = [];
  let lastIndex = 0;

  for (const match of prose.matchAll(INLINE_PROSE_TOKEN_RE)) {
    const idx = match.index ?? 0;
    const raw = match[0];

    if (idx > lastIndex) {
      parts.push({ kind: 'text', value: prose.slice(lastIndex, idx) });
    }

    if (raw.startsWith('`') && raw.endsWith('`') && raw.length > 2) {
      parts.push({ kind: 'code', value: raw.slice(1, -1) });
    } else if (
      ((raw.startsWith('**') && raw.endsWith('**')) || (raw.startsWith('__') && raw.endsWith('__'))) &&
      raw.length > 4
    ) {
      parts.push({ kind: 'bold', value: raw.slice(2, -2) });
    } else if (
      ((raw.startsWith('*') && raw.endsWith('*')) || (raw.startsWith('_') && raw.endsWith('_'))) &&
      raw.length > 2
    ) {
      parts.push({ kind: 'italic', value: raw.slice(1, -1) });
    } else {
      parts.push({ kind: 'text', value: raw });
    }

    lastIndex = idx + raw.length;
  }

  if (lastIndex < prose.length) {
    parts.push({ kind: 'text', value: prose.slice(lastIndex) });
  }

  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.kind === 'code') {
      return (
        <code
          key={key}
          className="rounded-sm bg-light-surface-container dark:bg-dark-surface-container-high px-1.5 py-0.5 font-mono text-[0.88em] text-light-primary dark:text-dark-primary break-words"
        >
          {part.value}
        </code>
      );
    }
    if (part.kind === 'bold') {
      return (
        <strong key={key} className="font-semibold text-light-on-surface dark:text-dark-on-surface">
          {part.value}
        </strong>
      );
    }
    if (part.kind === 'italic') {
      return (
        <em key={key} className="italic">
          {part.value}
        </em>
      );
    }
    return <span key={key}>{part.value}</span>;
  });
}

/**
 * Renders inline KaTeX math ($...$, $$...$$, \(...\), \[...\]) alongside clean **bold**,
 * *italic*, and `code` markdown formatting. Math tokens are extracted first so `*` and `_`
 * inside mathematical formulas are never misinterpreted as emphasis.
 */
export const RichInlineText = memo(function RichInlineText({ text, className }: MathTextProps) {
  const segments = useMemo(() => tokenizeMathText(text), [text]);

  if (!text) return null;

  return (
    <span className={className ? `apex-math-text ${className}` : 'apex-math-text'}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'text') {
          return <span key={idx}>{renderProseFormatting(seg.value, `p-${idx}`)}</span>;
        }
        const isDisplay = seg.kind === 'display-math';
        const html = renderKatexSafe(seg.value, isDisplay);
        if (!html) {
          return <span key={idx}>{seg.value}</span>;
        }
        if (isDisplay) {
          return (
            <span
              key={idx}
              className="block my-2 max-w-full overflow-x-auto overflow-y-hidden py-0.5"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }
        return (
          <span
            key={idx}
            className="inline-block max-w-full align-baseline overflow-x-auto overflow-y-hidden [vertical-align:-0.15em]"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
});

/** Strip inline markdown markers (**bold**, *italic*, `code`, links) for plain text / TTS narration */
export function stripMarkdownForPlainText(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\*\*(?!\s)((?:[^*\n]|\*(?!\*))+?)(?<!\s)\*\*/g, '$1')
    .replace(/__(?!\s)((?:[^_\n]|_(?!_))+?)(?<!\s)__/g, '$1')
    .replace(/\*(?!\s)([^*\n]+?)(?<!\s)\*/g, '$1')
    .replace(/\b_(?!\s)([^_\n]+?)(?<!\s)_\b/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
