export interface ExamTopicDetail {
  title: string;
  summary?: string;
  parts?: string[];
  sourceRef?: string;
}

export interface CognitiveLens {
  id: string;
  title: string;
  directive: string;
  antiRepetitionNote: string;
}

export interface BatchTopicQuota {
  topicTitle: string;
  count: number;
  summary: string;
  focusParts: string[];
  sourceRef: string;
  visitIndex: number;
}

export interface ObjectiveBatchBlueprint {
  batchIndex: number;
  totalRequested: number;
  quotas: BatchTopicQuota[];
  lens: CognitiveLens;
}

export const EXAM_COGNITIVE_LENSES: CognitiveLens[] = [
  {
    id: 'core_concepts',
    title: 'Core Concepts, Definitions & Foundations',
    directive:
      'Test exact terminology, foundational principles, doctrines, laws, structures, and precise conceptual distinctions across these topics.',
    antiRepetitionNote:
      'Keep each question anchored to a distinct concept or sub-part—do not ask two definitional questions about the same term.',
  },
  {
    id: 'applied_problem',
    title: 'Applied Problem-Solving, Traces & Rule Application',
    directive:
      'Test active application using concrete worked setups: calculations, derivations, code/query/snippet evaluation, accounting entries, clinical/diagnostic cases, or legal/policy rule application appropriate to the subject.',
    antiRepetitionNote:
      'Avoid plain textbook definitions in this batch; every question should require applying a rule, formula, trace, or framework to a concrete case.',
  },
  {
    id: 'traps_exceptions',
    title: 'Exam Traps, Exceptions & Boundary Conditions',
    directive:
      'Test subtle misconceptions, limiting assumptions, invalid cases, exceptions to rules, and negative stems ("Which of the following is NOT true...", "All of the following apply EXCEPT...").',
    antiRepetitionNote:
      'Focus on boundary conditions, counter-examples, and frequent student mistakes rather than repeating standard textbook definitions.',
  },
  {
    id: 'scenarios_diagnosis',
    title: 'Real-World Scenarios & Cause-and-Effect Reasoning',
    directive:
      'Present brief realistic scenarios (experimental setup, system state, case facts, market/organizational shift, clinical presentation, or textual evidence) and ask what happens next, why it occurs, or which rule/intervention fits best.',
    antiRepetitionNote:
      'Each scenario must introduce a distinct situation or mechanism; never recycle the same scenario framing with swapped labels.',
  },
  {
    id: 'compare_classify',
    title: 'Comparisons, Contrasts & Classification',
    directive:
      'Test how closely related concepts, methods, models, structures, categories, or rules differ, and when one is preferred over another.',
    antiRepetitionNote:
      'Target pairs or hierarchies of related concepts rather than isolated single-term recall.',
  },
  {
    id: 'synthesis_variation',
    title: 'Multi-Step Synthesis & Reverse Reasoning',
    directive:
      'Combine two ideas within a topic, test reverse-direction reasoning (given an outcome, output, or ruling, identify the underlying cause, input, or condition), and craft fresh structural variations around past-paper patterns.',
    antiRepetitionNote:
      'Do not re-ask straightforward recall questions; prioritize deeper multi-step or inverse-reasoning angles.',
  },
];

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'onto', 'over', 'under',
  'about', 'above', 'below', 'between', 'through', 'during', 'before', 'after', 'which',
  'what', 'when', 'where', 'while', 'whose', 'their', 'there', 'these', 'those', 'they',
  'them', 'then', 'than', 'also', 'such', 'each', 'some', 'more', 'most', 'very', 'only',
  'other', 'both', 'does', 'have', 'has', 'had', 'were', 'been', 'being', 'will', 'would',
  'could', 'should', 'using', 'used', 'based', 'topic', 'topics', 'course', 'introduction',
  'overview', 'basics', 'basic', 'principles', 'concept', 'concepts', 'fundamentals',
  'part', 'parts', 'unit', 'chapter', 'lecture', 'notes', 'study', 'exam', 'questions',
]);

