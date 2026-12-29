export interface XmlAttr {
  name: string;
  value: string;
}

export interface XmlTreeNode {
  id: string;
  tag: string;
  attrs: XmlAttr[];
  text: string;
  children: XmlTreeNode[];
  siblingIndex: number; // 1-based among same-tag siblings
  sameTagSiblingCount: number;
}

export interface JsonTreeNode {
  id: string;
  keyLabel: string;
  rawKey: string | number | null;
  path: string;
  valueType: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';
  valuePreview: string;
  rawValue: unknown;
  children: JsonTreeNode[];
}

export interface SnippetQueryResult {
  supported: boolean;
  matchedNodeIds: string[];
  matchedAttrKeys: string[]; // `${nodeId}::@${attrName}`
  matchedJsonPaths: string[];
  values: string[];
  summary: string;
}

function stripOptionPrefix(expr: string): string {
  return (expr || '')
    .trim()
    .replace(/^[A-D]\.\s+/, '')
    .replace(/^`(.+)`$/, '$1')
    .trim();
}

export function isExpressionTestableForLang(rawExpr: string, lang: string): boolean {
  const expr = stripOptionPrefix(rawExpr);
  if (!expr || expr.length > 160) return false;
  const upper = lang.toUpperCase();
  if (upper === 'XML' || upper === 'HTML') {
    return /^\/{1,2}[a-zA-Z_*@.]/.test(expr) && !/\s{2,}/.test(expr);
  }
  if (upper === 'JSON') {
    return /^(?:\$|[a-zA-Z_][\w$]*)(?:\.\.[a-zA-Z_*][\w$]*|\.[a-zA-Z_*][\w$]*|\[\d+\]|\["[^"]+"\]|\['[^']+'\])+/.test(
      expr
    );
  }
  return false;
}

/**
 * Deterministic lightweight XML/HTML parser into a visual tree with 1-based same-tag sibling indices.
 */
export function parseXmlToTree(rawXml: string): XmlTreeNode | null {
  const cleaned = (rawXml || '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .trim();
  if (!cleaned.startsWith('<')) return null;

  const tokens = cleaned.match(/<\/?[a-zA-Z][\w:-]*(?:\s+[^<>]*?)?\/?>|[^<>]+/g);
  if (!tokens || tokens.length === 0) return null;

  const dummyRoot: XmlTreeNode = {
    id: 'root',
    tag: '__root__',
    attrs: [],
    text: '',
    children: [],
    siblingIndex: 1,
    sameTagSiblingCount: 1,
  };
  const stack: XmlTreeNode[] = [dummyRoot];
  let idCounter = 0;

  for (const rawToken of tokens) {
    const token = rawToken.trim();
    if (!token) continue;

    if (token.startsWith('</')) {
      const closeName = /^<\/([a-zA-Z][\w:-]*)\s*>$/.exec(token)?.[1];
      if (closeName && stack.length > 1) {
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].tag.toLowerCase() === closeName.toLowerCase()) {
            stack.length = i;
            break;
          }
        }
      }
      continue;
    }

    if (token.startsWith('<')) {
      const isSelfClose = token.endsWith('/>');
      const m = /^<([a-zA-Z][\w:-]*)([\s\S]*?)\/?>$/.exec(token);
      if (!m) continue;
      const tag = m[1];
      const attrsRaw = m[2] || '';
      const attrs: XmlAttr[] = [];
      const attrRe = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(attrsRaw)) !== null) {
        attrs.push({ name: am[1], value: am[2] ?? am[3] ?? '' });
      }

      const node: XmlTreeNode = {
        id: `xml-${idCounter++}`,
        tag,
        attrs,
        text: '',
        children: [],
        siblingIndex: 1,
        sameTagSiblingCount: 1,
      };
      const parent = stack[stack.length - 1];
      parent.children.push(node);
      if (!isSelfClose) {
        stack.push(node);
      }
      continue;
    }

    // Text node
    const current = stack[stack.length - 1];
    if (current && current !== dummyRoot) {
      current.text = current.text ? `${current.text} ${token}` : token;
    }
  }

  if (dummyRoot.children.length === 0) return null;

  // Populate 1-based same-tag sibling index & counts recursively
  const assignSiblingIndices = (node: XmlTreeNode) => {
    const counts = new Map<string, number>();
    for (const child of node.children) {
      counts.set(child.tag, (counts.get(child.tag) || 0) + 1);
    }
    const seen = new Map<string, number>();
    for (const child of node.children) {
      const next = (seen.get(child.tag) || 0) + 1;
      seen.set(child.tag, next);
      child.siblingIndex = next;
      child.sameTagSiblingCount = counts.get(child.tag) || 1;
      assignSiblingIndices(child);
    }
  };

  assignSiblingIndices(dummyRoot);
  return dummyRoot.children[0];
}

