import { memo, ReactNode, useMemo, useState } from 'react';
import { RichInlineText } from './MathText';
import {
  evaluateJsonPathOnTree,
  evaluateXPathOnTree,
  isExpressionTestableForLang,
  JsonTreeNode,
  parseJsonToTree,
  parseXmlToTree,
  SnippetQueryResult,
  suggestSampleJsonQueries,
  suggestSampleXPathQueries,
  XmlTreeNode,
} from '../lib/snippetTreeEvaluator';

type PromptSegment =
  | { kind: 'prose'; text: string }
  | { kind: 'code'; lang: string; code: string };

export interface QuestionTestableOptions {
  options: string[];
  correctIndex?: number;
  selectedIndex?: number;
  enabled?: boolean;
}

/**
 * Pretty-print inline XML / HTML fragments with clean 2-space indentation,
 * keeping short leaf tags like <title>Data Mining</title> neatly on one line.
 */
export function prettyPrintXml(rawXml: string): string {
  const normalized = rawXml.replace(/>\s+</g, '><').trim();
  const tokens = normalized.match(/<\/?[a-zA-Z][\w:-]*(?:\s+[^<>]*?)?\/?>|[^<>]+/g);
  if (!tokens || tokens.length === 0) return rawXml.trim();

  const lines: string[] = [];
  let depth = 0;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i].trim();
    if (!token) continue;

    const isClose = token.startsWith('</');
    const isSelfClose = token.endsWith('/>');
    const isOpen =
      token.startsWith('<') &&
      !isClose &&
      !isSelfClose &&
      !token.startsWith('<!') &&
      !token.startsWith('<?');

    if (isOpen) {
      const next = tokens[i + 1]?.trim();
      const nextAfter = tokens[i + 2]?.trim();
      const tagNameMatch = /^<([a-zA-Z][\w:-]*)/.exec(token);
      const tagName = tagNameMatch?.[1] || '';

      // Keep short leaf elements like <title>Data Mining</title> on a single indented line
      if (
        next &&
        !next.startsWith('<') &&
        next.length <= 64 &&
        nextAfter &&
        nextAfter.toLowerCase() === `</${tagName.toLowerCase()}>`
      ) {
        lines.push(`${'  '.repeat(depth)}${token}${next}${nextAfter}`);
        i += 2;
        continue;
      }

      // Keep empty pair <tag></tag> on one line
      if (next && next.toLowerCase() === `</${tagName.toLowerCase()}>`) {
        lines.push(`${'  '.repeat(depth)}${token}${next}`);
        i += 1;
        continue;
      }

      lines.push(`${'  '.repeat(depth)}${token}`);
      depth += 1;
    } else if (isClose) {
      depth = Math.max(0, depth - 1);
      lines.push(`${'  '.repeat(depth)}${token}`);
    } else if (isSelfClose) {
      lines.push(`${'  '.repeat(depth)}${token}`);
    } else {
      lines.push(`${'  '.repeat(depth)}${token}`);
    }
  }

  return lines.join('\n');
}