export function resolveAcademicLevel(courseCode?: string, studyLevel?: string): string {
  const code = (courseCode || '').trim();
  const codeMatch = /\b[A-Za-z]{2,6}[\s-]*([1-6])\d{2}\b/.exec(code);
  if (codeMatch) {
    return `${codeMatch[1]}00-level university`;
  }

  const rawLevel = (studyLevel || '').trim();
  if (rawLevel) {
    const numMatch = /\b([1-6])00\b/.exec(rawLevel);
    if (numMatch) {
      return `${numMatch[1]}00-level university`;
    }
    const lower = rawLevel.toLowerCase();
    if (/(postgrad|masters|msc|mba|phd|pgd|doctoral)/i.test(lower)) {
      return 'postgraduate university';
    }
    if (/(jamb|utme|waec|neco|ssce|jupeb|ijmb|a-level|pre-degree)/i.test(lower)) {
      return `${rawLevel} exam-level`;
    }
    return `${rawLevel} university`;
  }

  return 'university';
}

export function buildTopicDetailsMap(
  safeTopics: string[],
  rawDetails?: ExamTopicDetail[]
): Map<string, ExamTopicDetail> {
  const map = new Map<string, ExamTopicDetail>();
  const normalizedLookup = new Map<string, ExamTopicDetail>();

  if (Array.isArray(rawDetails)) {
    for (const item of rawDetails) {
      if (!item || typeof item.title !== 'string') continue;
      const cleanTitle = item.title.trim();
      if (!cleanTitle) continue;
      normalizedLookup.set(cleanTitle.toLowerCase(), {
        title: cleanTitle,
        summary: typeof item.summary === 'string' ? item.summary.trim() : '',
        parts: Array.isArray(item.parts)
          ? item.parts.map((p) => String(p || '').trim()).filter(Boolean).slice(0, 12)
          : [],
        sourceRef: typeof item.sourceRef === 'string' ? item.sourceRef.trim() : '',
      });
    }
  }

  for (const title of safeTopics) {
    const found = normalizedLookup.get(title.trim().toLowerCase());
    map.set(title, found || { title, summary: '', parts: [], sourceRef: '' });
  }

  return map;
}

function pickPartsForVisit(parts: string[], visitIndex: number, totalExpectedVisits: number): string[] {
  if (!parts || parts.length === 0) return [];
  if (parts.length <= 2 || totalExpectedVisits <= 1) return parts;

  const perVisit = Math.max(1, Math.ceil(parts.length / Math.max(1, totalExpectedVisits)));
  const start = (visitIndex * perVisit) % parts.length;
  const picked: string[] = [];
  for (let i = 0; i < Math.min(parts.length, Math.max(2, perVisit)); i++) {
    picked.push(parts[(start + i) % parts.length]);
  }
  return Array.from(new Set(picked));
}

export function computeTopicTotalQuotas(safeTopics: string[], totalCount: number): Map<string, number> {
  const quotas = new Map<string, number>();
  if (safeTopics.length === 0 || totalCount <= 0) return quotas;

  const base = Math.floor(totalCount / safeTopics.length);
  const remainder = totalCount % safeTopics.length;
  safeTopics.forEach((topic, idx) => {
    quotas.set(topic, base + (idx < remainder ? 1 : 0));
  });
  return quotas;
}

/**
 * Partitions total objective questions across batches so that:
 * 1. Every selected topic receives its fair share of questions across the exam.
 * 2. When many topics are selected, each batch focuses on a tight 2–4 topic subset
 *    so its full context budget goes deep into those specific topics.
 * 3. Each batch receives a distinct cognitive lens cycling across all 6 lenses.
 * 4. When a topic appears in multiple batches, its sub-parts rotate across visits.
 */
