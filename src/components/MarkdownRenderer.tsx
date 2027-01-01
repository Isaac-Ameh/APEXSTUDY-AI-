import { memo, ReactNode, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import {
  CalloutPayload,
  CaseBriefPayload,
  CompareMatrixPayload,
  DiagramPayload,
  FlashcardDeckPayload,
  Model3DPayload,
  ProofPayload,
  QuizCheckPayload,
  TimelinePayload,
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
import {
  CaseBriefBlock,
  CompareMatrixBlock,
  FlashcardDeckBlock,
  QuickCheckBlock,
  TimelineProcessBlock,
} from './InteractiveStudyBlocks';
import { InteractiveSnippetCard, prettyPrintXml } from './QuestionRichText';
import { parseJsonToTree, parseXmlToTree } from '../lib/snippetTreeEvaluator';

interface MarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
}

const STREAMING_HOLD_LABELS: Array<{ prefix: string; message: string }> = [
  { prefix: 'apex-3d', message: 'Building interactive 3D diagram...' },
  { prefix: 'apex-visual', message: 'Generating interactive diagram...' },
  { prefix: 'apex-diagram', message: 'Drawing concept diagram...' },
  { prefix: 'apex-quiz', message: 'Preparing interactive quick-check quiz...' },
  { prefix: 'apex-flashcards', message: 'Building tap-to-flip flashcard deck...' },
  { prefix: 'apex-case', message: 'Formatting interactive case brief / IRAC guide...' },
  { prefix: 'apex-compare', message: 'Building interactive comparison matrix...' },
  { prefix: 'apex-timeline', message: 'Creating interactive process timeline...' },
  { prefix: 'apex-trace', message: 'Preparing pseudocode & variable trace...' },
  { prefix: 'apex-proof', message: 'Formatting step-by-step derivation...' },
  { prefix: 'apex-callout', message: 'Formatting study callout...' },
];

function normalizeStreamingMarkdown(raw: string, isStreaming?: boolean): string {
  // Strip any accidental trailing APEX_STATE comment fragment and normalize narrow non-breaking spaces
  let cleaned = raw
    .replace(/<!--\s*APEX_STATE:[\s\S]*$/i, '')
    .replace(/[\u202f\u2009\u00a0]/g, ' ')
    .trimEnd();

  // Convert standard LaTeX delimiters \(...\) and \[...\] to $...$ and $$...$$
  cleaned = cleaned
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner}$`);

  const fenceMatches = cleaned.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    if (isStreaming) {
      const lastFenceIdx = cleaned.lastIndexOf('```');
      const afterLastFence = cleaned.slice(lastFenceIdx + 3).trimStart();
      const matchedHold = STREAMING_HOLD_LABELS.find((item) => afterLastFence.startsWith(item.prefix));
      if (matchedHold) {
        cleaned = `${cleaned.slice(0, lastFenceIdx)}\n> *${matchedHold.message}*`;
      } else {
        cleaned = `${cleaned}\n\`\`\``;
      }
    } else {
      // Close any orphaned trailing fence from a previously interrupted message so CodeBlock handles it cleanly
      cleaned = `${cleaned}\n\`\`\``;
    }
  }

  return cleaned;
}

const LATEX_COMMAND_UNICODE: Array<[RegExp, string]> = [
  [/\\cup\b/g, '∪'],
  [/\\cap\b/g, '∩'],
  [/\\setminus\b/g, '∖'],
  [/\\subseteq\b/g, '⊆'],
  [/\\subset\b/g, '⊂'],
  [/\\supseteq\b/g, '⊇'],
  [/\\notin\b/g, '∉'],
  [/\\in\b/g, '∈'],
  [/\\emptyset\b/g, '∅'],
  [/\\empty\b/g, '∅'],
  [/\\times\b/g, '×'],
  [/\\cdot\b/g, '·'],
  [/\\div\b/g, '÷'],
  [/\\leq\b/g, '≤'],
  [/\\le\b/g, '≤'],
  [/\\geq\b/g, '≥'],
  [/\\ge\b/g, '≥'],
  [/\\neq\b/g, '≠'],
  [/\\ne\b/g, '≠'],
  [/\\approx\b/g, '≈'],
  [/\\equiv\b/g, '≡'],
  [/\\triangle\b/g, '△'],
  [/\\prime\b/g, '′'],
  [/\\land\b/g, '∧'],
  [/\\lor\b/g, '∨'],
  [/\\neg\b/g, '¬'],
  [/\\forall\b/g, '∀'],
  [/\\exists\b/g, '∃'],
  [/\\implies\b/g, '⇒'],
  [/\\iff\b/g, '⇔'],
  [/\\rightarrow\b/g, '→'],
  [/\\leftarrow\b/g, '←'],
  [/\\to\b/g, '→'],
  [/\\alpha\b/g, 'α'],
  [/\\beta\b/g, 'β'],
  [/\\gamma\b/g, 'γ'],
  [/\\delta\b/g, 'δ'],
  [/\\Delta\b/g, 'Δ'],
  [/\\theta\b/g, 'θ'],
  [/\\lambda\b/g, 'λ'],
  [/\\mu\b/g, 'μ'],
  [/\\pi\b/g, 'π'],
  [/\\sigma\b/g, 'σ'],
  [/\\omega\b/g, 'ω'],
  [/\\Omega\b/g, 'Ω'],
  [/\\Sigma\b/g, 'Σ'],
  [/\\infty\b/g, '∞'],
  [/\\pm\b/g, '±'],
  [/\\sqrt\b/g, '√'],
];

