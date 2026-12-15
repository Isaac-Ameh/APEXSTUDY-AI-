import { memo, ReactNode, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import {
  CalloutPayload,
  DiagramPayload,
  Model3DPayload,
  ProofPayload,
  TracePayload,
  VisualPayload,
} from '../types';
import { DiagramCard } from './DiagramCard';
import {
  CalloutBlock,
  ExpandModal,
  ProofBlock,
  PseudocodeTraceBlock,
  SyntaxCodeBlock,
} from './CodeTraceBlocks';
import { InteractiveVisualCard } from './InteractiveVisualCard';
import { Model3DCard } from './Model3DCard';

interface MarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
}

const STREAMING_HOLD_LABELS: Array<{ prefix: string; message: string }> = [
  { prefix: 'apex-3d', message: 'Building interactive 3D educational model...' },
  { prefix: 'apex-visual', message: 'Generating interactive diagram / simulation...' },
  { prefix: 'apex-diagram', message: 'Drawing concept diagram...' },
  { prefix: 'apex-trace', message: 'Preparing pseudocode & variable trace...' },
  { prefix: 'apex-proof', message: 'Formatting step-by-step derivation...' },
  { prefix: 'apex-callout', message: 'Formatting study callout...' },
];

function normalizeStreamingMarkdown(raw: string, isStreaming?: boolean): string {
  // Strip any accidental trailing APEX_STATE comment fragment
  let cleaned = raw.replace(/<!--\s*APEX_STATE:[\s\S]*$/i, '').trimEnd();

  // Convert standard LaTeX delimiters \(...\) and \[...\] to $...$ and $$...$$
  cleaned = cleaned
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner}$`);

  if (!isStreaming) {
    return cleaned;
  }

  // Handle unclosed fenced code blocks during live streaming so formatting stays intact
  const fenceMatches = cleaned.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    const lastFenceIdx = cleaned.lastIndexOf('```');
    const afterLastFence = cleaned.slice(lastFenceIdx + 3).trimStart();
    const matchedHold = STREAMING_HOLD_LABELS.find((item) => afterLastFence.startsWith(item.prefix));
    if (matchedHold) {
      cleaned = `${cleaned.slice(0, lastFenceIdx)}\n> *${matchedHold.message}*`;
    } else {
      cleaned = `${cleaned}\n\`\`\``;
    }
  }

  return cleaned;
}

function safeParseJsonBlock<T>(codeText: string): T | null {
  try {
    return JSON.parse(codeText.trim()) as T;
  } catch {
    return null;
  }
}

function ExpandableMathContainer({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <>
      <div className="group relative my-2 rounded-DEFAULT border border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface-container-lowest/70 dark:bg-dark-surface-container-low/70 px-3 sm:px-4 py-2 overflow-x-auto max-w-full">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label="Expand mathematical expression"
          className="absolute top-2 right-2 opacity-80 sm:opacity-75 group-hover:opacity-100 inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-2.5 py-0.5 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary"
        >
          <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
            open_in_full
          </span>
          <span>Expand</span>
        </button>
        <div className="pr-14 sm:pr-16">{children}</div>
      </div>

      <ExpandModal
        open={expanded}
        title="Mathematical expression & derivation view"
        onClose={() => setExpanded(false)}
      >
        <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 sm:p-8 overflow-x-auto text-base sm:text-lg flex justify-center">
          {children}
        </div>
      </ExpandModal>
    </>
  );
}