export function buildObjectiveBatchBlueprints(params: {
  safeTopics: string[];
  topicDetailsMap: Map<string, ExamTopicDetail>;
  batchCounts: number[];
}): ObjectiveBatchBlueprint[] {
  const { safeTopics, topicDetailsMap, batchCounts } = params;
  const totalCount = batchCounts.reduce((acc, n) => acc + n, 0);
  if (safeTopics.length === 0 || batchCounts.length === 0 || totalCount <= 0) {
    return [];
  }

  const remaining = computeTopicTotalQuotas(safeTopics, totalCount);
  const visitCounts = new Map<string, number>();
  const topicCount = safeTopics.length;
  const numBatches = batchCounts.length;

  // Choose how many topics each batch should focus on:
  // e.g., 6 topics across 6 batches -> 2 topics/batch (each topic visited twice under 2 distinct lenses!)
  // e.g., 10 topics across 4 batches -> 4 topics/batch
  // e.g., 2 topics across 5 batches -> 2 topics/batch (rotated lenses & rotated note slices)
  const maxTopicsPerBatch =
    topicCount <= 3
      ? topicCount
      : Math.min(4, Math.max(2, Math.ceil((topicCount * 2) / Math.max(1, numBatches))));

  const expectedVisitsPerTopic = Math.max(
    1,
    Math.round((numBatches * maxTopicsPerBatch) / Math.max(1, topicCount))
  );

  const blueprints: ObjectiveBatchBlueprint[] = [];
  let cursor = 0;

  for (let b = 0; b < numBatches; b++) {
    const batchTarget = batchCounts[b];
    const chosenTopics: string[] = [];

    // First sweep from rotating cursor so topics spread evenly across batches
    for (let offset = 0; offset < topicCount && chosenTopics.length < maxTopicsPerBatch; offset++) {
      const candidate = safeTopics[(cursor + offset) % topicCount];
      if ((remaining.get(candidate) || 0) > 0) {
        chosenTopics.push(candidate);
      }
    }
    cursor = (cursor + Math.max(1, Math.min(chosenTopics.length, maxTopicsPerBatch))) % topicCount;

    // Ensure chosen topics have enough remaining slots to fill batchTarget; otherwise pull additional topics with remaining slots
    const sumChosenRemaining = () =>
      chosenTopics.reduce((sum, t) => sum + (remaining.get(t) || 0), 0);

    if (sumChosenRemaining() < batchTarget) {
      const extras = safeTopics
        .filter((t) => !chosenTopics.includes(t) && (remaining.get(t) || 0) > 0)
        .sort((a, bTitle) => (remaining.get(bTitle) || 0) - (remaining.get(a) || 0));
      for (const extra of extras) {
        chosenTopics.push(extra);
        if (sumChosenRemaining() >= batchTarget) break;
      }
    }

    // Allocate batchTarget slots proportionally among chosenTopics
    const batchAlloc = new Map<string, number>();
    let allocated = 0;
    let safety = 0;
    while (allocated < batchTarget && safety < batchTarget * 4 && chosenTopics.length > 0) {
      safety += 1;
      let progressed = false;
      for (const t of chosenTopics) {
        if (allocated >= batchTarget) break;
        const avail = remaining.get(t) || 0;
        if (avail > 0) {
          batchAlloc.set(t, (batchAlloc.get(t) || 0) + 1);
          remaining.set(t, avail - 1);
          allocated += 1;
          progressed = true;
        }
      }
      if (!progressed) break;
    }

    const quotas: BatchTopicQuota[] = [];
    for (const [topicTitle, count] of batchAlloc.entries()) {
      if (count <= 0) continue;
      const detail = topicDetailsMap.get(topicTitle) || { title: topicTitle, summary: '', parts: [], sourceRef: '' };
      const visitIndex = visitCounts.get(topicTitle) || 0;
      visitCounts.set(topicTitle, visitIndex + 1);
      quotas.push({
        topicTitle,
        count,
        summary: detail.summary || '',
        focusParts: pickPartsForVisit(detail.parts || [], visitIndex, expectedVisitsPerTopic),
        sourceRef: detail.sourceRef || '',
        visitIndex,
      });
    }

    blueprints.push({
      batchIndex: b,
      totalRequested: batchTarget,
      quotas,
      lens: EXAM_COGNITIVE_LENSES[b % EXAM_COGNITIVE_LENSES.length],
    });
  }

  return blueprints;
}

/**
 * Dynamically builds a blueprint for top-up passes so any shortfall preferentially
 * fills under-represented topics relative to their target exam quota.
 */
export function buildTopUpBatchBlueprint(params: {
  batchIndex: number;
  requestCount: number;
  safeTopics: string[];
  topicDetailsMap: Map<string, ExamTopicDetail>;
  targetTotalCount: number;
  currentTopicCounts: Map<string, number>;
}): ObjectiveBatchBlueprint {
  const { batchIndex, requestCount, safeTopics, topicDetailsMap, targetTotalCount, currentTopicCounts } = params;
  const targetQuotas = computeTopicTotalQuotas(safeTopics, targetTotalCount);

  const rankedByDeficit = safeTopics
    .map((topic) => ({
      topic,
      deficit: (targetQuotas.get(topic) || 0) - (currentTopicCounts.get(topic) || 0),
    }))
    .sort((a, b) => b.deficit - a.deficit);

  const needy = rankedByDeficit.filter((item) => item.deficit > 0);
  const pool = (needy.length > 0 ? needy : rankedByDeficit).slice(0, Math.min(4, safeTopics.length));

  const alloc = new Map<string, number>();
  let remaining = requestCount;
  let guard = 0;
  while (remaining > 0 && pool.length > 0 && guard < requestCount * 3) {
    guard += 1;
    for (const entry of pool) {
      if (remaining <= 0) break;
      alloc.set(entry.topic, (alloc.get(entry.topic) || 0) + 1);
      remaining -= 1;
    }
  }

  const quotas: BatchTopicQuota[] = Array.from(alloc.entries()).map(([topicTitle, count]) => {
    const detail = topicDetailsMap.get(topicTitle) || { title: topicTitle, summary: '', parts: [], sourceRef: '' };
    return {
      topicTitle,
      count,
      summary: detail.summary || '',
      focusParts: pickPartsForVisit(detail.parts || [], batchIndex, Math.max(2, (detail.parts || []).length)),
      sourceRef: detail.sourceRef || '',
      visitIndex: batchIndex,
    };
  });

  return {
    batchIndex,
    totalRequested: requestCount,
    quotas,
    lens: EXAM_COGNITIVE_LENSES[batchIndex % EXAM_COGNITIVE_LENSES.length],
  };
}