interface XPathStep {
  axis: 'child' | 'descendant';
  target: string; // tag name, '*', '@attr', 'text()'
  predicate?: string;
}

function parseXPathSteps(expr: string): XPathStep[] | null {
  const steps: XPathStep[] = [];
  let i = 0;
  const len = expr.length;

  while (i < len) {
    let axis: 'child' | 'descendant' = 'child';
    if (expr.startsWith('//', i)) {
      axis = 'descendant';
      i += 2;
    } else if (expr[i] === '/') {
      axis = 'child';
      i += 1;
    } else if (steps.length > 0) {
      return null;
    }

    // Read step up to next '/' outside brackets
    let bracketDepth = 0;
    let inQuote: string | null = null;
    const start = i;
    while (i < len) {
      const ch = expr[i];
      if (inQuote) {
        if (ch === inQuote) inQuote = null;
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === '[') {
        bracketDepth += 1;
      } else if (ch === ']') {
        bracketDepth = Math.max(0, bracketDepth - 1);
      } else if (ch === '/' && bracketDepth === 0) {
        break;
      }
      i += 1;
    }

    const rawStep = expr.slice(start, i).trim();
    if (!rawStep) continue;

    const predMatch = /^([^[\]]+)(?:\[(.+)\])?$/.exec(rawStep);
    if (!predMatch) return null;
    steps.push({
      axis,
      target: predMatch[1].trim(),
      predicate: predMatch[2]?.trim(),
    });
  }

  return steps.length > 0 ? steps : null;
}

function collectDescendants(node: XmlTreeNode, out: XmlTreeNode[] = []): XmlTreeNode[] {
  out.push(node);
  for (const child of node.children) {
    collectDescendants(child, out);
  }
  return out;
}

