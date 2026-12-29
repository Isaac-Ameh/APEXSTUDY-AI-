import { ReactNode, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { CalloutPayload, ProofPayload, TracePayload } from '../types';

export function ExpandModal({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92dvh] rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-4 sm:px-5 py-3 sm:py-3.5 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-3 sm:gap-4 bg-light-surface-container-low dark:bg-dark-surface-container">
          <div className="min-w-0">
            <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface line-clamp-2 sm:truncate">
              {title}
            </h3>
            {subtitle && (
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close expanded view"
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3.5 py-1.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              close_fullscreen
            </span>
            <span>Close</span>
          </button>
        </header>
        <div className="flex-1 overflow-auto p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}

function SimpleMathMarkdown({ text, compact = false }: { text: string; compact?: boolean }) {
  const normalized = useMemo(
    () =>
      text
        .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `$$${inner}$$`)
        .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner}$`),
    [text]
  );

  return (
    <div className={`apex-math-text min-w-0 max-w-full overflow-x-clip flex flex-col ${compact ? 'gap-1.5' : 'gap-2.5'}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
        components={{
          p: ({ children }) => (
            <p
              className={`font-body ${
                compact ? 'text-body-md' : 'text-body-lg'
              } text-light-on-surface dark:text-dark-on-surface leading-[1.65] text-pretty`}
            >
              {children}
            </p>
          ),
          ul: ({ children }) => (
            <ul className="list-disc pl-5 flex flex-col gap-1 font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 flex flex-col gap-1 font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
              {children}
            </ol>
          ),
          code: ({ children }) => (
            <code className="rounded-sm bg-light-surface-container dark:bg-dark-surface-container px-1.5 py-0.5 font-mono text-mono-sm">
              {children}
            </code>
          ),
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}

type TokenKind = 'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'type';

const CODE_KEYWORDS = new Set([
  'function',
  'const',
  'let',
  'var',
  'return',
  'if',
  'else',
  'elif',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'break',
  'continue',
  'import',
  'export',
  'from',
  'default',
  'class',
  'extends',
  'implements',
  'interface',
  'type',
  'async',
  'await',
  'try',
  'catch',
  'finally',
  'throw',
  'new',
  'def',
  'lambda',
  'pass',
  'yield',
  'with',
  'as',
  'in',
  'not',
  'and',
  'or',
  'is',
  'None',
  'True',
  'False',
  'true',
  'false',
  'null',
  'undefined',
  'void',
  'int',
  'float',
  'double',
  'char',
  'bool',
  'boolean',
  'string',
  'public',
  'private',
  'protected',
  'static',
  'struct',
  'enum',
  'fn',
  'mut',
  'pub',
  'impl',
  'match',
  'SELECT',
  'FROM',
  'WHERE',
  'JOIN',
  'ON',
  'GROUP',
  'BY',
  'ORDER',
  'INSERT',
  'INTO',
  'VALUES',
  'UPDATE',
  'DELETE',
  'CREATE',
  'TABLE',
  'select',
  'from',
  'where',
  'join',
]);

function tokenizeCodeLine(line: string, language: string): Array<{ kind: TokenKind; text: string }> {
  const lowerLang = language.toLowerCase();
  const supportsHashComment = ['python', 'py', 'bash', 'sh', 'zsh', 'yaml', 'yml', 'r', 'ruby'].includes(lowerLang);
  const supportsSqlComment = lowerLang === 'sql';

  const tokens: Array<{ kind: TokenKind; text: string }> = [];
  let i = 0;

  while (i < line.length) {
    // Comments
    if (
      (line[i] === '/' && line[i + 1] === '/') ||
      (supportsHashComment && line[i] === '#') ||
      (supportsSqlComment && line[i] === '-' && line[i + 1] === '-')
    ) {
      tokens.push({ kind: 'comment', text: line.slice(i) });
      break;
    }

    // Strings
    if (line[i] === '"' || line[i] === "'" || line[i] === '`') {
      const quote = line[i];
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      tokens.push({ kind: 'string', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(line[i]) && (i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < line.length && /[0-9._xXa-fA-F]/.test(line[j])) j++;
      tokens.push({ kind: 'number', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_$]/.test(line[i])) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      if (CODE_KEYWORDS.has(word)) {
        tokens.push({ kind: 'keyword', text: word });
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        tokens.push({ kind: 'type', text: word });
      } else {
        tokens.push({ kind: 'plain', text: word });
      }
      i = j;
      continue;
    }

    // Whitespace or punctuation batch
    let j = i + 1;
    while (
      j < line.length &&
      !/[A-Za-z0-9_$"'`/#-]/.test(line[j])
    ) {
      j++;
    }
    tokens.push({ kind: 'plain', text: line.slice(i, j) });
    i = j;
  }

  return tokens;
}

const TOKEN_CLASSES: Record<TokenKind, string> = {
  plain: 'text-light-on-surface dark:text-dark-on-surface',
  keyword: 'text-light-primary dark:text-dark-primary font-semibold',
  string: 'text-light-secondary dark:text-dark-secondary',
  comment: 'text-light-outline dark:text-dark-outline italic',
  number: 'text-light-tertiary dark:text-dark-tertiary',
  type: 'text-success dark:text-dark-primary',
};

export function SyntaxCodeBlock({
  language,
  codeText,
}: {
  language: string;
  codeText: string;
}) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const lines = useMemo(() => codeText.split('\n'), [codeText]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(codeText).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  const renderLines = (compact: boolean) => (
    <div className={`overflow-x-auto ${compact ? 'p-3 sm:p-4' : 'p-4 sm:p-5'} font-mono text-mono-sm sm:text-mono-md leading-relaxed`}>
      <table className="w-full border-collapse">
        <tbody>
          {lines.map((line, idx) => {
            const tokens = tokenizeCodeLine(line, language);
            return (
              <tr key={idx} className="hover:bg-light-surface-container-low/70 dark:hover:bg-dark-surface-container/60">
                <td
                  aria-hidden="true"
                  className="select-none pr-3 sm:pr-4 text-right align-top text-light-outline dark:text-dark-outline tabular-nums text-mono-sm w-7 sm:w-8"
                >
                  {idx + 1}
                </td>
                <td className="whitespace-pre align-top">
                  {tokens.length === 0 ? (
                    ' '
                  ) : (
                    tokens.map((tok, tIdx) => (
                      <span key={tIdx} className={TOKEN_CLASSES[tok.kind]}>
                        {tok.text}
                      </span>
                    ))
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <div className="my-3 md:my-4 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden min-w-0 max-w-full">
        <div className="px-3.5 sm:px-4 py-2 bg-light-surface-container-low dark:bg-dark-surface-container border-b border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
              {language || 'code'}
            </span>
            <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline tabular-nums">
              · {lines.length} {lines.length === 1 ? 'line' : 'lines'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant/70 dark:border-dark-outline-variant/70 px-2.5 py-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                open_in_full
              </span>
              <span>Expand</span>
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant/70 dark:border-dark-outline-variant/70 px-2.5 py-1 font-label text-label-sm text-light-primary dark:text-dark-primary hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition-colors"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                {copied ? 'check' : 'content_copy'}
              </span>
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>
        {renderLines(true)}
      </div>

      <ExpandModal
        open={expanded}
        title={`${(language || 'Code').toUpperCase()} listing`}
        subtitle={`${lines.length} lines`}
        onClose={() => setExpanded(false)}
      >
        <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
          <div className="px-4 py-2 border-b border-light-outline-variant dark:border-dark-outline-variant flex justify-end">
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-1 font-label text-label-md text-light-primary dark:text-dark-primary hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                {copied ? 'check' : 'content_copy'}
              </span>
              <span>{copied ? 'Copied code' : 'Copy code'}</span>
            </button>
          </div>
          {renderLines(false)}
        </div>
      </ExpandModal>
    </>
  );
}

export function CalloutBlock({ payload }: { payload: CalloutPayload }) {
  const variant = payload.variant || 'note';
  const variantMeta: Record<
    NonNullable<CalloutPayload['variant']>,
    { label: string; icon: string; surfaceClass: string; accentClass: string }
  > = {
    definition: {
      label: 'Formal definition',
      icon: 'menu_book',
      surfaceClass:
        'bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-light-primary/40 dark:border-dark-primary/40',
      accentClass: 'text-light-primary dark:text-dark-primary',
    },
    takeaways: {
      label: 'Key takeaways',
      icon: 'checklist',
      surfaceClass:
        'bg-light-surface-container-low dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant',
      accentClass: 'text-light-primary dark:text-dark-primary',
    },
    warning: {
      label: 'Source & scope notice',
      icon: 'info',
      surfaceClass:
        'bg-light-secondary-container/45 dark:bg-dark-secondary-container/25 border-light-secondary/40 dark:border-dark-secondary/40',
      accentClass: 'text-light-secondary dark:text-dark-secondary',
    },
    formula: {
      label: 'Key relationship',
      icon: 'functions',
      surfaceClass:
        'bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant',
      accentClass: 'text-light-primary dark:text-dark-primary',
    },
    note: {
      label: 'Study note',
      icon: 'lightbulb',
      surfaceClass:
        'bg-light-surface-container-low dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant',
      accentClass: 'text-light-secondary dark:text-dark-secondary',
    },
  };

  const meta = variantMeta[variant] || variantMeta.note;

  return (
    <aside className={`my-3 md:my-4 rounded-md border p-4 sm:p-5 flex flex-col gap-3 min-w-0 max-w-full ${meta.surfaceClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`material-symbols-outlined text-[18px] ${meta.accentClass}`} aria-hidden="true">
            {meta.icon}
          </span>
          <span className={`font-label text-label-md ${meta.accentClass}`}>
            {meta.label}
          </span>
        </div>
        {payload.sourceNote && (
          <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {payload.sourceNote}
          </span>
        )}
      </div>

      {payload.title && (
        <h4 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
          {payload.title}
        </h4>
      )}

      {payload.body && <SimpleMathMarkdown text={payload.body} compact />}

      {Array.isArray(payload.items) && payload.items.length > 0 && (
        <ul className="flex flex-col gap-2 pl-1">
          {payload.items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5">
              <span className={`font-mono text-mono-sm mt-1 tabular-nums ${meta.accentClass}`}>
                {String(idx + 1).padStart(2, '0')}
              </span>
              <div className="flex-1 min-w-0">
                <SimpleMathMarkdown text={item} compact />
              </div>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

export function PseudocodeTraceBlock({ payload }: { payload: TracePayload }) {
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const steps = Array.isArray(payload.steps) ? payload.steps : [];
  const pseudocode = Array.isArray(payload.pseudocode) ? payload.pseudocode : [];
  const variables = Array.isArray(payload.variables) ? payload.variables : [];
  const currentStep = steps[activeStepIdx] || steps[0];

  useEffect(() => {
    if (!isPlaying || steps.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveStepIdx((prev) => {
        if (prev + 1 >= steps.length) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1150);
    return () => window.clearInterval(timer);
  }, [isPlaying, steps.length]);

  if (pseudocode.length === 0 && steps.length === 0) return null;

  const renderBody = () => (
    <div className="flex flex-col gap-4 min-w-0">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Pseudocode lines */}
        <div className="lg:col-span-5 min-w-0 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-3.5 overflow-x-auto">
          <div className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-2">
            Algorithm steps
          </div>
          <ol className="flex flex-col gap-1 font-mono text-mono-sm">
            {pseudocode.map((lineText, idx) => {
              const lineNum = idx + 1;
              const isHighlighted = currentStep && currentStep.line === lineNum;
              return (
                <li
                  key={idx}
                  className={`rounded-sm px-2.5 py-1 flex items-start gap-2.5 transition-colors ${
                    isHighlighted
                      ? 'bg-light-secondary-container text-light-on-secondary-container dark:bg-dark-secondary-container/40 dark:text-dark-on-surface font-semibold'
                      : 'text-light-on-surface dark:text-dark-on-surface'
                  }`}
                >
                  <span className="tabular-nums text-light-outline dark:text-dark-outline shrink-0 w-5 text-right">
                    {lineNum}
                  </span>
                  <span className="whitespace-pre-wrap break-words">{lineText}</span>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Variable execution trace table */}
        <div className="lg:col-span-7 min-w-0 rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-3.5 overflow-x-auto">
          <div className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mb-2">
            Variable execution trace
          </div>
          <table className="w-full text-left border-collapse font-mono text-mono-sm tabular-nums">
            <thead>
              <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <th className="py-1.5 pr-3 font-label text-label-sm whitespace-nowrap">Step</th>
                <th className="py-1.5 pr-3 font-label text-label-sm whitespace-nowrap">Line</th>
                {variables.map((v) => (
                  <th key={v} className="py-1.5 pr-3 font-label text-label-sm whitespace-nowrap">
                    {v}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-light-surface-container dark:divide-dark-surface-container">
              {steps.map((s, sIdx) => {
                const isActive = sIdx === activeStepIdx;
                return (
                  <tr
                    key={sIdx}
                    onClick={() => {
                      setIsPlaying(false);
                      setActiveStepIdx(sIdx);
                    }}
                    className={`cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-light-surface-variant/75 dark:bg-dark-surface-variant/75 text-light-on-surface dark:text-dark-on-surface font-semibold'
                        : 'hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    <td className="py-1.5 pr-3 whitespace-nowrap">{s.step}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{s.line}</td>
                    {variables.map((v) => (
                      <td key={v} className="py-1.5 pr-3 whitespace-nowrap">
                        {s.values?.[v] !== undefined ? String(s.values[v]) : '—'}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {steps.length > 0 && (
        <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-4 py-3 flex flex-col gap-3">
          {currentStep?.note && (
            <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
              <span className="font-semibold text-light-primary dark:text-dark-primary">
                Step {currentStep.step} (Line {currentStep.line}):{' '}
              </span>
              {currentStep.note}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (activeStepIdx >= steps.length - 1) setActiveStepIdx(0);
                  setIsPlaying((p) => !p);
                }}
                className="min-h-[38px] inline-flex items-center gap-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 py-1.5 font-label text-label-md"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  {isPlaying ? 'pause' : 'play_arrow'}
                </span>
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                disabled={activeStepIdx <= 0}
                onClick={() => {
                  setIsPlaying(false);
                  setActiveStepIdx((p) => Math.max(0, p - 1));
                }}
                className="min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={activeStepIdx >= steps.length - 1}
                onClick={() => {
                  setIsPlaying(false);
                  setActiveStepIdx((p) => Math.min(steps.length - 1, p + 1));
                }}
                className="min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface disabled:opacity-40"
              >
                Next
              </button>
            </div>
            <label className="flex items-center gap-2.5 flex-1 min-w-[140px] sm:min-w-[180px] w-full sm:w-auto max-w-xs">
              <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums shrink-0">
                Step {activeStepIdx + 1}/{steps.length}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, steps.length - 1)}
                step={1}
                value={activeStepIdx}
                aria-label={`Execution step ${activeStepIdx + 1} of ${steps.length}`}
                onChange={(e) => {
                  setIsPlaying(false);
                  setActiveStepIdx(Number(e.target.value));
                }}
                className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <section className="my-3 md:my-4 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 sm:p-5 flex flex-col gap-4 min-w-0 max-w-full">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
              {payload.title || 'Pseudocode & execution trace'}
            </span>
            {payload.subtitle && (
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {payload.subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="min-h-[38px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors shrink-0"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              open_in_full
            </span>
            <span>Expand</span>
          </button>
        </header>
        {renderBody()}
      </section>

      <ExpandModal
        open={expanded}
        title={payload.title || 'Pseudocode & execution trace'}
        subtitle={payload.subtitle}
        onClose={() => setExpanded(false)}
      >
        {renderBody()}
      </ExpandModal>
    </>
  );
}

export function ProofBlock({ payload }: { payload: ProofPayload }) {
  const [isOpen, setIsOpen] = useState(false);
  const [revealedCount, setRevealedCount] = useState(1);
  const [expanded, setExpanded] = useState(false);

  const steps = Array.isArray(payload.steps) ? payload.steps : [];

  const renderSteps = (showAll: boolean) => {
    const visibleSteps = showAll ? steps : steps.slice(0, Math.max(1, revealedCount));
    return (
      <div className="flex flex-col gap-3">
        {payload.statement && (
          <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-4 py-3">
            <SimpleMathMarkdown text={payload.statement} compact />
          </div>
        )}

        <ol className="flex flex-col gap-3">
          {visibleSteps.map((step, idx) => (
            <li
              key={idx}
              className="rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-3.5 sm:p-4 flex flex-col gap-2 min-w-0"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums">
                  Step {idx + 1}
                </span>
                {step.title && (
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    · {step.title}
                  </span>
                )}
              </div>
              {step.math && (
                <div className="overflow-x-auto py-1 max-w-full">
                  <SimpleMathMarkdown text={step.math.includes('$') ? step.math : `$$${step.math}$$`} compact />
                </div>
              )}
              {step.explanation && <SimpleMathMarkdown text={step.explanation} compact />}
            </li>
          ))}
        </ol>

        {!showAll && revealedCount < steps.length && (
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setRevealedCount((c) => Math.min(steps.length, c + 1))}
              className="min-h-[40px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md"
            >
              Reveal next step ({revealedCount}/{steps.length})
            </button>
            <button
              type="button"
              onClick={() => setRevealedCount(steps.length)}
              className="min-h-[40px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-1.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
            >
              Show all steps
            </button>
          </div>
        )}

        {(showAll || revealedCount >= steps.length) && payload.conclusion && (
          <div className="rounded-DEFAULT bg-light-surface-variant/60 dark:bg-dark-surface-variant/50 border border-light-primary/30 dark:border-dark-primary/30 px-4 py-3">
            <SimpleMathMarkdown text={payload.conclusion} compact />
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <section className="my-3 md:my-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 sm:p-5 flex flex-col gap-3 min-w-0 max-w-full">
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0" aria-hidden="true">
              functions
            </span>
            <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface line-clamp-2 sm:truncate">
              {payload.title || 'Step-by-step proof'}
            </span>
            <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums shrink-0">
              · {steps.length} steps
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="min-h-[38px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
            >
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                open_in_full
              </span>
              <span>Expand</span>
            </button>
            <button
              type="button"
              onClick={() => setIsOpen((o) => !o)}
              className="min-h-[38px] inline-flex items-center gap-1 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-1.5 font-label text-label-md text-light-primary dark:text-dark-primary hover:bg-light-surface-container"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                {isOpen ? 'expand_less' : 'expand_more'}
              </span>
              <span>{isOpen ? 'Hide proof' : 'Show proof'}</span>
            </button>
          </div>
        </div>

        {!isOpen && payload.statement && (
          <div className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <SimpleMathMarkdown text={payload.statement} compact />
          </div>
        )}

        {isOpen && renderSteps(false)}
      </section>

      <ExpandModal
        open={expanded}
        title={payload.title || 'Step-by-step derivation & proof'}
        subtitle={`${steps.length} steps`}
        onClose={() => setExpanded(false)}
      >
        {renderSteps(true)}
      </ExpandModal>
    </>
  );
}