function tryPrettyJson(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return JSON.stringify(parsed, null, 2);
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Find an inline XML/HTML block (matching opening & closing root tag with nested child tags)
 * inside a plain prose prompt and split it into prose + formatted XML code card.
 */
function splitInlineStructuredSnippets(text: string): PromptSegment[] {
  const segments: PromptSegment[] = [];
  let remaining = text;
  let guard = 0;

  while (remaining.length > 0 && guard < 8) {
    guard += 1;

    // 1. Detect inline XML/HTML fragment with matching root tag & at least 1 inner tag
    const openTagRe = /<([a-zA-Z][\w:-]*)(?:\s+[^<>]*?)?>/g;
    let foundXml: { start: number; end: number; code: string } | null = null;
    let m: RegExpExecArray | null;
    while ((m = openTagRe.exec(remaining)) !== null) {
      const fullTag = m[0];
      if (fullTag.endsWith('/>')) continue;
      const tagName = m[1];
      const closeToken = `</${tagName}>`;
      const closeIdx = remaining.indexOf(closeToken, m.index + fullTag.length);
      if (closeIdx > m.index) {
        const candidate = remaining.slice(m.index, closeIdx + closeToken.length);
        const tagCount = (candidate.match(/<[a-zA-Z/][\w:-]*/g) || []).length;
        // Require at least 3 tags total (e.g. root + child) so mentions like "the <chapter> element" stay inline
        if (tagCount >= 3) {
          foundXml = {
            start: m.index,
            end: closeIdx + closeToken.length,
            code: prettyPrintXml(candidate),
          };
          break;
        }
      }
    }

    // 2. Detect inline JSON object/array snippet
    let foundJson: { start: number; end: number; code: string } | null = null;
    const jsonStartIdx = remaining.search(/\{\s*"[^"]+"\s*:/);
    if (jsonStartIdx >= 0) {
      let braceDepth = 0;
      let inStr = false;
      let escaped = false;
      for (let i = jsonStartIdx; i < remaining.length; i++) {
        const ch = remaining[i];
        if (inStr) {
          if (escaped) {
            escaped = false;
          } else if (ch === '\\') {
            escaped = true;
          } else if (ch === '"') {
            inStr = false;
          }
          continue;
        }
        if (ch === '"') {
          inStr = true;
        } else if (ch === '{') {
          braceDepth += 1;
        } else if (ch === '}') {
          braceDepth -= 1;
          if (braceDepth === 0) {
            const candidate = remaining.slice(jsonStartIdx, i + 1);
            const pretty = candidate.length >= 18 ? tryPrettyJson(candidate) : null;
            if (pretty) {
              foundJson = { start: jsonStartIdx, end: i + 1, code: pretty };
            }
            break;
          }
        }
      }
    }

    // Pick whichever structured snippet appears earliest
    const earliest =
      foundXml && foundJson
        ? foundXml.start <= foundJson.start
          ? { ...foundXml, lang: 'XML' }
          : { ...foundJson, lang: 'JSON' }
        : foundXml
          ? { ...foundXml, lang: 'XML' }
          : foundJson
            ? { ...foundJson, lang: 'JSON' }
            : null;

    if (!earliest) {
      segments.push({ kind: 'prose', text: remaining });
      break;
    }

    const before = remaining.slice(0, earliest.start).trim();
    if (before) {
      segments.push({ kind: 'prose', text: before });
    }
    segments.push({ kind: 'code', lang: earliest.lang, code: earliest.code });
    remaining = remaining.slice(earliest.end).trim();
  }

  return segments;
}

function parsePromptSegments(raw: string): PromptSegment[] {
  if (!raw) return [];
  const fencedRe = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
  const out: PromptSegment[] = [];
  let lastIndex = 0;

  for (const match of raw.matchAll(fencedRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      const before = raw.slice(lastIndex, idx).trim();
      if (before) {
        out.push(...splitInlineStructuredSnippets(before));
      }
    }
    const langRaw = (match[1] || '').trim().toUpperCase();
    let codeBody = (match[2] || '').trim();
    let lang = langRaw || 'CODE';
    if (!langRaw) {
      if (/^<[a-zA-Z]/.test(codeBody)) lang = 'XML';
      else if (/^\s*[{[]/.test(codeBody) && tryPrettyJson(codeBody)) lang = 'JSON';
      else if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER)\b/i.test(codeBody)) lang = 'SQL';
    }
    if ((lang === 'XML' || lang === 'HTML') && !codeBody.includes('\n')) {
      codeBody = prettyPrintXml(codeBody);
    } else if (lang === 'JSON' && !codeBody.includes('\n')) {
      codeBody = tryPrettyJson(codeBody) || codeBody;
    }
    out.push({ kind: 'code', lang, code: codeBody });
    lastIndex = idx + match[0].length;
  }

  if (lastIndex < raw.length) {
    const tail = raw.slice(lastIndex).trim();
    if (tail) {
      out.push(...splitInlineStructuredSnippets(tail));
    }
  }

  return out;
}

/**
 * Map each line of a pretty-printed XML snippet to the XML node IDs that open on that line
 * (exact 1-to-1 order with `parseXmlToTree` counter `xml-0`, `xml-1`, ...).
 */
function mapXmlLinesToNodeIds(lines: string[]): Array<string | null> {
  let idCounter = 0;
  return lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('<') || trimmed.startsWith('</') || trimmed.startsWith('<!--') || trimmed.startsWith('<?') || trimmed.startsWith('<!')) {
      return null;
    }
    if (/^<[a-zA-Z][\w:-]*/.test(trimmed)) {
      return `xml-${idCounter++}`;
    }
    return null;
  });
}