function repairAndParseJson<T>(raw: string): T | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Repair common single-backslash LaTeX sequences & minor syntax glitches inside AI-emitted JSON strings
    let repaired = trimmed;
    for (const [pattern, unicode] of LATEX_COMMAND_UNICODE) {
      repaired = repaired.replace(pattern, unicode);
    }
    // Strip stray single-$ math wrappers when they sit around inline formulas inside JSON strings
    repaired = repaired.replace(/\$([^$"\n]{1,60})\$/g, '$1');
    // Remove trailing commas before closing } or ]
    repaired = repaired.replace(/,\s*([}\]])/g, '$1');
    // Double-escape any remaining invalid backslash escapes so JSON.parse does not throw
    repaired = repaired.replace(/\\(?!["\\/bfnrt]|u[0-9a-fA-F]{4})/g, '\\\\');
    try {
      return JSON.parse(repaired) as T;
    } catch {
      return null;
    }
  }
}

function safeParseJsonBlock<T>(codeText: string): T | null {
  return repairAndParseJson<T>(codeText);
}

const APEX_BLOCK_LABELS: Record<string, string> = {
  'apex-diagram': 'Concept diagram',
  'apex-callout': 'Study callout',
  'apex-trace': 'Execution trace',
  'apex-proof': 'Step-by-step derivation',
  'apex-visual': 'Interactive diagram',
  'apex-3d': 'Interactive 3D model',
  'apex-quiz': 'Quick check quiz',
  'apex-flashcards': 'Flashcard deck',
  'apex-case': 'Case brief',
  'apex-compare': 'Comparison matrix',
  'apex-timeline': 'Interactive timeline',
};

const KNOWN_VISUAL_KINDS = new Set([
  'flowchart',
  'cs_structure',
  'math_plot',
  'venn_diagram',
  'concept_map',
  'accounting_sheet',
  'physics_circuit',
  'physics_diagram',
  'biology_diagram',
  'chemistry_reaction',
  'annotated_figure',
]);

const KNOWN_3D_PRESETS = new Set([
  'atom_bohr',
  'molecule',
  'crystal_lattice',
  'vector_3d',
  'geometry_solid',
  'cell_3d',
  'organ_heart',
  'dna_helix',
  'anatomy_body',
  'circuit_3d',
  'solar_orbit',
  'custom',
]);

function ExpandableMathContainer({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <>
      <div className="group my-2 rounded-DEFAULT border border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface-container-lowest/70 dark:bg-dark-surface-container-low/70 px-3 sm:px-4 py-2 max-w-full">
        <div className="flex items-center justify-end mb-1">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Expand mathematical expression"
            className="min-h-[34px] opacity-85 sm:opacity-75 group-hover:opacity-100 inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-2.5 py-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary transition-colors"
          >
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              open_in_full
            </span>
            <span>Expand</span>
          </button>
        </div>
        <div className="overflow-x-auto max-w-full">{children}</div>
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

  if (language === 'apex-quiz') {
    const parsed = safeParseJsonBlock<QuizCheckPayload>(codeText);
    if (parsed) return <QuickCheckBlock key={parsed.title || parsed.question || codeText.slice(0, 40)} payload={parsed} />;
  }

  if (language === 'apex-flashcards') {
    const parsed = safeParseJsonBlock<FlashcardDeckPayload>(codeText);
    if (parsed) return <FlashcardDeckBlock key={parsed.title || codeText.slice(0, 40)} payload={parsed} />;
  }

  if (language === 'apex-case') {
    const parsed = safeParseJsonBlock<CaseBriefPayload>(codeText);
    if (parsed) return <CaseBriefBlock key={parsed.title || codeText.slice(0, 40)} payload={parsed} />;
  }

  if (language === 'apex-compare') {
    const parsed = safeParseJsonBlock<CompareMatrixPayload>(codeText);
    if (parsed) return <CompareMatrixBlock key={parsed.title || codeText.slice(0, 40)} payload={parsed} />;
  }

  if (language === 'apex-timeline') {
    const parsed = safeParseJsonBlock<TimelinePayload>(codeText);
    if (parsed) return <TimelineProcessBlock key={parsed.title || codeText.slice(0, 40)} payload={parsed} />;
  }

  // Never leak raw broken JSON to students if an apex-* interactive block was interrupted mid-stream
  if (language.startsWith('apex-')) {
    const friendlyLabel = APEX_BLOCK_LABELS[language] || 'Interactive study block';
    return (
      <div className="my-3 rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-4 py-3 flex items-center gap-2.5 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <span className="material-symbols-outlined text-[18px] text-light-secondary dark:text-dark-secondary shrink-0" aria-hidden="true">
          info
        </span>
        <span>
          {friendlyLabel} was interrupted before finishing. Tap <strong>Regenerate</strong> below to display it cleanly.
        </span>
      </div>
    );
  }

  // Fallback auto-detection: if the model emitted ```json or an untagged code block containing an apex interactive payload, render it interactively instead of showing raw JSON code
  if (!language || language === 'json' || language === 'jsonc') {
    const trimmed = codeText.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const parsed = safeParseJsonBlock<Record<string, unknown>>(trimmed);
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.kind === 'string' && KNOWN_VISUAL_KINDS.has(parsed.kind) && typeof parsed.title === 'string') {
          const vp = parsed as unknown as VisualPayload;
          return <InteractiveVisualCard key={`${vp.kind}:${vp.title}`} payload={vp} />;
        }
        if (typeof parsed.preset === 'string' && KNOWN_3D_PRESETS.has(parsed.preset) && typeof parsed.title === 'string') {
          const mp = parsed as unknown as Model3DPayload;
          return <Model3DCard key={`${mp.preset}:${mp.title}`} payload={mp} />;
        }
        if (Array.isArray(parsed.topBlocks) && Array.isArray(parsed.nodes) && typeof parsed.title === 'string') {
          const dp = parsed as unknown as DiagramPayload;
          return <DiagramCard key={dp.title} diagram={dp} />;
        }
        if (
          (Array.isArray(parsed.options) && typeof parsed.question === 'string') ||
          Array.isArray(parsed.questions)
        ) {
          const qp = parsed as unknown as QuizCheckPayload;
          return <QuickCheckBlock key={qp.title || qp.question || 'quiz'} payload={qp} />;
        }
        if (Array.isArray(parsed.cards) && typeof parsed.title === 'string') {
          const fp = parsed as unknown as FlashcardDeckPayload;
          return <FlashcardDeckBlock key={fp.title} payload={fp} />;
        }
        if (
          typeof parsed.title === 'string' &&
          (typeof parsed.ratio === 'string' ||
            typeof parsed.held === 'string' ||
            (typeof parsed.facts === 'string' && typeof parsed.issue === 'string'))
        ) {
          const cp = parsed as unknown as CaseBriefPayload;
          return <CaseBriefBlock key={cp.title} payload={cp} />;
        }
        if (
          typeof parsed.title === 'string' &&
          typeof parsed.leftTitle === 'string' &&
          typeof parsed.rightTitle === 'string' &&
          Array.isArray(parsed.rows)
        ) {
          const cmp = parsed as unknown as CompareMatrixPayload;
          return <CompareMatrixBlock key={cmp.title} payload={cmp} />;
        }
        if (
          typeof parsed.title === 'string' &&
          Array.isArray(parsed.steps) &&
          parsed.steps.length > 0 &&
          typeof (parsed.steps[0] as Record<string, unknown>)?.summary === 'string'
        ) {
          const tp = parsed as unknown as TimelinePayload;
          return <TimelineProcessBlock key={tp.title} payload={tp} />;
        }
      }
    }
  }

  // Stage 3: Upgrade valid XML/HTML and JSON lesson code blocks with Code <-> Visual Tree + collapsible Query Sandbox
  const normLang = (language || '').toLowerCase();
  const trimmedCode = codeText.trim();
  if ((normLang === 'xml' || normLang === 'html') && parseXmlToTree(trimmedCode)) {
    const formatted = trimmedCode.includes('\n') ? trimmedCode : prettyPrintXml(trimmedCode);
    return (
      <InteractiveSnippetCard
        lang={normLang.toUpperCase()}
        code={formatted}
        enableSandbox
        showCopyButton
      />
    );
  }
  if ((normLang === 'json' || normLang === 'jsonc') && parseJsonToTree(trimmedCode)) {
    let formattedJson = trimmedCode;
    if (!trimmedCode.includes('\n')) {
      try {
        formattedJson = JSON.stringify(JSON.parse(trimmedCode), null, 2);
      } catch {
        formattedJson = trimmedCode;
      }
    }
    return (
      <InteractiveSnippetCard
        lang="JSON"
        code={formattedJson}
        enableSandbox
        showCopyButton
      />
    );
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
    <div className="apex-markdown flex flex-col gap-3 md:gap-3.5 text-light-on-surface dark:text-dark-on-surface max-w-full min-w-0 w-full overflow-x-clip">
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
          td: ({ children }) => <td className="py-2 md:py-2.5 pr-3 md:pr-4 align-top min-w-[80px] break-words">{children}</td>,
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