function applyElementPredicate(nodes: XmlTreeNode[], predicate: string | undefined): XmlTreeNode[] {
  if (!predicate) return nodes;
  const trimmed = predicate.trim();

  // Numeric 1-based positional index e.g. [2]
  if (/^\d+$/.test(trimmed)) {
    const idx = parseInt(trimmed, 10) - 1;
    return idx >= 0 && idx < nodes.length ? [nodes[idx]] : [];
  }

  if (trimmed === 'last()') {
    return nodes.length > 0 ? [nodes[nodes.length - 1]] : [];
  }

  // Attribute equality predicate e.g. @number="2" or @number='2'
  const attrEq = /^@([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))$/.exec(trimmed);
  if (attrEq) {
    const attrName = attrEq[1];
    const expected = attrEq[2] ?? attrEq[3] ?? attrEq[4] ?? '';
    return nodes.filter((n) => n.attrs.some((a) => a.name === attrName && a.value === expected));
  }

  // Attribute existence predicate e.g. [@number]
  const attrExists = /^@([a-zA-Z_:][\w:.-]*)$/.exec(trimmed);
  if (attrExists) {
    const attrName = attrExists[1];
    return nodes.filter((n) => n.attrs.some((a) => a.name === attrName));
  }

  // Child text equality e.g. title="Data Mining"
  const childEq = /^([a-zA-Z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')$/.exec(trimmed);
  if (childEq) {
    const childTag = childEq[1];
    const expected = childEq[2] ?? childEq[3] ?? '';
    return nodes.filter((n) => n.children.some((c) => c.tag === childTag && c.text === expected));
  }

  return nodes;
}

/**
 * Evaluates XPath-like expressions against a parsed XmlTreeNode and returns both
 * exact matched node/attribute IDs (for live highlighting) and a concise pedagogical summary.
 */
export function evaluateXPathOnTree(root: XmlTreeNode, rawExpr: string): SnippetQueryResult {
  const expr = stripOptionPrefix(rawExpr);
  const steps = parseXPathSteps(expr);
  if (!steps) {
    return {
      supported: false,
      matchedNodeIds: [],
      matchedAttrKeys: [],
      matchedJsonPaths: [],
      values: [],
      summary: 'Expression could not be evaluated on this XML snippet.',
    };
  }

  const docWrapper: XmlTreeNode = {
    id: '__doc__',
    tag: '__doc__',
    attrs: [],
    text: '',
    children: [root],
    siblingIndex: 1,
    sameTagSiblingCount: 1,
  };

  let currentNodes: XmlTreeNode[] = [docWrapper];
  let matchedAttrs: Array<{ node: XmlTreeNode; attr: XmlAttr }> | null = null;
  let matchedTextNodes: XmlTreeNode[] | null = null;
  let failureReason = '';

  for (let sIdx = 0; sIdx < steps.length; sIdx++) {
    const step = steps[sIdx];

    if (step.target.startsWith('@')) {
      const attrName = step.target.slice(1);
      const collected: Array<{ node: XmlTreeNode; attr: XmlAttr }> = [];

      for (const ctx of currentNodes) {
        const candidates = step.axis === 'descendant' ? collectDescendants(ctx) : [ctx];
        for (const el of candidates) {
          if (el.id === '__doc__') continue;
          const attrMatches =
            attrName === '*' ? el.attrs : el.attrs.filter((a) => a.name === attrName);
          // Per XPath semantics, a positional predicate like @number[2] filters each context node's attribute set
          if (step.predicate && /^\d+$/.test(step.predicate)) {
            const pIdx = parseInt(step.predicate, 10) - 1;
            if (pIdx >= 0 && pIdx < attrMatches.length) {
              collected.push({ node: el, attr: attrMatches[pIdx] });
            }
          } else {
            for (const a of attrMatches) {
              collected.push({ node: el, attr: a });
            }
          }
        }
      }

      if (collected.length === 0 && step.predicate && /^\d+$/.test(step.predicate)) {
        const pNum = parseInt(step.predicate, 10);
        if (pNum > 1) {
          failureReason = `No match — each element can only have one @${attrName} attribute, so @${attrName}[${pNum}] selects nothing.`;
        }
      }

      matchedAttrs = collected;
      currentNodes = [];
      break;
    }

    if (step.target === 'text()') {
      matchedTextNodes = currentNodes.filter((n) => n.id !== '__doc__' && n.text.trim().length > 0);
      currentNodes = [];
      break;
    }

    const nextNodes: XmlTreeNode[] = [];
    const seenIds = new Set<string>();

    for (const ctx of currentNodes) {
      if (step.axis === 'descendant') {
        // In XPath, //chapter[2] means descendant-or-self::node()/child::chapter[2]
        // (i.e. 2nd <chapter> child of its parent).
        const allParents = collectDescendants(ctx);
        for (const p of allParents) {
          const matchingChildren = p.children.filter(
            (c) => step.target === '*' || c.tag === step.target
          );
          const filtered = applyElementPredicate(matchingChildren, step.predicate);
          for (const f of filtered) {
            if (!seenIds.has(f.id)) {
              seenIds.add(f.id);
              nextNodes.push(f);
            }
          }
        }
      } else {
        const matchingChildren = ctx.children.filter(
          (c) => step.target === '*' || c.tag === step.target
        );
        const filtered = applyElementPredicate(matchingChildren, step.predicate);
        for (const f of filtered) {
          if (!seenIds.has(f.id)) {
            seenIds.add(f.id);
            nextNodes.push(f);
          }
        }
      }
    }

    if (nextNodes.length === 0) {
      // Check if student missed '@' for an attribute (e.g. /chapter[2]/number instead of /chapter[2]/@number)
      const hasAttrWithSameName = currentNodes.some((n) =>
        n.attrs.some((a) => a.name === step.target)
      );
      if (hasAttrWithSameName) {
        failureReason = `No match — there is no child <${step.target}> element; "${step.target}" is an attribute (needs @${step.target}).`;
      } else {
        failureReason = `No match at step "${step.target}${step.predicate ? `[${step.predicate}]` : ''}".`;
      }
      currentNodes = [];
      break;
    }

    currentNodes = nextNodes;
  }

  if (matchedAttrs) {
    if (matchedAttrs.length === 0) {
      return {
        supported: true,
        matchedNodeIds: [],
        matchedAttrKeys: [],
        matchedJsonPaths: [],
        values: [],
        summary: failureReason || 'No matching attribute found.',
      };
    }
    const values = matchedAttrs.map((m) => `@${m.attr.name}="${m.attr.value}"`);
    const first = matchedAttrs[0];
    const loc =
      first.node.sameTagSiblingCount > 1
        ? `<${first.node.tag}>[${first.node.siblingIndex}]`
        : `<${first.node.tag}>`;
    return {
      supported: true,
      matchedNodeIds: Array.from(new Set(matchedAttrs.map((m) => m.node.id))),
      matchedAttrKeys: matchedAttrs.map((m) => `${m.node.id}::@${m.attr.name}`),
      matchedJsonPaths: [],
      values,
      summary:
        matchedAttrs.length === 1
          ? `Selects @${first.attr.name} = "${first.attr.value}" on ${loc}.`
          : `Selects ${matchedAttrs.length} attributes: ${values.join(', ')}.`,
    };
  }

  if (matchedTextNodes) {
    if (matchedTextNodes.length === 0) {
      return {
        supported: true,
        matchedNodeIds: [],
        matchedAttrKeys: [],
        matchedJsonPaths: [],
        values: [],
        summary: 'No text content matched.',
      };
    }
    const values = matchedTextNodes.map((n) => `"${n.text}"`);
    return {
      supported: true,
      matchedNodeIds: matchedTextNodes.map((n) => n.id),
      matchedAttrKeys: [],
      matchedJsonPaths: [],
      values,
      summary: `Selects text: ${values.join(', ')}.`,
    };
  }

  const realMatched = currentNodes.filter((n) => n.id !== '__doc__');
  if (realMatched.length === 0) {
    return {
      supported: true,
      matchedNodeIds: [],
      matchedAttrKeys: [],
      matchedJsonPaths: [],
      values: [],
      summary: failureReason || 'No matching element found.',
    };
  }

  const values = realMatched.map((n) => {
    const idxSuffix = n.sameTagSiblingCount > 1 ? `[${n.siblingIndex}]` : '';
    if (n.text) return `<${n.tag}${idxSuffix}>${n.text}</${n.tag}>`;
    if (n.attrs.length > 0) {
      const aStr = n.attrs.map((a) => `${a.name}="${a.value}"`).join(' ');
      return `<${n.tag} ${aStr} />`;
    }
    return `<${n.tag}${idxSuffix}>`;
  });

  return {
    supported: true,
    matchedNodeIds: realMatched.map((n) => n.id),
    matchedAttrKeys: [],
    matchedJsonPaths: [],
    values,
    summary:
      realMatched.length === 1
        ? `Selects element ${values[0]}.`
        : `Selects ${realMatched.length} elements: ${values.slice(0, 4).join(', ')}.`,
  };
}

/**
 * Parse a JSON snippet into a visual tree structure for the Code ↔ Tree toggle.
 */
export function parseJsonToTree(rawJson: string): JsonTreeNode | null {
  try {
    const parsed = JSON.parse(rawJson);
    if (parsed === null || typeof parsed !== 'object') return null;

    let idCounter = 0;
    const buildNode = (
      val: unknown,
      keyLabel: string,
      rawKey: string | number | null,
      path: string
    ): JsonTreeNode => {
      const id = `json-${idCounter++}`;
      if (val === null) {
        return { id, keyLabel, rawKey, path, valueType: 'null', valuePreview: 'null', rawValue: null, children: [] };
      }
      if (Array.isArray(val)) {
        return {
          id,
          keyLabel,
          rawKey,
          path,
          valueType: 'array',
          valuePreview: `[${val.length} ${val.length === 1 ? 'item' : 'items'}]`,
          rawValue: val,
          children: val.map((item, idx) => buildNode(item, `[${idx}]`, idx, `${path}[${idx}]`)),
        };
      }
      if (typeof val === 'object') {
        const entries = Object.entries(val as Record<string, unknown>);
        return {
          id,
          keyLabel,
          rawKey,
          path,
          valueType: 'object',
          valuePreview: `{${entries.length} ${entries.length === 1 ? 'key' : 'keys'}}`,
          rawValue: val,
          children: entries.map(([k, v]) =>
            buildNode(v, k, k, path === '$' ? `$.${k}` : `${path}.${k}`)
          ),
        };
      }
      if (typeof val === 'string') {
        return {
          id,
          keyLabel,
          rawKey,
          path,
          valueType: 'string',
          valuePreview: `"${val}"`,
          rawValue: val,
          children: [],
        };
      }
      if (typeof val === 'number') {
        return {
          id,
          keyLabel,
          rawKey,
          path,
          valueType: 'number',
          valuePreview: String(val),
          rawValue: val,
          children: [],
        };
      }
      return {
        id,
        keyLabel,
        rawKey,
        path,
        valueType: 'boolean',
        valuePreview: String(val),
        rawValue: val,
        children: [],
      };
    };

    return buildNode(parsed, '$', null, '$');
  } catch {
    return null;
  }
}

export function evaluateJsonPathOnTree(root: JsonTreeNode, rawExpr: string): SnippetQueryResult {
  const expr = stripOptionPrefix(rawExpr);
  // Normalize leading variable name (e.g. data.book.title -> $.book.title if root doesn't have key "data")
  let normalized = expr;
  if (!normalized.startsWith('$')) {
    const firstKey = normalized.split(/[.\[]/)[0];
    const hasTopKey = root.children.some((c) => String(c.rawKey) === firstKey);
    if (hasTopKey) {
      normalized = `$.${normalized}`;
    } else {
      normalized = normalized.replace(/^[a-zA-Z_][\w$]*/, '$');
    }
  }

  // Parse steps: .key, ..key, [0], ["key"], ['key']
  const stepRe = /(\.\.[a-zA-Z_*][\w$-]*|\.[a-zA-Z_*][\w$-]*|\[\d+\]|\["[^"]+"\]|\['[^']+'\])/g;
  const steps: Array<{ kind: 'child' | 'descendant' | 'index'; key: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = stepRe.exec(normalized)) !== null) {
    const tok = m[1];
    if (tok.startsWith('..')) {
      steps.push({ kind: 'descendant', key: tok.slice(2) });
    } else if (tok.startsWith('.')) {
      steps.push({ kind: 'child', key: tok.slice(1) });
    } else if (/^\[\d+\]$/.test(tok)) {
      steps.push({ kind: 'index', key: tok.slice(1, -1) });
    } else {
      steps.push({ kind: 'child', key: tok.slice(2, -2) });
    }
  }

  if (steps.length === 0) {
    return {
      supported: false,
      matchedNodeIds: [],
      matchedAttrKeys: [],
      matchedJsonPaths: [],
      values: [],
      summary: 'Expression could not be evaluated on this JSON snippet.',
    };
  }

  const collectAllJson = (node: JsonTreeNode, acc: JsonTreeNode[] = []): JsonTreeNode[] => {
    acc.push(node);
    for (const c of node.children) collectAllJson(c, acc);
    return acc;
  };

  let current: JsonTreeNode[] = [root];
  for (const step of steps) {
    const next: JsonTreeNode[] = [];
    for (const node of current) {
      if (step.kind === 'descendant') {
        const all = collectAllJson(node);
        for (const cand of all) {
          for (const child of cand.children) {
            if (step.key === '*' || String(child.rawKey) === step.key) {
              next.push(child);
            }
          }
        }
      } else if (step.kind === 'index') {
        const idx = parseInt(step.key, 10);
        if (node.valueType === 'array' && idx >= 0 && idx < node.children.length) {
          next.push(node.children[idx]);
        }
      } else {
        for (const child of node.children) {
          if (step.key === '*' || String(child.rawKey) === step.key) {
            next.push(child);
          }
        }
      }
    }
    if (next.length === 0) {
      return {
        supported: true,
        matchedNodeIds: [],
        matchedAttrKeys: [],
        matchedJsonPaths: [],
        values: [],
        summary: `No match at "${step.kind === 'index' ? `[${step.key}]` : step.key}".`,
      };
    }
    current = next;
  }

  const values = current.map((n) => n.valuePreview);
  return {
    supported: true,
    matchedNodeIds: current.map((n) => n.id),
    matchedAttrKeys: [],
    matchedJsonPaths: current.map((n) => n.path),
    values,
    summary:
      current.length === 1
        ? `Selects ${current[0].path} = ${current[0].valuePreview}.`
        : `Selects ${current.length} values: ${values.slice(0, 4).join(', ')}.`,
  };
}

/**
 * Generate up to 3 realistic 1-tap sample XPath queries tailored to an XML tree
 * so students on mobile can experiment immediately without typing.
 */
export function suggestSampleXPathQueries(root: XmlTreeNode): string[] {
  const suggestions: string[] = [];
  const add = (q: string) => {
    if (q && !suggestions.includes(q) && suggestions.length < 3) {
      suggestions.push(q);
    }
  };

  const walk = (node: XmlTreeNode, pathParts: string[]) => {
    const seg =
      node.sameTagSiblingCount > 1 ? `${node.tag}[${node.siblingIndex}]` : node.tag;
    const nextPath = [...pathParts, seg];

    // Prefer an attribute on a repeated sibling (e.g. /book/chapters/chapter[2]/@number)
    if (node.sameTagSiblingCount > 1 && node.siblingIndex === 2 && node.attrs.length > 0) {
      add(`/${nextPath.join('/')}/@${node.attrs[0].name}`);
    }
    // Or any leaf element with text (e.g. /book/title)
    if (node.text && node.children.length === 0) {
      add(`/${nextPath.join('/')}`);
    }
    // Or any attribute on a leaf/child element
    if (node.attrs.length > 0 && pathParts.length > 0) {
      add(`/${nextPath.join('/')}/@${node.attrs[0].name}`);
    }

    for (const child of node.children) {
      if (suggestions.length >= 3) break;
      walk(child, nextPath);
    }
  };

  walk(root, []);

  // Add a clean descendant query (//tag) if we still have room
  const firstRepeated = (node: XmlTreeNode): XmlTreeNode | null => {
    if (node.sameTagSiblingCount > 1) return node;
    for (const c of node.children) {
      const hit = firstRepeated(c);
      if (hit) return hit;
    }
    return null;
  };
  const rep = firstRepeated(root);
  if (rep) {
    add(`//${rep.tag}`);
  } else if (root.children[0]) {
    add(`//${root.children[0].tag}`);
  }

  return suggestions;
}

/**
 * Generate up to 3 realistic 1-tap sample JSONPath queries tailored to a JSON tree.
 */
export function suggestSampleJsonQueries(root: JsonTreeNode): string[] {
  const suggestions: string[] = [];
  const add = (q: string) => {
    if (q && !suggestions.includes(q) && suggestions.length < 3) {
      suggestions.push(q);
    }
  };

  const walk = (node: JsonTreeNode) => {
    if (node.path !== '$' && node.children.length === 0) {
      add(node.path);
    }
    // Also grab an indexed array element if present
    if (node.valueType === 'array' && node.children.length > 0) {
      const pick = node.children[Math.min(1, node.children.length - 1)];
      if (pick.children.length > 0) {
        add(pick.children[0].path);
      } else {
        add(pick.path);
      }
    }
    for (const child of node.children) {
      if (suggestions.length >= 3) break;
      walk(child);
    }
  };

  walk(root);
  return suggestions;
}