function highlightXmlLine(
  line: string,
  lineKey: string,
  nodeId: string | null,
  matchedAttrKeys: Set<string>
): ReactNode[] {
  const parts = line.split(/(<\/?[a-zA-Z][\w:-]*(?:\s+[^<>]*?)?\/?>)/g);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('<') && part.endsWith('>')) {
      const tagMatch = /^(<\/?)([a-zA-Z][\w:-]*)([\s\S]*?)(\/?>)$/.exec(part);
      if (!tagMatch) {
        return (
          <span key={`${lineKey}-${idx}`} className="text-emerald-700 dark:text-emerald-300">
            {part}
          </span>
        );
      }
      const [, openBracket, tagName, attrsRaw, closeBracket] = tagMatch;
      const attrNodes: ReactNode[] = [];
      if (attrsRaw) {
        const attrTokens = attrsRaw.split(
          /([a-zA-Z_:][\w:.-]*\s*=\s*"[^"]*"|[a-zA-Z_:][\w:.-]*\s*=\s*'[^']*')/g
        );
        attrTokens.forEach((tok, aIdx) => {
          const kv = /^([a-zA-Z_:][\w:.-]*)(\s*=\s*)(["'][^"']*["'])$/.exec(tok);
          if (kv) {
            const isMatchedAttr = Boolean(nodeId && matchedAttrKeys.has(`${nodeId}::@${kv[1]}`));
            attrNodes.push(
              <span
                key={`${lineKey}-${idx}-a-${aIdx}`}
                className={
                  isMatchedAttr
                    ? 'rounded bg-amber-300/60 dark:bg-amber-400/30 ring-1 ring-amber-600/60 dark:ring-amber-300/60 px-1 py-0.5 font-semibold'
                    : undefined
                }
              >
                <span className="text-amber-800 dark:text-amber-300">{kv[1]}</span>
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">{kv[2]}</span>
                <span className="text-sky-700 dark:text-sky-300">{kv[3]}</span>
              </span>
            );
          } else if (tok) {
            attrNodes.push(<span key={`${lineKey}-${idx}-a-${aIdx}`}>{tok}</span>);
          }
        });
      }
      return (
        <span key={`${lineKey}-${idx}`}>
          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">{openBracket}</span>
          <span className="font-semibold text-emerald-800 dark:text-emerald-300">{tagName}</span>
          {attrNodes}
          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">{closeBracket}</span>
        </span>
      );
    }
    return (
      <span key={`${lineKey}-${idx}`} className="text-light-on-surface dark:text-dark-on-surface">
        {part}
      </span>
    );
  });
}

function highlightJsonLine(line: string, lineKey: string): ReactNode[] {
  const parts = line.split(
    /("(?:\\.|[^"\\])*"\s*:|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|\b-?\d+(?:\.\d+)?\b)/g
  );
  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^".*":$/.test(part.trim())) {
      return (
        <span key={`${lineKey}-${idx}`} className="font-medium text-emerald-800 dark:text-emerald-300">
          {part}
        </span>
      );
    }
    if (part.startsWith('"')) {
      return (
        <span key={`${lineKey}-${idx}`} className="text-sky-700 dark:text-sky-300">
          {part}
        </span>
      );
    }
    if (/^(?:true|false|null)$/.test(part)) {
      return (
        <span key={`${lineKey}-${idx}`} className="font-semibold text-amber-700 dark:text-amber-300">
          {part}
        </span>
      );
    }
    if (/^-?\d+(?:\.\d+)?$/.test(part)) {
      return (
        <span key={`${lineKey}-${idx}`} className="text-purple-700 dark:text-purple-300">
          {part}
        </span>
      );
    }
    return <span key={`${lineKey}-${idx}`}>{part}</span>;
  });
}

function highlightSqlLine(line: string, lineKey: string): ReactNode[] {
  const parts = line.split(
    /(\b(?:SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP BY|ORDER BY|HAVING|INSERT INTO|VALUES|UPDATE|SET|DELETE|CREATE TABLE|PRIMARY KEY|FOREIGN KEY|REFERENCES|AND|OR|NOT|IN|AS|DISTINCT|COUNT|SUM|AVG|MIN|MAX|LIMIT)\b|'[^']*')/gi
  );
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith("'")) {
      return (
        <span key={`${lineKey}-${idx}`} className="text-sky-700 dark:text-sky-300">
          {part}
        </span>
      );
    }
    if (
      /^(?:SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP BY|ORDER BY|HAVING|INSERT INTO|VALUES|UPDATE|SET|DELETE|CREATE TABLE|PRIMARY KEY|FOREIGN KEY|REFERENCES|AND|OR|NOT|IN|AS|DISTINCT|COUNT|SUM|AVG|MIN|MAX|LIMIT)$/i.test(
        part
      )
    ) {
      return (
        <span key={`${lineKey}-${idx}`} className="font-semibold text-emerald-800 dark:text-emerald-300">
          {part}
        </span>
      );
    }
    return <span key={`${lineKey}-${idx}`}>{part}</span>;
  });
}

