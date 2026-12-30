export interface MemoryQuestionItem {
  topicTitle?: string;
  prompt: string;
  correctOption?: string;
}

export interface DeduplicableObjectiveQuestion {
  topicTitle: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  sourceBasis?: 'past_paper_style' | 'course_note_practice';
}

export interface DeduplicableTheoryQuestion {
  topicTitle: string;
  subParts?: Array<{ label: string; prompt: string; marks: number }>;
  partAPrompt?: string;
  partAMarks?: number;
  partBPrompt?: string;
  partBMarks?: number;
  markingGuide: string;
  sourceBasis?: 'past_paper_style' | 'course_note_practice';
}

const FENCED_CODE_RE = /```([a-zA-Z0-9_-]*)\s*[\r\n]+[\s\S]*?```/g;

const BOILERPLATE_PHRASES: RegExp[] = [
  /\bwhich\s+of\s+the\s+following\b/gi,
  /\bwhich\s+statement\s+(?:best\s+)?(?:describes|explains|is\s+true|is\s+false|is\s+correct|is\s+incorrect)\b/gi,
  /\ball\s+of\s+the\s+following\s+(?:are|apply)\s+except\b/gi,
  /\bconsider\s+the\s+following\b/gi,
  /\bgiven\s+the\s+following\b/gi,
  /\brefer\s+to\s+the\s+following\b/gi,
  /\bbased\s+on\s+the\s+(?:above|following)\b/gi,
  /\bin\s+the\s+context\s+of\b/gi,
  /\bwhat\s+is\s+the\s+(?:main|primary|correct|best)\b/gi,
  /\bbest\s+describes\b/gi,
];

const DEDUP_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'onto', 'over', 'under',
  'about', 'above', 'below', 'between', 'through', 'during', 'before', 'after', 'which',
  'what', 'when', 'where', 'while', 'whose', 'their', 'there', 'these', 'those', 'they',
  'them', 'then', 'than', 'also', 'such', 'each', 'some', 'more', 'most', 'very', 'only',
  'other', 'both', 'does', 'have', 'has', 'had', 'were', 'been', 'being', 'will', 'would',
  'could', 'should', 'using', 'used', 'based', 'following', 'statement', 'statements',
  'option', 'options', 'correct', 'incorrect', 'true', 'false', 'choose', 'select',
  'answer', 'question', 'best', 'most', 'likely', 'example', 'given', 'shown', 'below',
  'above', 'refers', 'refer', 'called', 'known', 'means', 'mean', 'defined', 'define',
]);

const GENERIC_ANSWERS = new Set([
  'true',
  'false',
  'yes',
  'no',
  'none',
  'both',
  'neither',
  'all of the above',
  'none of the above',
  'all of these',
  'none of these',
  'both a and b',
  'both a & b',
  'cannot be determined',
  'insufficient information',
  'not applicable',
]);

const POSITION_DEPENDENT_OPTION_RE =
  /\b(all|none|both|neither)\s+of\s+the\s+(above|these|following|options)\b|\b(all|none)\s+of\s+the\s+above\b|\bboth\s*\(?[a-d]\)?\s*(?:and|&)\s*\(?[a-d]\)?|\boptions?\s*\(?[a-d]\)?\s*(?:and|&|or)\s*\(?[a-d]\)?|\b[a-d]\s+and\s+[a-d]\s+only\b|\bonly\s+[a-d]\s+and\s+[a-d]\b/i;