interface TextChunk {
  index: number;
  sourceHeader: string;
  text: string;
  lower: string;
}

/**
 * Splits uploaded notes or past papers into clean ~550-character semantic chunks
 * while retaining the nearest `[Filename]:` header so provenance stays clear.
 */
export function chunkSourceMaterial(rawText: string, targetChunkChars = 560): TextChunk[] {
  const cleaned = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: TextChunk[] = [];
  let currentHeader = '';
  let buffer = '';

  const flush = () => {
    const body = buffer.trim();
    if (!body) return;
    const text =
      currentHeader && !body.startsWith(currentHeader)
        ? `${currentHeader}\n${body}`
        : body;
    chunks.push({
      index: chunks.length,
      sourceHeader: currentHeader,
      text,
      lower: text.toLowerCase(),
    });
    buffer = '';
  };

  for (const para of paragraphs) {
    const headerMatch = /^(\[(?:Past Paper:\s*)?[^\]]{2,90}\]:?)/i.exec(para);
    if (headerMatch) {
      if (buffer.trim()) flush();
      currentHeader = headerMatch[1];
    }

    if (para.length > targetChunkChars * 1.45) {
      if (buffer.trim()) flush();
      // Split oversized paragraph cleanly on sentence/line boundaries
      const lines = para.split(/(?<=[.!?\n])\s+/);
      let slice = '';
      for (const piece of lines) {
        if (slice && slice.length + piece.length + 1 > targetChunkChars) {
          buffer = slice;
          flush();
          slice = piece;
        } else {
          slice = slice ? `${slice} ${piece}` : piece;
        }
      }
      if (slice.trim()) {
        buffer = slice;
        flush();
      }
      continue;
    }

    if (buffer && buffer.length + para.length + 2 > targetChunkChars) {
      flush();
    }
    buffer = buffer ? `${buffer}\n\n${para}` : para;
  }

  flush();
  return chunks;
}

function extractKeywords(texts: string[]): string[] {
  const words = new Set<string>();
  for (const raw of texts) {
    const tokens = raw
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
    for (const token of tokens) {
      words.add(token);
    }
  }
  return Array.from(words);
}

/**
 * Selects a focused, batch-rotated excerpt slice from pre-chunked notes or past papers.
 * - Prioritizes chunks matching the batch's assigned topics, summaries, and sub-parts.
 * - Rotates through the relevant chunk pool using `rotationSeed` so later batches
 *   revisiting the same topic read DIFFERENT pages/sections of the material instead
 *   of repeatedly seeing only the opening 1,800 characters.
 */