function CodeBlock({
  language,
  codeText,
}: {
  language: string;
  codeText: string;
}) {
  if (language === 'apex-diagram') {
    const parsed = safeParseJsonBlock<DiagramPayload>(codeText);
    return parsed ? (
      <DiagramCard key={parsed.title || codeText.slice(0, 40)} diagram={parsed} />
    ) : (
      <div className="my-3 rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-4 py-3 font-body text-body-sm text-light-on-surface-variant">
        Concept diagram unavailable in this block.
      </div>
    );
  }

  if (language === 'apex-callout') {
    const parsed = safeParseJsonBlock<CalloutPayload>(codeText);
    if (parsed) return <CalloutBlock payload={parsed} />;
  }

  if (language === 'apex-trace') {
    const parsed = safeParseJsonBlock<TracePayload>(codeText);
    if (parsed) return <PseudocodeTraceBlock payload={parsed} />;
  }

  if (language === 'apex-proof') {
    const parsed = safeParseJsonBlock<ProofPayload>(codeText);
    if (parsed) return <ProofBlock payload={parsed} />;
  }

  if (language === 'apex-visual') {
    const parsed = safeParseJsonBlock<VisualPayload>(codeText);
    if (parsed) return <InteractiveVisualCard key={`${parsed.kind}:${parsed.title}`} payload={parsed} />;
  }

  if (language === 'apex-3d') {
    const parsed = safeParseJsonBlock<Model3DPayload>(codeText);
    if (parsed) return <Model3DCard key={`${parsed.preset}:${parsed.title}`} payload={parsed} />;
  }

  return <SyntaxCodeBlock language={language} codeText={codeText} />;
}

export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  isStreaming = false,
}: MarkdownRendererProps) {
  const normalized = useMemo(
    () => normalizeStreamingMarkdown(content, isStreaming),
    [content, isStreaming]
  );

  return (
    <div className="apex-markdown flex flex-col gap-3 md:gap-3.5 text-light-on-surface dark:text-dark-on-surface max-w-none min-w-0 w-full">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
        components={{
          h1: ({ children }) => (
            <h2 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance mt-3 md:mt-4 first:mt-0">
              {children}
            </h2>
          ),
          h2: ({ children }) => (
            <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface text-balance mt-3 md:mt-4 first:mt-0">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface text-balance mt-2.5 md:mt-3 first:mt-0">
              {children}
            </h3>
          ),
          p: ({ children }) => (
            <p className="font-body text-body-md md:text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose leading-[1.65] md:leading-[1.7] break-words">
              {children}
            </p>
          ),
          ul: ({ children }) => (
            <ul className="list-disc pl-5 md:pl-6 flex flex-col gap-1.5 font-body text-body-md md:text-body-lg text-light-on-surface dark:text-dark-on-surface max-w-prose">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 md:pl-6 flex flex-col gap-1.5 font-body text-body-md md:text-body-lg text-light-on-surface dark:text-dark-on-surface max-w-prose">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="leading-[1.6] md:leading-[1.65] break-words">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-3.5 md:px-4 py-2.5 md:py-3 my-1 text-light-on-surface-variant dark:text-dark-on-surface-variant min-w-0">
              {children}
            </blockquote>
          ),
          span: ({ className, children, ...props }) => {
            if (typeof className === 'string' && className.includes('katex-display')) {
              return (
                <ExpandableMathContainer>
                  <span className={className} {...props}>
                    {children}
                  </span>
                </ExpandableMathContainer>
              );
            }
            return (
              <span className={className} {...props}>
                {children}
              </span>
            );
          },
          hr: () => (
            <hr className="my-2 border-light-outline-variant dark:border-dark-outline-variant" />
          ),
          table: ({ children }) => (
            <div className="my-3 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-3 md:p-4 overflow-x-auto max-w-full">
              <table className="w-full text-left border-collapse">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="border-b border-light-outline-variant dark:border-dark-outline-variant">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="py-2 pr-3 md:pr-4 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
              {children}
            </th>
          ),
          tbody: ({ children }) => (
            <tbody className="divide-y divide-light-surface-container dark:divide-dark-surface-container font-body text-body-sm md:text-body-md">
              {children}
            </tbody>
          ),
          td: ({ children }) => <td className="py-2 md:py-2.5 pr-3 md:pr-4 align-top">{children}</td>,
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children, ...props }) => {
            const match = /language-([a-zA-Z0-9_-]+)/.exec(className || '');
            const text = String(children ?? '').replace(/\n$/, '');
            const isBlock = Boolean(match) || text.includes('\n');

            if (isBlock) {
              return <CodeBlock language={match?.[1] || ''} codeText={text} />;
            }

            return (
              <code
                {...props}
                className="rounded-sm bg-light-surface-container dark:bg-dark-surface-container px-1.5 py-0.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface break-words"
              >
                {children}
              </code>
            );
          },
          strong: ({ children }) => (
            <strong className="font-semibold text-light-on-surface dark:text-dark-on-surface">
              {children}
            </strong>
          ),
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
});