/** Interactive expandable XML tree node view */
function XmlTreeBranch({
  node,
  depth,
  matchedNodeIds,
  matchedAttrKeys,
}: {
  node: XmlTreeNode;
  depth: number;
  matchedNodeIds: Set<string>;
  matchedAttrKeys: Set<string>;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const hasChildren = node.children.length > 0;
  const isNodeMatched = matchedNodeIds.has(node.id);
  const hasMatchedAttr = node.attrs.some((a) => matchedAttrKeys.has(`${node.id}::@${a.name}`));

  return (
    <div className={depth > 0 ? 'pl-3.5 sm:pl-4 border-l border-light-outline-variant/70 dark:border-dark-outline-variant/70 ml-2 mt-1' : ''}>
      <div
        className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded px-2 py-1 text-[12.5px] sm:text-[13px] transition-colors ${
          isNodeMatched && !hasMatchedAttr
            ? 'bg-emerald-600/15 dark:bg-emerald-400/20 ring-1 ring-emerald-700/50 dark:ring-emerald-300/50'
            : hasMatchedAttr
              ? 'bg-amber-500/10 dark:bg-amber-400/10 ring-1 ring-amber-600/40 dark:ring-amber-300/40'
              : 'hover:bg-light-surface-container/60 dark:hover:bg-dark-surface-container-high/50'
        }`}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? `Expand ${node.tag}` : `Collapse ${node.tag}`}
            className="inline-flex items-center justify-center w-8 h-8 -ml-1 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              {collapsed ? 'chevron_right' : 'expand_more'}
            </span>
          </button>
        ) : (
          <span className="inline-block w-3.5 text-center font-mono text-[11px] text-light-on-surface-variant/60 dark:text-dark-on-surface-variant/60 shrink-0" aria-hidden="true">
            •
          </span>
        )}

        <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-300">
          &lt;{node.tag}&gt;
        </span>

        {node.sameTagSiblingCount > 1 && (
          <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
            [{node.siblingIndex}]
          </span>
        )}

        {node.attrs.map((attr, idx) => {
          const isAttrHit = matchedAttrKeys.has(`${node.id}::@${attr.name}`);
          return (
            <span
              key={`${node.id}-attr-${idx}`}
              className={`font-mono text-[12px] rounded px-1.5 py-0.5 ${
                isAttrHit
                  ? 'bg-amber-300/65 dark:bg-amber-400/35 ring-1 ring-amber-700/60 dark:ring-amber-300/70 text-light-on-surface dark:text-dark-on-surface font-semibold'
                  : 'bg-light-surface-container/80 dark:bg-dark-surface-container-high/80 text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }`}
            >
              <span className="text-amber-800 dark:text-amber-300">@{attr.name}</span>
              <span>=</span>
              <span className="text-sky-700 dark:text-sky-300">&quot;{attr.value}&quot;</span>
            </span>
          );
        })}

        {node.text && (
          <span className="font-body text-[12.5px] text-light-on-surface dark:text-dark-on-surface break-words">
            &ldquo;{node.text}&rdquo;
          </span>
        )}

        {(isNodeMatched || hasMatchedAttr) && (
          <span className="ml-auto font-label text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
            ✓ Matched
          </span>
        )}
      </div>

      {hasChildren && !collapsed && (
        <div className="flex flex-col">
          {node.children.map((child) => (
            <XmlTreeBranch
              key={child.id}
              node={child}
              depth={depth + 1}
              matchedNodeIds={matchedNodeIds}
              matchedAttrKeys={matchedAttrKeys}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Interactive expandable JSON tree node view */
function JsonTreeBranch({
  node,
  depth,
  matchedNodeIds,
}: {
  node: JsonTreeNode;
  depth: number;
  matchedNodeIds: Set<string>;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const hasChildren = node.children.length > 0;
  const isMatched = matchedNodeIds.has(node.id);

  return (
    <div className={depth > 0 ? 'pl-3.5 sm:pl-4 border-l border-light-outline-variant/70 dark:border-dark-outline-variant/70 ml-2 mt-1' : ''}>
      <div
        className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded px-2 py-1 text-[12.5px] sm:text-[13px] transition-colors ${
          isMatched
            ? 'bg-emerald-600/15 dark:bg-emerald-400/20 ring-1 ring-emerald-700/50 dark:ring-emerald-300/50'
            : 'hover:bg-light-surface-container/60 dark:hover:bg-dark-surface-container-high/50'
        }`}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? `Expand ${node.keyLabel}` : `Collapse ${node.keyLabel}`}
            className="inline-flex items-center justify-center w-8 h-8 -ml-1 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              {collapsed ? 'chevron_right' : 'expand_more'}
            </span>
          </button>
        ) : (
          <span className="inline-block w-3.5 text-center font-mono text-[11px] text-light-on-surface-variant/60 dark:text-dark-on-surface-variant/60 shrink-0" aria-hidden="true">
            •
          </span>
        )}

        <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-300">
          {node.keyLabel}
        </span>

        {!hasChildren ? (
          <>
            <span className="font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">:</span>
            <span
              className={`font-mono break-all ${
                node.valueType === 'string'
                  ? 'text-sky-700 dark:text-sky-300'
                  : node.valueType === 'number'
                    ? 'text-purple-700 dark:text-purple-300'
                    : 'text-amber-700 dark:text-amber-300'
              }`}
            >
              {node.valuePreview}
            </span>
          </>
        ) : (
          <span className="font-mono text-[11.5px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {node.valuePreview}
          </span>
        )}

        {isMatched && (
          <span className="ml-auto font-label text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
            ✓ Matched
          </span>
        )}
      </div>

      {hasChildren && !collapsed && (
        <div className="flex flex-col">
          {node.children.map((child) => (
            <JsonTreeBranch
              key={child.id}
              node={child}
              depth={depth + 1}
              matchedNodeIds={matchedNodeIds}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function CodeSnippetCard({
  lang,
  code,
  testableOptions,
  enableSandbox = false,
  showCopyButton = false,
}: {
  lang: string;
  code: string;
  testableOptions?: QuestionTestableOptions;
  enableSandbox?: boolean;
  showCopyButton?: boolean;
}) {
  const lines = useMemo(() => code.split('\n'), [code]);
  const upper = lang.toUpperCase();
  const isXml = upper === 'XML' || upper === 'HTML';
  const isJson = upper === 'JSON';

  const xmlTree = useMemo(() => (isXml ? parseXmlToTree(code) : null), [isXml, code]);
  const jsonTree = useMemo(() => (isJson ? parseJsonToTree(code) : null), [isJson, code]);
  const supportsTree = Boolean(xmlTree || jsonTree);

  const [viewMode, setViewMode] = useState<'code' | 'tree'>('code');
  const [testedOptIdx, setTestedOptIdx] = useState<number | null>(null);
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [sandboxQuery, setSandboxQuery] = useState('');
  const [copied, setCopied] = useState(false);

  const lineXmlNodeIds = useMemo(
    () => (isXml ? mapXmlLinesToNodeIds(lines) : []),
    [isXml, lines]
  );

  const sampleQueries = useMemo(() => {
    if (!enableSandbox || !supportsTree) return [];
    if (xmlTree) return suggestSampleXPathQueries(xmlTree);
    if (jsonTree) return suggestSampleJsonQueries(jsonTree);
    return [];
  }, [enableSandbox, supportsTree, xmlTree, jsonTree]);

  // Determine if Tap-to-Highlight option testing is applicable for this snippet
  const runnableOptions = useMemo(() => {
    if (!testableOptions?.enabled || !supportsTree) return [];
    const opts = testableOptions.options || [];
    const validCount = opts.filter((o) => isExpressionTestableForLang(o, upper)).length;
    if (validCount < 2) return [];
    return opts.map((opt, idx) => ({
      idx,
      letter: String.fromCharCode(65 + idx),
      raw: opt.trim(),
      testable: isExpressionTestableForLang(opt, upper),
    }));
  }, [testableOptions, supportsTree, upper]);

  const activeResult = useMemo<SnippetQueryResult | null>(() => {
    // 1. Tap-to-highlight option tester takes precedence when an option is selected
    if (testedOptIdx !== null) {
      const item = runnableOptions.find((r) => r.idx === testedOptIdx);
      if (!item || !item.testable) return null;
      if (xmlTree) return evaluateXPathOnTree(xmlTree, item.raw);
      if (jsonTree) return evaluateJsonPathOnTree(jsonTree, item.raw);
      return null;
    }
    // 2. Lesson Query Sandbox live evaluation
    const trimmedQuery = sandboxQuery.trim();
    if (enableSandbox && sandboxOpen && trimmedQuery) {
      if (xmlTree) return evaluateXPathOnTree(xmlTree, trimmedQuery);
      if (jsonTree) return evaluateJsonPathOnTree(jsonTree, trimmedQuery);
    }
    return null;
  }, [testedOptIdx, runnableOptions, xmlTree, jsonTree, enableSandbox, sandboxOpen, sandboxQuery]);

  const matchedNodeSet = useMemo(
    () => new Set(activeResult?.matchedNodeIds || []),
    [activeResult]
  );
  const matchedAttrSet = useMemo(
    () => new Set(activeResult?.matchedAttrKeys || []),
    [activeResult]
  );

  // For JSON code view highlighting, match lines containing the matched leaf key or value
  const matchedJsonCodeHints = useMemo(() => {
    if (!isJson || !activeResult || activeResult.matchedJsonPaths.length === 0) return new Set<string>();
    const keys = new Set<string>();
    for (const p of activeResult.matchedJsonPaths) {
      const seg = p.split('.').pop();
      if (seg && !seg.startsWith('[')) keys.add(`"${seg}":`);
    }
    return keys;
  }, [isJson, activeResult]);

  const handleCopyCode = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="my-2.5 rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/90 dark:bg-dark-surface-container overflow-hidden max-w-full min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface-container/70 dark:bg-dark-surface-container-high/70">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {upper}
          </span>
          <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
            · {lines.length} {lines.length === 1 ? 'line' : 'lines'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {enableSandbox && supportsTree && (
            <button
              type="button"
              aria-expanded={sandboxOpen}
              onClick={() => {
                setSandboxOpen((prev) => {
                  const next = !prev;
                  if (!next) setSandboxQuery('');
                  return next;
                });
              }}
              className={`min-h-[36px] inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[12px] font-label transition-colors whitespace-nowrap shrink-0 ${
                sandboxOpen
                  ? 'border-light-primary/50 dark:border-dark-primary/50 bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-semibold'
                  : 'border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                terminal
              </span>
              <span>{sandboxOpen ? 'Hide sandbox' : 'Try query'}</span>
            </button>
          )}

          {supportsTree && (
            <div
              role="tablist"
              aria-label="Snippet view mode"
              className="inline-flex items-center gap-0.5 rounded-md bg-light-surface-container-high/80 dark:bg-dark-surface-container/90 p-0.5 shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'code'}
                onClick={() => setViewMode('code')}
                className={`min-h-[32px] px-2.5 py-1 rounded text-[12px] font-label transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'code'
                    ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface shadow-xs font-semibold'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                Code
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'tree'}
                onClick={() => setViewMode('tree')}
                className={`min-h-[32px] px-2.5 py-1 rounded text-[12px] font-label transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'tree'
                    ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface shadow-xs font-semibold'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                Visual Tree
              </button>
            </div>
          )}

          {showCopyButton && (
            <button
              type="button"
              onClick={handleCopyCode}
              aria-label="Copy snippet"
              className="min-h-[36px] inline-flex items-center gap-1 rounded-md border border-transparent hover:border-light-outline-variant/70 dark:hover:border-dark-outline-variant/70 px-2.5 py-1 text-[12px] font-label text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface whitespace-nowrap shrink-0 transition-colors"
            >
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                {copied ? 'check' : 'content_copy'}
              </span>
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          )}
        </div>
      </div>

      {viewMode === 'tree' && supportsTree ? (
        <div className="p-2.5 sm:p-3 overflow-x-auto max-w-full">
          {xmlTree && (
            <XmlTreeBranch
              node={xmlTree}
              depth={0}
              matchedNodeIds={matchedNodeSet}
              matchedAttrKeys={matchedAttrSet}
            />
          )}
          {jsonTree && (
            <JsonTreeBranch node={jsonTree} depth={0} matchedNodeIds={matchedNodeSet} />
          )}
        </div>
      ) : (
        <pre className="p-3 sm:p-3.5 overflow-x-auto max-w-full font-mono text-[12.5px] sm:text-[13px] leading-[1.6] text-light-on-surface dark:text-dark-on-surface m-0">
          <code>
            {lines.map((line, i) => {
              const xmlNodeId = isXml ? lineXmlNodeIds[i] : null;
              const isXmlLineHit = Boolean(xmlNodeId && matchedNodeSet.has(xmlNodeId));
              const isJsonLineHit =
                isJson &&
                matchedJsonCodeHints.size > 0 &&
                Array.from(matchedJsonCodeHints).some((hint) => line.includes(hint));
              const isLineHighlighted = isXmlLineHit || isJsonLineHit;

              return (
                <span
                  key={i}
                  className={`block whitespace-pre rounded px-1 -mx-1 transition-colors ${
                    isLineHighlighted
                      ? 'bg-emerald-600/12 dark:bg-emerald-400/15'
                      : ''
                  }`}
                >
                  {isXml
                    ? highlightXmlLine(line, `l-${i}`, xmlNodeId, matchedAttrSet)
                    : isJson
                      ? highlightJsonLine(line, `l-${i}`)
                      : upper === 'SQL'
                        ? highlightSqlLine(line, `l-${i}`)
                        : line}
                </span>
              );
            })}
          </code>
        </pre>
      )}

      {/* Stage 2: Tap-to-Highlight Option Tester (shown only post-answer in Quiz Results & answered Quick Checks) */}
      {runnableOptions.length >= 2 && (
        <div className="border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface-container-lowest/80 dark:bg-dark-surface-container-low/80 px-3 py-2.5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-label text-[11.5px] text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[15px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                ads_click
              </span>
              <span>Tap an option to test live on this {upper}</span>
            </span>
            {testedOptIdx !== null && (
              <button
                type="button"
                onClick={() => setTestedOptIdx(null)}
                className="min-h-[34px] rounded-full px-2.5 py-1 font-label text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-primary dark:hover:text-dark-primary whitespace-nowrap transition-colors"
              >
                Clear highlight
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {runnableOptions.map((opt) => {
              const isActive = testedOptIdx === opt.idx;
              const isCorrectChoice = testableOptions?.correctIndex === opt.idx;
              const isStudentWrong =
                typeof testableOptions?.selectedIndex === 'number' &&
                testableOptions.selectedIndex === opt.idx &&
                testableOptions.selectedIndex !== testableOptions.correctIndex;

              return (
                <button
                  key={opt.idx}
                  type="button"
                  disabled={!opt.testable}
                  onClick={() => setTestedOptIdx((curr) => (curr === opt.idx ? null : opt.idx))}
                  className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11.5px] transition-colors max-w-full ${
                    isActive
                      ? 'border-light-primary dark:border-dark-primary bg-light-primary/12 dark:bg-dark-primary/20 text-light-on-surface dark:text-dark-on-surface font-semibold'
                      : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary/50 dark:hover:border-dark-primary/50'
                  } disabled:opacity-45`}
                >
                  <span className="font-sans font-semibold shrink-0">{opt.letter}.</span>
                  <span className="truncate max-w-[210px] sm:max-w-[280px]">{opt.raw}</span>
                  {isCorrectChoice && (
                    <span
                      className="font-sans text-[10px] font-semibold text-emerald-800 dark:text-emerald-300 shrink-0"
                      aria-label="Correct option"
                    >
                      ✓
                    </span>
                  )}
                  {isStudentWrong && (
                    <span
                      className="font-sans text-[10px] font-semibold text-light-error dark:text-red-300 shrink-0"
                      aria-label="Your previous choice"
                    >
                      ✕
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {activeResult && (
            <div
              role="status"
              className={`rounded-md px-2.5 py-2 font-body text-[12.5px] flex items-start gap-2 border ${
                activeResult.values.length > 0
                  ? 'border-emerald-700/30 dark:border-emerald-400/35 bg-emerald-600/8 dark:bg-emerald-400/10 text-light-on-surface dark:text-dark-on-surface'
                  : 'border-amber-700/30 dark:border-amber-400/35 bg-amber-500/8 dark:bg-amber-400/10 text-light-on-surface dark:text-dark-on-surface'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[16px] mt-0.5 shrink-0 ${
                  activeResult.values.length > 0
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-amber-700 dark:text-amber-300'
                }`}
                aria-hidden="true"
              >
                {activeResult.values.length > 0 ? 'check_circle' : 'error_outline'}
              </span>
              <span className="min-w-0 break-words leading-[1.45]">{activeResult.summary}</span>
            </div>
          )}
        </div>
      )}

      {/* Stage 3: Collapsible Interactive Query Sandbox inside lessons */}
      {enableSandbox && sandboxOpen && supportsTree && (
        <div className="border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface-container-lowest/85 dark:bg-dark-surface-container-low/85 px-3 py-2.5 flex flex-col gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <input
              type="text"
              value={sandboxQuery}
              onChange={(e) => setSandboxQuery(e.target.value)}
              placeholder={
                isXml
                  ? 'Type an XPath query, e.g. /book/chapters/chapter[2]/@number'
                  : 'Type a JSON path, e.g. $.book.title'
              }
              aria-label={isXml ? 'Test XPath query' : 'Test JSON path query'}
              className="flex-1 min-w-0 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface px-2.5 py-1.5 font-mono text-[12px] text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/65 dark:placeholder:text-dark-on-surface-variant/65 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
            />
            {sandboxQuery && (
              <button
                type="button"
                onClick={() => setSandboxQuery('')}
                className="min-h-[36px] rounded-md px-2.5 py-1 font-label text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-primary dark:hover:text-dark-primary whitespace-nowrap shrink-0 transition-colors"
              >
                Clear
              </button>
            )}
          </div>

          {sampleQueries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Try:
              </span>
              {sampleQueries.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setSandboxQuery(sample)}
                  className={`min-h-[34px] rounded border px-2.5 py-1 font-mono text-[11.5px] transition-colors max-w-full truncate ${
                    sandboxQuery.trim() === sample
                      ? 'border-light-primary dark:border-dark-primary bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-semibold'
                      : 'border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface dark:bg-dark-surface text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary/50 dark:hover:border-dark-primary/50'
                  }`}
                >
                  {sample}
                </button>
              ))}
            </div>
          )}

          {sandboxQuery.trim() && activeResult && (
            <div
              role="status"
              className={`rounded-md px-2.5 py-2 font-body text-[12.5px] flex items-start gap-2 border ${
                activeResult.values.length > 0
                  ? 'border-emerald-700/30 dark:border-emerald-400/35 bg-emerald-600/8 dark:bg-emerald-400/10 text-light-on-surface dark:text-dark-on-surface'
                  : 'border-amber-700/30 dark:border-amber-400/35 bg-amber-500/8 dark:bg-amber-400/10 text-light-on-surface dark:text-dark-on-surface'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[16px] mt-0.5 shrink-0 ${
                  activeResult.values.length > 0
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-amber-700 dark:text-amber-300'
                }`}
                aria-hidden="true"
              >
                {activeResult.values.length > 0 ? 'check_circle' : 'error_outline'}
              </span>
              <span className="min-w-0 break-words leading-[1.45]">{activeResult.summary}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const InteractiveSnippetCard = memo(CodeSnippetCard);

/** Render inline backtick `code` and inline XML tags like <chapter> or @number cleanly alongside KaTeX math */
function InlineProseWithCode({ text }: { text: string }) {
  const tokens = text.split(/(`[^`\n]+`|@[a-zA-Z_][\w.-]*|<\/?[a-zA-Z][\w:-]*\/?>)/g);
  return (
    <>
      {tokens.map((tok, idx) => {
        if (!tok) return null;
        if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
          return (
            <code
              key={idx}
              className="rounded bg-light-surface-container dark:bg-dark-surface-container-high px-1.5 py-0.5 font-mono text-[0.88em] text-light-primary dark:text-dark-primary break-words"
            >
              {tok.slice(1, -1)}
            </code>
          );
        }
        if (/^@[a-zA-Z_][\w.-]*$/.test(tok) || /^<\/?[a-zA-Z][\w:-]*\/?>$/.test(tok)) {
          return (
            <code
              key={idx}
              className="rounded bg-light-surface-container dark:bg-dark-surface-container-high px-1.5 py-0.5 font-mono text-[0.88em] text-emerald-800 dark:text-emerald-300"
            >
              {tok}
            </code>
          );
        }
        return <RichInlineText key={idx} text={tok} />;
      })}
    </>
  );
}

export function isCodeLikeOption(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed || trimmed.length > 180) return false;
  // Don't treat explicit LaTeX math strings as monospace code
  if (trimmed.includes('$') || trimmed.includes('\\(') || trimmed.includes('\\[')) return false;
  // XPath / file paths / URLs / selectors
  if (/^\/{1,2}[a-zA-Z_*@.]/.test(trimmed)) return true;
  // XML / HTML tag expression
  if (/^<[a-zA-Z][\w:-]*[\s\S]*>$/.test(trimmed)) return true;
  // JSON / array literal
  if (/^[{[][\s\S]*[}\]]$/.test(trimmed)) return true;
  // JSONPath / dot-bracket path
  if (/^(?:\$|[a-zA-Z_][\w$]*)(?:\.[a-zA-Z_*][\w$]*|\[\d+\]|\["[^"]+"\]|\['[^']+'\])+/.test(trimmed) && !/\s/.test(trimmed)) {
    return true;
  }
  // SQL statements
  if (/^(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH)\s+/i.test(trimmed)) return true;
  // Programming / CLI / Big-O / attribute expressions
  if (
    /\/@[a-zA-Z_]|\[\d+\]|\b(?:def|function|const|let|var|return|import|class)\s+|=>|->|::/.test(trimmed) &&
    trimmed.split(/\s+/).length <= 10
  ) {
    return true;
  }
  return false;
}

export const QuestionRichText = memo(function QuestionRichText({
  text,
  className,
  testableOptions,
}: {
  text: string;
  className?: string;
  testableOptions?: QuestionTestableOptions;
}) {
  const segments = useMemo(() => parsePromptSegments(text), [text]);
  if (!text) return null;

  if (segments.length === 1 && segments[0].kind === 'prose') {
    return (
      <span className={className ? `min-w-0 max-w-full break-words ${className}` : 'min-w-0 max-w-full break-words'}>
        <InlineProseWithCode text={segments[0].text} />
      </span>
    );
  }

  // Attach testableOptions only to the first structured code snippet in the prompt
  let attachedTester = false;

  return (
    <div className={className ? `flex flex-col gap-1.5 min-w-0 max-w-full ${className}` : 'flex flex-col gap-1.5 min-w-0 max-w-full'}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'code') {
          const upper = seg.lang.toUpperCase();
          const canAttach =
            !attachedTester &&
            Boolean(testableOptions?.enabled) &&
            (upper === 'XML' || upper === 'HTML' || upper === 'JSON');
          if (canAttach) attachedTester = true;
          return (
            <CodeSnippetCard
              key={idx}
              lang={seg.lang}
              code={seg.code}
              testableOptions={canAttach ? testableOptions : undefined}
            />
          );
        }
        return (
          <span key={idx} className="min-w-0 max-w-full break-words">
            <InlineProseWithCode text={seg.text} />
          </span>
        );
      })}
    </div>
  );
});

export const OptionRichText = memo(function OptionRichText({ text }: { text: string }) {
  const cleaned = (text || '').trim();

  const { prefix, body, isCode } = useMemo(() => {
    const match = cleaned.match(/^([A-D]\.\s+)(.+)$/);
    const pfx = match ? match[1] : '';
    const content = match ? match[2].trim() : cleaned;
    return {
      prefix: pfx,
      body: content,
      isCode: isCodeLikeOption(content),
    };
  }, [cleaned]);

  if (!cleaned) return null;

  if (isCode) {
    // Highlight subtle XPath / code syntax tokens (@attr, [index], //) so differences stand out immediately
    const tokens = body.split(/(@[a-zA-Z_][\w.-]*|\[\d+\]|\/\/)/g);
    return (
      <span className="inline-flex flex-wrap items-center gap-1 max-w-full">
        {prefix && <span className="font-semibold">{prefix}</span>}
        <code className="font-mono text-[13px] sm:text-[14px] leading-snug text-light-on-surface dark:text-dark-on-surface bg-light-surface-container/60 dark:bg-dark-surface-container-high/60 px-2 py-0.5 rounded break-all inline-block max-w-full">
          {tokens.map((tok, i) => {
            if (!tok) return null;
            if (tok.startsWith('@')) {
              return (
                <span key={i} className="font-semibold text-amber-800 dark:text-amber-300">
                  {tok}
                </span>
              );
            }
            if (/^\[\d+\]$/.test(tok)) {
              return (
                <span key={i} className="font-semibold text-emerald-800 dark:text-emerald-300">
                  {tok}
                </span>
              );
            }
            if (tok === '//') {
              return (
                <span key={i} className="font-semibold text-sky-700 dark:text-sky-300">
                  {tok}
                </span>
              );
            }
            return <span key={i}>{tok}</span>;
          })}
        </code>
      </span>
    );
  }

  return <InlineProseWithCode text={cleaned} />;
});