export function selectBatchContextSlice(params: {
  chunks: TextChunk[];
  assignedTopics: BatchTopicQuota[];
  focusedSubTopic?: string;
  rotationSeed: number;
  maxChars: number;
}): string {
  const { chunks, assignedTopics, focusedSubTopic, rotationSeed, maxChars } = params;
  if (chunks.length === 0 || maxChars <= 0) return '';

  // Fast path: if the entire material already fits within budget, include it cleanly
  const totalLen = chunks.reduce((sum, c) => sum + c.text.length + 2, 0);
  if (totalLen <= maxChars) {
    return chunks.map((c) => c.text).join('\n\n').slice(0, maxChars);
  }

  const exactPhrases = assignedTopics
    .map((q) => q.topicTitle.toLowerCase().trim())
    .filter((p) => p.length >= 4);
  if (focusedSubTopic && focusedSubTopic.trim().length >= 4) {
    exactPhrases.push(focusedSubTopic.trim().toLowerCase());
  }

  const primaryKeywords = extractKeywords([
    ...assignedTopics.map((q) => q.topicTitle),
    ...assignedTopics.flatMap((q) => q.focusParts),
    ...(focusedSubTopic ? [focusedSubTopic] : []),
  ]);
  const summaryKeywords = extractKeywords(assignedTopics.map((q) => q.summary));

  const scored = chunks.map((chunk) => {
    let score = 0;
    for (const phrase of exactPhrases) {
      if (chunk.lower.includes(phrase)) score += 4.5;
    }
    let primaryHits = 0;
    for (const kw of primaryKeywords) {
      if (chunk.lower.includes(kw)) {
        score += 1.4;
        primaryHits += 1;
      }
    }
    let summaryHits = 0;
    for (const kw of summaryKeywords) {
      if (chunk.lower.includes(kw)) {
        score += 0.55;
        summaryHits += 1;
      }
    }
    return { chunk, score, hasSignal: score > 0 || primaryHits > 0 || summaryHits > 0 };
  });

  const maxChunksApprox = Math.max(3, Math.ceil(maxChars / 520));
  const matched = scored.filter((s) => s.hasSignal).sort((a, b) => b.score - a.score);

  const selected: TextChunk[] = [];
  const selectedIds = new Set<number>();
  let usedChars = 0;

  const tryAdd = (chunk: TextChunk): boolean => {
    if (selectedIds.has(chunk.index)) return false;
    const addition = (selected.length > 0 ? 2 : 0) + chunk.text.length;
    if (usedChars + addition > maxChars) {
      // Allow a truncated final chunk only if we still have meaningful room left
      const remainingRoom = maxChars - usedChars - (selected.length > 0 ? 2 : 0);
      if (remainingRoom >= 220 && selected.length < 2) {
        selectedIds.add(chunk.index);
        selected.push({
          ...chunk,
          text: `${chunk.text.slice(0, remainingRoom - 1).trimEnd()}…`,
        });
        usedChars = maxChars;
        return true;
      }
      return false;
    }
    selectedIds.add(chunk.index);
    selected.push(chunk);
    usedChars += addition;
    return true;
  };

  if (matched.length > 0) {
    // Pool of top relevant chunks so multiple batches visiting the same topic rotate across fresh sections
    const poolSize = Math.min(matched.length, Math.max(maxChunksApprox * 3, 12));
    const pool = matched.slice(0, poolSize);

    // Keep the strongest anchor chunk on first visit; on later visits start further into the relevant pool
    const step = Math.max(1, Math.min(maxChunksApprox - 1, Math.floor(pool.length / 3) || 1));
    const startOffset = rotationSeed === 0 ? 0 : (rotationSeed * step) % pool.length;

    for (let i = 0; i < pool.length && usedChars < maxChars - 180; i++) {
      const candidate = pool[(startOffset + i) % pool.length].chunk;
      tryAdd(candidate);
    }
  }

  // If matched chunks didn't fill the budget (e.g. sparse keyword overlap or short matched section),
  // stride across the full document based on rotationSeed so later sections are always explored
  if (usedChars < maxChars * 0.72) {
    const docStart = Math.floor(((rotationSeed % 6) / 6) * chunks.length);
    for (let i = 0; i < chunks.length && usedChars < maxChars - 180; i++) {
      const candidate = chunks[(docStart + i) % chunks.length];
      tryAdd(candidate);
    }
  }

  // Preserve original document reading order for coherence
  selected.sort((a, b) => a.index - b.index);
  return selected.map((c) => c.text).join('\n\n');
}

export function formatTopicBlueprintBlock(
  quotas: BatchTopicQuota[],
  focusedSubTopic?: string
): string {
  const lines = quotas.map((q, idx) => {
    const partsText = q.focusParts.length > 0 ? ` | Focus sub-parts: ${q.focusParts.join('; ')}` : '';
    const summaryText = q.summary ? ` — ${q.summary.slice(0, 220)}` : '';
    return `${idx + 1}. "${q.topicTitle}" — EXACTLY ${q.count} question${q.count === 1 ? '' : 's'}${summaryText}${partsText}`;
  });

  if (focusedSubTopic?.trim()) {
    lines.push(
      `DIAGNOSTIC SUB-TOPIC PRIORITY: Anchor questions deeply around "${focusedSubTopic.trim()}" using conceptual, applied, and misconception-busting angles.`
    );
  }

  return lines.join('\n');
}