function collapseSpaces(text: string): string {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function stripFencedCodeToTag(text: string): { prose: string; snippetTag: string } {
  let snippetTag = '';
  const prose = String(text || '').replace(FENCED_CODE_RE, (_match, lang: string) => {
    const cleanLang = (lang || '').trim().toLowerCase();
    const tag = cleanLang ? `[${cleanLang} snippet]` : '[code snippet]';
    if (!snippetTag) snippetTag = tag;
    return ` ${tag} `;
  });
  return { prose: collapseSpaces(prose), snippetTag };
}

function stripFencedCodeCompletely(text: string): string {
  return collapseSpaces(String(text || '').replace(FENCED_CODE_RE, ' '));
}

/**
 * Extracts the actual question focus from a stem (preserving the interrogative tail
 * rather than cutting off after the opening 75 characters of a scenario or code block).
 */
export function extractCompactQuestionFocus(prompt: string, maxChars = 96): string {
  const { prose, snippetTag } = stripFencedCodeToTag(prompt);
  if (!prose) return '';
  if (prose.length <= maxChars) return prose;

  // Split into sentence-like segments, including boundaries right after [lang snippet] tags or colons
  const sentences = prose
    .split(/(?<=[?!.])\s+|(?<=\])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Prefer the final question sentence ("...?") so scenarios/snippets never hide what was asked
  let questionSentence = '';
  for (let i = sentences.length - 1; i >= 0; i--) {
    if (sentences[i].includes('?')) {
      questionSentence = sentences[i];
      break;
    }
  }
  if (!questionSentence) {
    questionSentence = sentences[sentences.length - 1] || prose;
  }

  // If the question sentence still contains a leading "Consider ... :" before the actual question, trim lead when tight
  if (questionSentence.length > maxChars && questionSentence.includes(':')) {
    const afterColon = questionSentence.slice(questionSentence.lastIndexOf(':') + 1).trim();
    if (afterColon.length >= 20) {
      questionSentence = afterColon;
    }
  }

  // If the question sentence itself is short and there was a leading scenario/snippet, attach a brief anchor
  let focus = questionSentence;
  if (snippetTag && !focus.includes(snippetTag)) {
    focus = `${snippetTag} ${focus}`;
  } else if (sentences.length > 1 && focus.length < maxChars - 24) {
    const lead = sentences[0];
    if (lead && lead !== questionSentence) {
      const room = maxChars - focus.length - 4;
      if (room >= 18) {
        const shortLead = lead.length > room ? `${lead.slice(0, room - 1).trimEnd()}…` : lead;
        focus = `${shortLead} — ${focus}`;
      }
    }
  }

  if (focus.length <= maxChars) return focus;
  return `${focus.slice(0, maxChars - 1).trimEnd()}…`;
}

/**
 * Builds full-exam compact memory across ALL prior questions (never dropping Batch 1!).
 * Prioritizes questions from the current batch's assigned topics first so the model
 * immediately sees every concept already tested on those topics, plus compact entries
 * for all other topics in the exam.
 */
export function formatCompactAvoidMemory(params: {
  items: MemoryQuestionItem[];
  assignedTopics?: string[];
  compactMode?: boolean;
  maxItems?: number;
}): string {
  const { items, assignedTopics = [], compactMode = false, maxItems = 72 } = params;
  if (!Array.isArray(items) || items.length === 0) return '';

  const assignedSet = new Set(assignedTopics.map((t) => t.trim().toLowerCase()).filter(Boolean));
  const focusChars = compactMode ? 68 : 92;
  const answerChars = compactMode ? 28 : 38;

  const formatLine = (item: MemoryQuestionItem, idx: number, includeTopic: boolean): string => {
    const focus = extractCompactQuestionFocus(item.prompt, focusChars);
    if (!focus) return '';
    const topicBit =
      includeTopic && item.topicTitle?.trim()
        ? `[${item.topicTitle.trim().slice(0, 28)}] `
        : '';
    const rawAns = item.correctOption ? collapseSpaces(item.correctOption) : '';
    const ansBit = rawAns
      ? ` (Ans: ${rawAns.length > answerChars ? `${rawAns.slice(0, answerChars - 1).trimEnd()}…` : rawAns})`
      : '';
    return `${idx}. ${topicBit}${focus}${ansBit}`;
  };

  const recentCapped = items.slice(-maxItems);

  if (assignedSet.size === 0) {
    const lines = recentCapped
      .map((item, i) => formatLine(item, i + 1, true))
      .filter(Boolean);
    if (lines.length === 0) return '';
    return `\nALREADY-TESTED QUESTIONS IN THIS EXAM (DO NOT repeat, reword, or test the exact same fact/answer again):\n${lines.join('\n')}`;
  }

  const sameTopicItems: MemoryQuestionItem[] = [];
  const otherTopicItems: MemoryQuestionItem[] = [];
  for (const item of recentCapped) {
    const tKey = (item.topicTitle || '').trim().toLowerCase();
    if (!tKey || assignedSet.has(tKey)) {
      sameTopicItems.push(item);
    } else {
      otherTopicItems.push(item);
    }
  }

  const sections: string[] = [];
  if (sameTopicItems.length > 0) {
    const lines = sameTopicItems
      .map((item, i) => formatLine(item, i + 1, assignedSet.size > 1))
      .filter(Boolean);
    if (lines.length > 0) {
      sections.push(
        `ALREADY TESTED ON THIS BATCH'S ASSIGNED TOPICS (${lines.length} items — STRICTLY DO NOT repeat, paraphrase, or ask for the same fact/answer again):\n${lines.join('\n')}`
      );
    }
  }

  if (otherTopicItems.length > 0) {
    // Keep other-topic lines extra concise so 60-item exams stay lean on tokens
    const otherLines = otherTopicItems
      .map((item, i) => {
        const focus = extractCompactQuestionFocus(item.prompt, compactMode ? 52 : 66);
        if (!focus) return '';
        const topicBit = item.topicTitle?.trim() ? `[${item.topicTitle.trim().slice(0, 22)}] ` : '';
        return `${i + 1}. ${topicBit}${focus}`;
      })
      .filter(Boolean);
    if (otherLines.length > 0) {
      sections.push(
        `OTHER ALREADY-TESTED CONCEPTS IN THIS EXAM (avoid overlap):\n${otherLines.join('\n')}`
      );
    }
  }

  return sections.length > 0 ? `\n${sections.join('\n\n')}` : '';
}

function normalizeTextToTokens(raw: string, stripBoilerplate: boolean): string[] {
  let text = String(raw || '').toLowerCase();
  if (stripBoilerplate) {
    for (const re of BOILERPLATE_PHRASES) {
      text = text.replace(re, ' ');
    }
  }

  // Keep domain-meaningful symbols/alphanumerics (e.g. 2nf, 3nf, c++, o(n), x^2)
  const rawTokens = text
    .replace(/[^a-z0-9+\-*/=<>^_%\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[^a-z0-9]+|[^a-z0-9+]+$/g, ''))
    .filter(Boolean);

  const tokens: string[] = [];
  for (const tok of rawTokens) {
    if (DEDUP_STOPWORDS.has(tok)) continue;
    // Keep numeric/formula/acronym-style tokens of length >= 2, normal words length >= 3
    const hasDigitOrOp = /[0-9+*/=^]/.test(tok);
    if (tok.length < 3 && !hasDigitOrOp) continue;
    // Light plural stemming so "keys" matches "key", "constraints" matches "constraint"
    const stemmed =
      tok.length >= 5 && tok.endsWith('ies')
        ? `${tok.slice(0, -3)}y`
        : tok.length >= 5 && tok.endsWith('s') && !tok.endsWith('ss') && !tok.endsWith('us')
          ? tok.slice(0, -1)
          : tok;
    tokens.push(stemmed);
  }
  return tokens;
}

function buildBigrams(tokens: string[]): Set<string> {
  const bigrams = new Set<string>();
  for (let i = 0; i < tokens.length - 1; i++) {
    bigrams.add(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return bigrams;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of smaller) {
    if (larger.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function overlapCoefficient(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of smaller) {
    if (larger.has(item)) intersection += 1;
  }
  return intersection / smaller.size;
}

function normalizeOptionKey(opt: string): string {
  return collapseSpaces(opt)
    .toLowerCase()
    .replace(/^(?:\(?[a-d]\)|[a-d][.)])\s+/i, '')
    .replace(/[.,;:!?]+$/g, '')
    .trim();
}

interface QuestionFingerprint {
  topicKey: string;
  exactKey: string;
  proseTokens: Set<string>;
  fullTokens: Set<string>;
  bigrams: Set<string>;
  correctAnswerNorm: string;
  correctAnswerTokens: Set<string>;
  isSubstantiveTextAnswer: boolean;
}

function buildFingerprint(item: {
  topicTitle?: string;
  prompt: string;
  correctOption?: string;
}): QuestionFingerprint {
  const exactKey = collapseSpaces(item.prompt).toLowerCase();
  const proseOnly = stripFencedCodeCompletely(item.prompt);
  const proseTokenList = normalizeTextToTokens(proseOnly || item.prompt, true);
  const fullTokenList = normalizeTextToTokens(item.prompt, true);
  const correctAnswerNorm = normalizeOptionKey(item.correctOption || '');
  const correctAnswerTokens = new Set(normalizeTextToTokens(item.correctOption || '', false));
  const isSubstantiveTextAnswer =
    correctAnswerNorm.length >= 6 &&
    /[a-z]{3,}/.test(correctAnswerNorm) &&
    !GENERIC_ANSWERS.has(correctAnswerNorm);

  return {
    topicKey: (item.topicTitle || '').trim().toLowerCase(),
    exactKey,
    proseTokens: new Set(proseTokenList),
    fullTokens: new Set(fullTokenList),
    bigrams: buildBigrams(proseTokenList),
    correctAnswerNorm,
    correctAnswerTokens,
    isSubstantiveTextAnswer,
  };
}

export type RejectionReason =
  | 'malformed'
  | 'duplicate_options'
  | 'exact_duplicate'
  | 'near_duplicate_stem'
  | 'near_duplicate_bigram'
  | 'same_concept_same_answer'
  | 'repeated_answer_cap';

export class ExamDeduplicator {
  private readonly fingerprints: QuestionFingerprint[] = [];
  private readonly exactKeys = new Set<string>();
  private readonly topicAnswerCounts = new Map<string, number>();

  seedExisting(items: MemoryQuestionItem[]): void {
    for (const item of items) {
      if (!item?.prompt?.trim()) continue;
      const fp = buildFingerprint(item);
      if (!fp.exactKey || this.exactKeys.has(fp.exactKey)) continue;
      this.recordFingerprint(fp);
    }
  }

  private recordFingerprint(fp: QuestionFingerprint): void {
    this.exactKeys.add(fp.exactKey);
    this.fingerprints.push(fp);
    if (fp.isSubstantiveTextAnswer) {
      const key = `${fp.topicKey}::${fp.correctAnswerNorm}`;
      this.topicAnswerCounts.set(key, (this.topicAnswerCounts.get(key) || 0) + 1);
    }
  }

  validateAndClean(q: DeduplicableObjectiveQuestion): {
    valid: boolean;
    reason?: RejectionReason;
    cleaned?: DeduplicableObjectiveQuestion;
  } {
    if (!q || typeof q.prompt !== 'string') return { valid: false, reason: 'malformed' };
    const cleanPrompt = q.prompt.trim();
    if (cleanPrompt.length < 10) return { valid: false, reason: 'malformed' };
    if (!Array.isArray(q.options) || q.options.length < 2) {
      return { valid: false, reason: 'malformed' };
    }

    const cleanOptions = q.options.slice(0, 4).map((o) => String(o || '').trim());
    if (cleanOptions.some((o) => !o || /^option\s+[a-d]$/i.test(o))) {
      return { valid: false, reason: 'malformed' };
    }

    // Reject MCQs where two options are identical or differ only by casing/trailing punctuation
    const optionKeys = new Set<string>();
    for (const opt of cleanOptions) {
      const key = normalizeOptionKey(opt);
      if (!key || optionKeys.has(key)) {
        return { valid: false, reason: 'duplicate_options' };
      }
      optionKeys.add(key);
    }

    const idx = Number(q.correctIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= cleanOptions.length) {
      return { valid: false, reason: 'malformed' };
    }

    return {
      valid: true,
      cleaned: {
        ...q,
        prompt: cleanPrompt,
        options: cleanOptions,
        correctIndex: idx,
        explanation: typeof q.explanation === 'string' ? q.explanation.trim() : '',
      },
    };
  }

  tryAccept(
    q: DeduplicableObjectiveQuestion,
    options?: { relaxed?: boolean }
  ): { accepted: boolean; reason?: RejectionReason; cleaned?: DeduplicableObjectiveQuestion } {
    const relaxed = Boolean(options?.relaxed);
    const checked = this.validateAndClean(q);
    if (!checked.valid || !checked.cleaned) {
      return { accepted: false, reason: checked.reason || 'malformed' };
    }

    const cleanQ = checked.cleaned;
    const fp = buildFingerprint({
      topicTitle: cleanQ.topicTitle,
      prompt: cleanQ.prompt,
      correctOption: cleanQ.options[cleanQ.correctIndex],
    });

    if (!fp.exactKey || this.exactKeys.has(fp.exactKey)) {
      return { accepted: false, reason: 'exact_duplicate' };
    }

    // Cap identical substantive text answers per topic (e.g., max 2 MCQs whose answer is "Entity integrity")
    if (!relaxed && fp.isSubstantiveTextAnswer) {
      const topicAnsKey = `${fp.topicKey}::${fp.correctAnswerNorm}`;
      if ((this.topicAnswerCounts.get(topicAnsKey) || 0) >= 2) {
        return { accepted: false, reason: 'repeated_answer_cap' };
      }
    }

    const stemJaccardThreshold = relaxed ? 0.68 : 0.56;
    const stemOverlapThreshold = relaxed ? 0.80 : 0.70;
    const bigramThreshold = relaxed ? 0.54 : 0.42;

    for (const prev of this.fingerprints) {
      const sameTopic = !fp.topicKey || !prev.topicKey || fp.topicKey === prev.topicKey;
      const minProseSize = Math.min(fp.proseTokens.size, prev.proseTokens.size);

      if (minProseSize >= 4) {
        const jProse = jaccardSimilarity(fp.proseTokens, prev.proseTokens);
        if (jProse >= stemJaccardThreshold) {
          return { accepted: false, reason: 'near_duplicate_stem' };
        }

        const ovProse = overlapCoefficient(fp.proseTokens, prev.proseTokens);
        if (ovProse >= stemOverlapThreshold) {
          const jFull = jaccardSimilarity(fp.fullTokens, prev.fullTokens);
          if (sameTopic || jFull >= 0.42) {
            return { accepted: false, reason: 'near_duplicate_stem' };
          }
        }
      }

      const minBigramSize = Math.min(fp.bigrams.size, prev.bigrams.size);
      if (minBigramSize >= 3) {
        const jBigram = jaccardSimilarity(fp.bigrams, prev.bigrams);
        if (jBigram >= bigramThreshold) {
          return { accepted: false, reason: 'near_duplicate_bigram' };
        }
      }

      // Catch sneaky paraphrases testing the exact same concept & answer in the same topic
      if (
        sameTopic &&
        fp.correctAnswerNorm.length >= 4 &&
        prev.correctAnswerNorm.length >= 4 &&
        !GENERIC_ANSWERS.has(fp.correctAnswerNorm) &&
        !GENERIC_ANSWERS.has(prev.correctAnswerNorm)
      ) {
        const sameAnswer =
          fp.correctAnswerNorm === prev.correctAnswerNorm ||
          (Math.min(fp.correctAnswerTokens.size, prev.correctAnswerTokens.size) >= 2 &&
            jaccardSimilarity(fp.correctAnswerTokens, prev.correctAnswerTokens) >= 0.65);

        if (sameAnswer) {
          const ovProse = overlapCoefficient(fp.proseTokens, prev.proseTokens);
          const ovFull = overlapCoefficient(fp.fullTokens, prev.fullTokens);
          const thresholdProse = relaxed ? 0.48 : 0.35;
          const thresholdFull = relaxed ? 0.52 : 0.40;
          if (ovProse >= thresholdProse || ovFull >= thresholdFull) {
            return { accepted: false, reason: 'same_concept_same_answer' };
          }
        }
      }
    }

    this.recordFingerprint(fp);
    return { accepted: true, cleaned: cleanQ };
  }
}

/**
 * Checks if a theory question is a duplicate or near-duplicate of previously accepted theory prompts.
 */
export function isDuplicateTheoryQuestion(
  candidatePrompt: string,
  existingPrompts: string[]
): boolean {
  const clean = collapseSpaces(candidatePrompt).toLowerCase();
  if (!clean) return true;
  const candTokens = new Set(normalizeTextToTokens(stripFencedCodeCompletely(candidatePrompt), true));

  for (const prev of existingPrompts) {
    const prevClean = collapseSpaces(prev).toLowerCase();
    if (!prevClean) continue;
    if (clean === prevClean) return true;
    const prevTokens = new Set(normalizeTextToTokens(stripFencedCodeCompletely(prev), true));
    if (Math.min(candTokens.size, prevTokens.size) >= 4) {
      if (jaccardSimilarity(candTokens, prevTokens) >= 0.58) return true;
    }
  }
  return false;
}

function stripUniformOptionLetterPrefixes(options: string[]): string[] {
  if (options.length !== 4) return options;
  const expectedLetters = ['a', 'b', 'c', 'd'];
  const pattern = /^\s*(?:\(([a-d])\)|([a-d])[.):])\s+(.+)$/i;
  const stripped: string[] = [];

  for (let i = 0; i < 4; i++) {
    const match = pattern.exec(options[i]);
    if (!match) return options;
    const letter = (match[1] || match[2] || '').toLowerCase();
    if (letter !== expectedLetters[i]) return options;
    const body = (match[3] || '').trim();
    if (!body) return options;
    stripped.push(body);
  }

  return stripped;
}

function remapOptionLetterReferencesInExplanation(
  explanation: string,
  oldToNewLetter: Record<string, string>
): string {
  if (!explanation) return explanation;
  return explanation
    .replace(
      /\b(Option|Choice|Answer)(\s*:?\s*)(\(?)([A-D])(\)?)\b/gi,
      (_full, label: string, sep: string, openP: string, letter: string, closeP: string) => {
        const mapped = oldToNewLetter[letter.toUpperCase()];
        if (!mapped) return _full;
        const preserveLower = letter === letter.toLowerCase();
        const finalLetter = preserveLower ? mapped.toLowerCase() : mapped;
        return `${label}${sep}${openP}${finalLetter}${closeP}`;
      }
    )
    .replace(
      /\(([A-D])\)(\s+(?:is|are)\s+(?:correct|incorrect|wrong|right|true|false|the\s+correct))/gi,
      (_full, letter: string, tail: string) => {
        const mapped = oldToNewLetter[letter.toUpperCase()];
        if (!mapped) return _full;
        return `(${mapped})${tail}`;
      }
    );
}

/**
 * Shuffles 4-option MCQs on the server to balance correct answer letters (A/B/C/D)
 * evenly across 40–60 questions, while safely skipping position-dependent options
 * ("All of the above", "None of the above", "Both A and B", etc.) and remapping any
 * explicit option-letter references in explanations.
 */
export function shuffleObjectiveOptionsBalanced<T extends DeduplicableObjectiveQuestion>(
  questions: T[]
): T[] {
  const letters = ['A', 'B', 'C', 'D'] as const;
  const letterCounts = [0, 0, 0, 0];
  let prevIndex = -1;
  let prevPrevIndex = -1;

  return questions.map((q) => {
    const cleanOptions = stripUniformOptionLetterPrefixes(q.options.slice(0, 4));
    const currentIdx = q.correctIndex;

    const isPositionDependent =
      cleanOptions.length !== 4 ||
      currentIdx < 0 ||
      currentIdx >= 4 ||
      cleanOptions.some((opt) => POSITION_DEPENDENT_OPTION_RE.test(opt));

    if (isPositionDependent) {
      if (currentIdx >= 0 && currentIdx < 4) {
        letterCounts[currentIdx] += 1;
        prevPrevIndex = prevIndex;
        prevIndex = currentIdx;
      }
      return { ...q, options: cleanOptions };
    }

    // Choose a target slot for the correct answer that balances A/B/C/D and avoids 3+ repeats in a row
    const minCount = Math.min(...letterCounts);
    let candidates = [0, 1, 2, 3].filter((i) => letterCounts[i] === minCount);
    if (candidates.length === 1 && prevIndex === candidates[0] && prevPrevIndex === candidates[0]) {
      candidates = [0, 1, 2, 3].filter((i) => i !== prevIndex && letterCounts[i] <= minCount + 1);
    } else if (prevIndex === prevPrevIndex && prevIndex >= 0 && candidates.length > 1) {
      const nonStreak = candidates.filter((i) => i !== prevIndex);
      if (nonStreak.length > 0) candidates = nonStreak;
    }

    const targetIdx = candidates[Math.floor(Math.random() * candidates.length)];

    // Build distractor index list and Fisher-Yates shuffle them
    const distractorOldIndices = [0, 1, 2, 3].filter((i) => i !== currentIdx);
    for (let i = distractorOldIndices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [distractorOldIndices[i], distractorOldIndices[j]] = [
        distractorOldIndices[j],
        distractorOldIndices[i],
      ];
    }

    const newOptions = new Array<string>(4);
    const oldToNewLetter: Record<string, string> = {};
    newOptions[targetIdx] = cleanOptions[currentIdx];
    oldToNewLetter[letters[currentIdx]] = letters[targetIdx];

    let dCursor = 0;
    for (let slot = 0; slot < 4; slot++) {
      if (slot === targetIdx) continue;
      const oldIdx = distractorOldIndices[dCursor++];
      newOptions[slot] = cleanOptions[oldIdx];
      oldToNewLetter[letters[oldIdx]] = letters[slot];
    }

    letterCounts[targetIdx] += 1;
    prevPrevIndex = prevIndex;
    prevIndex = targetIdx;

    return {
      ...q,
      options: newOptions,
      correctIndex: targetIdx,
      explanation: remapOptionLetterReferencesInExplanation(q.explanation || '', oldToNewLetter),
    };
  });
}
