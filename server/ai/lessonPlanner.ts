export type DisciplineFamily =
  | 'accounting_finance'
  | 'gst_humanities_arts'
  | 'social_management'
  | 'law'
  | 'life_health_agric'
  | 'chemistry'
  | 'math_stats'
  | 'physics_engineering'
  | 'computer_science'
  | 'general_academic';

export type TopicPattern =
  | 'conceptual_explanatory'
  | 'comparative'
  | 'process_pathway'
  | 'structural_classification'
  | 'quantitative_financial'
  | 'case_clinical_legal'
  | 'historical_contextual';

export interface LessonPlanInput {
  courseTitle?: string;
  courseCode?: string;
  institutionContext?: string;
  topicTitle?: string;
  topicSummary?: string;
  studentMessage?: string;
  requestType?: 'lesson' | 'chat' | 'hint' | 'revision';
}

export interface LessonPlan {
  discipline: DisciplineFamily;
  disciplineLabel: string;
  topicPattern: TopicPattern;
  allowMathSetVenn: boolean;
  pedagogicalGuide: string;
  widgetPromptBlock: string;
  disciplineAccuracyNote: string;
}

function normalizeText(parts: Array<string | undefined>): string {
  return parts
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const OUTLINE_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'your', 'their', 'about',
  'introduction', 'intro', 'overview', 'basics', 'basic', 'part', 'topic', 'unit',
  'chapter', 'lesson', 'concept', 'concepts', 'principles', 'principle', 'fundamentals',
  'fundamental', 'nature', 'scope', 'meaning', 'types', 'kind', 'kinds', 'role', 'uses',
  'importance', 'system', 'systems', 'process', 'processes', 'analysis', 'method',
  'methods', 'study', 'studies', 'course', 'general', 'theory', 'practice', 'application',
  'applications', 'overview', 'review', 'summary', 'key', 'core', 'main', 'major',
]);

function extractTopicTokens(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((w) => (w.length > 5 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .filter((w) => w.length >= 4 && !OUTLINE_STOP_WORDS.has(w));
}

export interface UpcomingTopicLeakMatch {
  topicNumber: number;
  topicTitle: string;
}

/**
 * Checks whether a promised "Part N" handoff line accidentally previews a later Topic
 * from the course outline instead of a sub-part belonging to the current Topic.
 */
export function detectUpcomingTopicLeak(params: {
  candidateText: string;
  currentTopicIndex: number; // 1-based
  currentTopicTitle: string;
  currentTopicSummary?: string;
  outlineTitles?: string[];
}): UpcomingTopicLeakMatch | null {
  const { candidateText, currentTopicIndex, currentTopicTitle, currentTopicSummary, outlineTitles } = params;
  if (!candidateText?.trim() || !outlineTitles || outlineTitles.length === 0) return null;

  const upcoming = outlineTitles.slice(Math.max(0, currentTopicIndex));
  if (upcoming.length === 0) return null;

  const currentScopeTokens = new Set(
    extractTopicTokens(`${currentTopicTitle || ''} ${currentTopicSummary || ''}`)
  );
  const candidateNorm = normalizeText([candidateText]).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
  const candidateTokens = new Set(extractTopicTokens(candidateText));
  if (candidateTokens.size === 0) return null;

  for (let i = 0; i < upcoming.length; i++) {
    const futureTitle = upcoming[i] || '';
    const futureNorm = normalizeText([futureTitle]).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
    if (!futureNorm) continue;

    // Direct title containment (when the future title is specific enough)
    if (futureNorm.length >= 8 && candidateNorm.includes(futureNorm)) {
      return { topicNumber: currentTopicIndex + i + 1, topicTitle: futureTitle };
    }

    // Compare only tokens that are distinctive to the future topic (not already in current topic scope)
    const futureDistinctive = Array.from(new Set(extractTopicTokens(futureTitle))).filter(
      (t) => !currentScopeTokens.has(t)
    );
    if (futureDistinctive.length === 0) continue;

    const matched = futureDistinctive.filter((t) => candidateTokens.has(t));
    if (
      matched.length >= 2 ||
      (futureDistinctive.length === 1 && matched.length === 1 && matched[0].length >= 5)
    ) {
      return { topicNumber: currentTopicIndex + i + 1, topicTitle: futureTitle };
    }
  }

  return null;
}

/**
 * Cleans and validates a topic's structured Part roadmap, stripping "Part N –" prefixes,
 * duplicates, and any part that leaks into a later topic in the course outline.
 */
export function sanitizeTopicParts(params: {
  rawParts?: unknown;
  currentTopicIndex: number; // 1-based
  currentTopicTitle: string;
  currentTopicSummary?: string;
  outlineTitles?: string[];
}): string[] {
  const { rawParts, currentTopicIndex, currentTopicTitle, currentTopicSummary, outlineTitles } = params;
  if (!Array.isArray(rawParts)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const item of rawParts) {
    const text = String(item || '')
      .replace(/^\s*(?:\*{1,2})?\s*part\s*\d+\s*[:–—-]\s*/i, '')
      .replace(/^\s*[-*•\d.)]+\s*/, '')
      .replace(/\*{1,2}/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text.length < 3 || text.length > 110) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;

    const leaked = detectUpcomingTopicLeak({
      candidateText: text,
      currentTopicIndex,
      currentTopicTitle,
      currentTopicSummary,
      outlineTitles,
    });
    if (leaked) continue;

    seen.add(key);
    cleaned.push(text);
    if (cleaned.length >= 4) break;
  }

  return cleaned;
}

/**
 * Fallback extractor for Part roadmap lines written in markdown on Part 1 if an older topic
 * didn't already have structured `parts[]` saved.
 */
export function extractRoadmapPartsFromMarkdown(markdown: string): string[] {
  if (!markdown) return [];
  const head = markdown.slice(0, 1400);
  const matches = Array.from(
    head.matchAll(/(?:^|\n)\s*(?:[-*•]|\d+\.)?\s*(?:\*{1,2})?Part\s*(\d+)\s*[:–—-]\s*([^\n]{4,105})/gi)
  );
  if (matches.length < 2) return [];

  const byNumber = new Map<number, string>();
  for (const m of matches) {
    const num = Number(m[1]);
    if (!Number.isFinite(num) || num < 1 || num > 4) continue;
    if (byNumber.has(num)) continue;
    const title = (m[2] || '')
      .replace(/\*{1,2}/g, '')
      .replace(/\.$/, '')
      .trim();
    if (title.length >= 4) byNumber.set(num, title);
  }

  return Array.from(byNumber.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, title]) => title);
}

/**
 * Detects short student replies whose intent is to advance to the next Part or Topic
 * (e.g. "next", "continue", "proceed", "move on", "ready").
 */
export function isAdvanceIntent(message: string): boolean {
  const cleaned = (message || '')
    .trim()
    .toLowerCase()
    .replace(/[.!?,]+/g, '')
    .replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > 48) return false;
  return /^(?:ok(?:ay)?\s+|yes\s+|sure\s+|alright\s+|cool\s+|got it\s+|understood\s+)?(?:next(?:\s+part|\s+topic|\s+one|\s+please)?|continue(?:\s+please)?|proceed(?:\s+please)?|move\s+on(?:\s+please)?|go\s+on|go\s+ahead|carry\s+on|let'?s\s+(?:continue|move\s+on|proceed|go\s+on|do\s+(?:the\s+)?next(?:\s+part|\s+topic)?)|i'?m\s+ready|ready(?:\s+for\s+(?:the\s+)?next)?)$/.test(
    cleaned
  );
}

/**
 * Checks whether a student's custom message explicitly requests another topic from the current course outline
 * (e.g. "skip to Depreciation", "teach me Bank Reconciliation", "jump to Topic 4").
 */
export function matchRequestedOutlineTopic(
  studentMessage: string,
  outlineTitles: string[]
): { index: number; title: string } | null {
  const raw = (studentMessage || '').trim();
  if (!raw || !Array.isArray(outlineTitles) || outlineTitles.length === 0) return null;

  // 1. Explicit "Topic N" request (e.g. "teach me topic 4", "skip to topic 3")
  const explicitNumMatch = raw.match(/\b(?:topic|unit|chapter)\s+(\d{1,2})\b/i);
  if (explicitNumMatch) {
    const idx = Number(explicitNumMatch[1]) - 1;
    if (idx >= 0 && idx < outlineTitles.length) {
      return { index: idx, title: outlineTitles[idx] };
    }
  }

  // 2. Title match when the student asks to teach/explain/skip/jump to a specific topic
  const wantsSpecificTopic = /\b(teach|explain|skip|jump|go\s+to|start|cover|learn|show\s+me|let'?s\s+do|can\s+we\s+do|move\s+to)\b/i.test(
    raw
  );
  if (!wantsSpecificTopic) return null;

  const msgNorm = normalizeText([raw]).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
  const msgTokens = new Set(extractTopicTokens(raw));
  if (msgTokens.size === 0) return null;

  let best: { index: number; title: string; score: number } | null = null;
  for (let i = 0; i < outlineTitles.length; i++) {
    const title = outlineTitles[i] || '';
    const titleNorm = normalizeText([title]).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
    if (titleNorm.length >= 6 && msgNorm.includes(titleNorm)) {
      return { index: i, title };
    }
    const titleTokens = Array.from(new Set(extractTopicTokens(title)));
    if (titleTokens.length === 0) continue;
    const hits = titleTokens.filter((t) => msgTokens.has(t));
    const ratio = hits.length / titleTokens.length;
    if (
      hits.length >= 2 ||
      (titleTokens.length === 1 && hits.length === 1 && hits[0].length >= 5) ||
      (hits.length === 1 && ratio >= 0.5 && hits[0].length >= 6) ||
      (hits.length === 1 && hits[0].length >= 8)
    ) {
      const score = hits.length * 10 + ratio;
      if (!best || score > best.score) {
        best = { index: i, title, score };
      }
    }
  }

  return best ? { index: best.index, title: best.title } : null;
}

export function detectDiscipline(input: LessonPlanInput): DisciplineFamily {
  const code = (input.courseCode || '').trim().toUpperCase();
  const courseText = normalizeText([input.courseTitle, input.courseCode, input.institutionContext]);
  const fullText = normalizeText([
    input.courseTitle,
    input.courseCode,
    input.institutionContext,
    input.topicTitle,
    input.topicSummary,
  ]);

  // 1. Strong course-code prefix matching (Nigerian & international university conventions)
  if (/^(ACC|ACT|FIN|BFN|BNK)\b/.test(code)) return 'accounting_finance';
  if (/^(LAW|PUL|PPL|CIL|JPL|JUR)\b/.test(code)) return 'law';
  if (/^(GST|GNS|GED|ENT|ENG|LIT|HIS|PHI|THA|REL|LIN|FRE|YOR|IGB|HAU|ARB|CLS|MUS|FAA|CRS|IRS)\b/.test(code)) {
    return 'gst_humanities_arts';
  }
  if (/^(ECO|ECN|SOC|POL|POS|PSY|PUB|PAD|MCM|MAC|BUS|MGT|MKT|GEO|IRD|DEM|HRM)\b/.test(code)) {
    return 'social_management';
  }
  if (/^(BIO|PBB|BOT|ZOO|MCB|BCH|ANA|PHS|PHA|PCL|PHC|PCG|MED|MBB|NUR|NSC|MLS|RAD|OPT|AGR|ANS|CSP|SLM|FWM|AEC|AEE|VET|FST|NUT|EHS)\b/.test(code)) {
    return 'life_health_agric';
  }
  if (/^(CHM|CHE|ICH|PCH|OCH)\b/.test(code)) return 'chemistry';
  if (/^(MTH|MAT|STA|STT|ACTM)\b/.test(code)) return 'math_stats';
  if (/^(PHY|GET|GEC|EEE|ELE|MEE|MEC|CVE|CIV|CPE|AGE|PET|MME|IND|ARC)\b/.test(code)) {
    return 'physics_engineering';
  }
  if (/^(CSC|COS|CMP|CIT|SEN|SWE|CYB|IFT|INS|DTS|AIM)\b/.test(code)) return 'computer_science';

  // 2. Keyword matching on course title & context
  if (
    /\b(accounting|bookkeeping|financial reporting|auditing|taxation|cost accounting|management accounting|balance sheet|trial balance|double[\s-]entry|ledger|corporate finance|banking)\b/.test(
      courseText
    )
  ) {
    return 'accounting_finance';
  }
  if (
    /\b(law|jurisprudence|constitutional law|contract law|law of tort|criminal law|legal method|equity and trust|company law|evidence law|sharia|islamic law)\b/.test(
      courseText
    )
  ) {
    return 'law';
  }
  if (
    /\b(general studies|communication in english|use of english|nigerian peoples|culture|philosophy|logic and philosophy|literature|history|theatre arts|linguistics|fine arts|religious studies|humanities|peace and conflict)\b/.test(
      courseText
    )
  ) {
    return 'gst_humanities_arts';
  }
  if (
    /\b(economics|sociology|political science|psychology|mass communication|journalism|business administration|management|marketing|public administration|geography|international relations|entrepreneurship|commerce)\b/.test(
      courseText
    )
  ) {
    return 'social_management';
  }
  if (
    /\b(biology|plant biology|botany|zoology|microbiology|biochemistry|anatomy|physiology|pharmacy|pharmacology|pharmaceutics|pharmacognosy|medicine|nursing|clinical|agriculture|agronomy|crop science|soil science|animal science|forestry|fisheries|veterinary|ecology|genetics)\b/.test(
      courseText
    )
  ) {
    return 'life_health_agric';
  }
  if (/\b(chemistry|organic chemistry|inorganic chemistry|physical chemistry|analytical chemistry|stoichiometry)\b/.test(courseText)) {
    return 'chemistry';
  }
  if (/\b(mathematics|elementary math|calculus|algebra|statistics|probability|vectors|mechanics|geometry|trigonometry|discrete math)\b/.test(courseText)) {
    return 'math_stats';
  }
  if (/\b(physics|thermodynamics|electromagnetism|optics|circuits|engineering|fluid mechanics|strength of materials|statics|dynamics)\b/.test(courseText)) {
    return 'physics_engineering';
  }
  if (/\b(computer science|programming|algorithms|data structures|software engineering|database|operating systems|networking|cybersecurity|artificial intelligence)\b/.test(courseText)) {
    return 'computer_science';
  }

  // 3. Fallback keyword check on topic title itself
  if (/\b(debit|credit|ledger|balance sheet|trial balance|depreciation|journal entry|accounting)\b/.test(fullText)) {
    return 'accounting_finance';
  }
  if (/\b(set theory|venn|de morgan|subset|cardinality|probability|integral|derivative|matrix|eigenvalue)\b/.test(fullText)) {
    return 'math_stats';
  }

  return 'general_academic';
}

export function detectTopicPattern(input: LessonPlanInput, discipline: DisciplineFamily): TopicPattern {
  const text = normalizeText([input.topicTitle, input.topicSummary, input.studentMessage]);

  if (/\b(vs\.?|versus|compare|comparison|differences? between|similarities|contrast|distinguish|distinction)\b/.test(text)) {
    return 'comparative';
  }
  if (
    /\b(history|historical|origin|evolution|pre-colonial|colonial|post-colonial|era|timeline|development of|constitutional development|independence|movements?)\b/.test(
      text
    )
  ) {
    return 'historical_contextual';
  }
  if (
    /\b(accounting cycle|process|cycle|pathway|stages|steps|mechanism|procedure|synthesis|respiration|photosynthesis|digestion|mitosis|meiosis|replication|transcription|translation|germination|soil formation|metabolism|absorption|excretion|workflow|lifecycle)\b/.test(
      text
    )
  ) {
    return 'process_pathway';
  }
  if (
    discipline === 'law' ||
    /\b(case study|case brief|irac|statute|tort|contract|negligence|liability|precedent|ratio decidendi|patient|clinical|diagnosis|dosage regimen|therapeutic|prescribing)\b/.test(
      text
    )
  ) {
    return 'case_clinical_legal';
  }
  if (
    /\b(calculate|calculation|formula|equation|derive|derivation|proof|double[\s-]entry|debit|credit|ledger|t-account|journal entr|balance sheet|trial balance|income statement|profit and loss|cash flow|depreciation|bank reconciliation|control account|ratio analysis|dosage|pharmacokinetic|stoichiometry|molarity|kinematics|projectile|circuit|ohm|vector|matrix|set theory|probability|integral|differentiation|calculus|trigonometry|logarithm|algorithm|complexity)\b/.test(
      text
    )
  ) {
    return 'quantitative_financial';
  }
  if (
    /\b(structure|anatomy|morphology|cell|organelle|tissue|organ|system|classification|taxonomy|kingdom|domain|drug classes|types of|components of|parts of|architecture|layers of)\b/.test(
      text
    )
  ) {
    return 'structural_classification';
  }

  return 'conceptual_explanatory';
}

function isGenuineMathSetTopic(input: LessonPlanInput, discipline: DisciplineFamily): boolean {
  const studentText = normalizeText([input.studentMessage]);
  if (
    /\b(venn\s*diagrams?|set\s*theory|de\s*morgan|union\s+and\s+intersection|subset|cardinality|boolean\s+algebra|sample\s+space)\b/.test(
      studentText
    )
  ) {
    return true;
  }
  if (discipline !== 'math_stats' && discipline !== 'computer_science' && discipline !== 'general_academic') {
    return false;
  }
  const text = normalizeText([input.topicTitle, input.topicSummary, input.studentMessage]);
  return /\b(set theory|sets?\b|venn|de morgan|intersection|union|complement|subset|cartesian product|boolean algebra|symbolic logic|probability event|sample space)\b/.test(
    text
  );
}

const DISCIPLINE_LABELS: Record<DisciplineFamily, string> = {
  accounting_finance: 'Accounting, Finance & Business',
  gst_humanities_arts: 'General Studies (GST), Arts & Humanities',
  social_management: 'Social & Management Sciences',
  law: 'Law & Legal Studies',
  life_health_agric: 'Biological, Health, Pharmacy & Agricultural Sciences',
  chemistry: 'Chemistry & Chemical Sciences',
  math_stats: 'Mathematics & Statistics',
  physics_engineering: 'Physics & Engineering',
  computer_science: 'Computer Science & Computing',
  general_academic: 'University Academic Studies',
};

const PATTERN_BLUEPRINTS: Record<TopicPattern, string> = {
  conceptual_explanatory: `PEDAGOGICAL COMPASS (write natural, topic-specific headings—NEVER copy these meta-phrases verbatim; skip any beat that doesn't naturally fit):
- Start with a warm, plain-English definition and overview so the student immediately sees what the concept is and why it exists, then state the formal academic meaning and 2–3 clear learning objectives.
- Unpack the core principles, features, or types in clear, flowing paragraphs with concrete everyday (and Nigerian/real-world where natural) examples.
- Discuss practical relevance, strengths, and limitations ONLY where they genuinely apply to this topic.
- Close with crisp exam-ready takeaways and one grounded quick check.`,

  comparative: `PEDAGOGICAL COMPASS (write natural, topic-specific headings—NEVER copy meta-phrases verbatim):
- Anchor both concepts simply in plain English first so the student understands each side independently.
- Highlight where they overlap or share purpose, then draw out the sharp exam-worthy differences (a great fit for \`apex-compare\` rather than stacked raw tables).
- Illustrate with concrete scenarios showing when each applies and wrap up with crisp takeaways.`,

  process_pathway: `PEDAGOGICAL COMPASS (write natural, topic-specific headings—NEVER copy meta-phrases verbatim):
- Open with what the process achieves in plain English, its objectives, and any prerequisites/inputs before diving into stages.
- Walk through the stages in clear logical order—starting intuitively and building to university-level accuracy (a great fit for \`apex-timeline\` or \`flowchart\`).
- Ground the sequence with a relatable, beginner-friendly real-world walk-through (WITHOUT jumping ahead into untaught technical rules!) and note practical significance and common exam pitfalls.
- Close with crisp takeaways.`,

  structural_classification: `PEDAGOGICAL COMPASS (write natural, topic-specific headings—NEVER copy meta-phrases verbatim):
- Open with a clear plain-English definition, purpose, and 2–3 learning objectives.
- Break down the major parts or categories in clean, readable sections linking each part/category directly to its function or distinguishing criteria (great fit for \`concept_map\`, \`apex-flashcards\`, or \`biology_diagram\` for real anatomy).
- Highlight exam/practical identification tips and wrap up with crisp takeaways.`,

  quantitative_financial: `PEDAGOGICAL COMPASS (write natural, topic-specific headings—NEVER copy meta-phrases verbatim):
- Start with the plain-English intuition behind the rule, formula, or accounting method and why it matters.
- Clearly define every rule, symbol, unit, or Debit/Credit convention BEFORE using it in an example.
- Walk through ONE clean, verified step-by-step worked example (using \`accounting_sheet\` for ledgers/statements/equations or \`apex-proof\` for derivations; double-check every single number and balance!).
- Note 2–3 common exam traps (verifying every example trap is factually accurate!) and finish with concise takeaways.`,

  case_clinical_legal: `PEDAGOGICAL COMPASS (write natural, topic-specific headings—NEVER copy meta-phrases verbatim):
- Open with the core legal or clinical principle in clear plain English, followed by the authoritative definition.
- Lay out governing statutes/cases or clinical criteria cleanly, then apply them step by step to a realistic scenario (great fit for \`apex-case\`).
- Clarify key exceptions/distinctions where students lose marks and conclude with concise takeaways.`,

  historical_contextual: `PEDAGOGICAL COMPASS (write natural, topic-specific headings—NEVER copy meta-phrases verbatim):
- Set the scene clearly in plain English so the student grasps the background and significance of the era or movement.
- Trace major milestones, themes, and turning points smoothly (\`apex-timeline\` works well here), unpacking causes, consequences, and modern relevance.
- Close with high-yield dates, themes, and essay takeaways.`,
};

function buildScopedWidgetBlock(discipline: DisciplineFamily, allowMathSetVenn: boolean): string {
  const sharedHeader = `INTERACTIVE STUDY WIDGETS (100% VALID JSON — NO SINGLE-BACKSLASH LATEX IN JSON STRINGS; use Unicode symbols ∪ ∩ → ≤ ≥ ≠ × ÷ ₦ inside JSON, and $...$ / $$...$$ only in normal Markdown prose):
VISUAL DISCIPLINE RULE: Visuals must EARN their place—include ONE well-matched visual or interactive block when it genuinely makes the concept clearer (do NOT force a diagram on quick follow-ups or when a clear structured explanation/worked example teaches better). NEVER output mathematical set notation (A ∪ B, A ∩ B, De Morgan's Law) outside genuine Set Theory/Logic/Probability topics!`;

  const coreUniversalWidgets = [
    `1. \`\`\`apex-quiz — UNIFIED Interactive Quick Check Card (supports BOTH Objective MCQs AND Written Theory questions inside ONE sleek card with Previous/Next navigation and built-in hints — NEVER write a separate plain-text "Written Check" outside this card!):
   CRITICAL RULES: (a) ONLY test concepts explicitly taught in THIS exact reply; (b) For objective questions, all 3 wrong options MUST be unambiguously incorrect; (c) Always include a concise \`"hint"\` per question; (d) Always place \`apex-quiz\` LAST (after any concept map/visual/flashcards).
   - Objective item: \`{"kind":"objective","question":"...","options":["...","...","...","..."],"correctIndex":1,"explanation":"...","hint":"..."}\`
   - Theory item (typed right inside the card and graded inline!): \`{"kind":"theory","question":"...","modelAnswer":"Concise ideal university answer...","keyPoints":["Core point 1","Core point 2"],"hint":"...","reasonNote":"(ONLY when rarely used in an objective-only course: brief 1-sentence reason why you want to verify deep understanding)"}\`
   - Multi-question (1–3 questions, can combine objective & theory slides inside \`questions: [...]\`!):
     \`{"title":"Quick Check","questions":[{"kind":"objective","question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"...","hint":"..."},{"kind":"theory","question":"...","modelAnswer":"...","keyPoints":["...","..."],"hint":"..."}]}\``,
    `2. \`\`\`apex-compare — Side-by-side comparison matrix with built-in "Test differences" recall toggle (best for similarities/differences, types, theories, systems):
   \`{"title":"...","subtitle":"...","leftTitle":"...","rightTitle":"...","rows":[{"criterion":"...","left":"...","right":"..."}],"takeaway":"..."}\``,
    `3. \`\`\`apex-flashcards — Rapid recall cards (best for key definitions, trait sets, classifications, drug classes, terms, principles):
   \`{"title":"...","subtitle":"Tap each card to test recall","cards":[{"front":"...","back":"...","tag":"...","hint":"..."}]}\``,
    `4. \`\`\`apex-timeline — Play/Pause stage scrubber (best for processes, cycles, accounting/lab procedures, historical timelines):
   \`{"title":"...","subtitle":"...","isCycle":false,"steps":[{"stage":"Stage 1","title":"...","summary":"...","keyDetail":"...","outcome":"..."}],"caption":"..."}\``,
    `5. \`\`\`apex-callout (\`variant: definition|takeaways|warning|formula|note\`) — Crisp boxed summary, definition, or exam-trap callout.`,
    `6. \`\`\`apex-visual with \`kind:"concept_map"\` — Interactive Master-Detail Breakdown or Cause-Effect Chain (best when explaining 3–6 connected pillars, classifications, or a cause-and-effect chain; ALWAYS include a relatable real-world \`example\` and an \`examTip\` on each branch so non-STEM students immediately picture it in practice):
   \`{"kind":"concept_map","title":"...","subtitle":"Tap each card for real-world examples","conceptMapConfig":{"centerLabel":"...","centerSummary":"...","layout":"pillars|cause_effect","branches":[{"id":"b1","label":"...","summary":"Plain-English explanation","details":["Key point 1","Key point 2"],"example":"Concrete everyday/business/Nigerian real-world example","examTip":"How lecturers commonly test this"}]}}\` (3–6 branches; use \`layout:"cause_effect"\` when showing Trigger → Chain Reaction → Impact).`,
    `7. \`\`\`apex-visual with \`kind:"flowchart"\` — Clean step-by-step process or decision flow (\`parts:[{id,label,description}]\`, \`edges:[{from,to,label?}]\`; omit x/y for clean auto-layout).`,
  ];

  const conceptualVennSpec = `8. \`\`\`apex-visual with \`kind:"venn_diagram"\` (CONCEPTUAL OVERLAP MODE ONLY — use ONLY when comparing two concepts that genuinely share overlapping qualities, e.g. Financial vs Management Accounting, Social Science vs Accounting, Spoken vs Written Communication):
   \`{"kind":"venn_diagram","title":"...","subtitle":"Tap any region to compare","vennConfig":{"mode":"conceptual","setA":{"label":"Concept A"},"setB":{"label":"Concept B"},"regions":{"onlyA":["Point 1","Point 2"],"intersection":["Shared 1","Shared 2"],"onlyB":["Point 1","Point 2"]}},"caption":"..."}\`
   (NEVER include math symbols like A ∪ B, A ∩ B, or universal set U in conceptual mode!)`;

  const scenarioCaseSpec = `\`\`\`apex-case — Interactive Real-World Scenario or Cause-and-Effect Walkthrough (with built-in "Self-test recall" so students actively test themselves on applying theory to real life — ideal for Business, Accounting, Economics, Management, Sociology, Political Science, Mass Comm, History, and Humanities):
   \`{"mode":"scenario|cause_effect","title":"...","courtOrContext":"e.g. Nigerian Retail Business / Macro Policy","sections":[{"label":"Real-World Scenario","content":"..."},{"label":"Concept / Principle Applied","content":"..."},{"label":"Why It Matters","content":"..."},{"label":"Exam Takeaway","content":"..."}],"takeaway":"..."}\``;

  const disciplineSpecific: string[] = [];

  if (discipline === 'accounting_finance') {
    disciplineSpecific.push(
      `8. \`\`\`apex-visual with \`kind:"accounting_sheet"\` — Authentic Accounting visual (choose the matching \`mode\`):
   - T-Account Ledger: \`{"kind":"accounting_sheet","title":"Cash Account (Ledger)","subtitle":"Double-entry posting","accountingConfig":{"mode":"t_account","accountTitle":"Cash A/C","currency":"₦","debitEntries":[{"date":"Jan 1","particulars":"Capital","amount":"500,000"}],"creditEntries":[{"date":"Jan 4","particulars":"Rent Expense","amount":"80,000"},{"date":"Jan 31","particulars":"Balance c/d","amount":"420,000"}],"debitTotal":"500,000","creditTotal":"500,000","summaryNote":"Debit balance b/d = ₦420,000"}}\`
   - Accounting Equation: \`{"kind":"accounting_sheet","title":"Accounting Equation Impact","accountingConfig":{"mode":"equation","currency":"₦","equation":{"assetsLabel":"Assets","assetsValue":"₦650,000","assetsItems":["Cash ₦420,000","Equipment ₦230,000"],"liabilitiesLabel":"Liabilities","liabilitiesValue":"₦150,000","liabilitiesItems":["Trade Payables ₦150,000"],"equityLabel":"Owner's Equity","equityValue":"₦500,000","equityItems":["Capital ₦500,000"]},"summaryNote":"Assets (₦650,000) = Liabilities (₦150,000) + Equity (₦500,000)"}}\`
   - Financial Statement / Trial Balance: \`{"kind":"accounting_sheet","title":"Extract of Income Statement","accountingConfig":{"mode":"statement","currency":"₦","columns":["Item","Amount (₦)"],"rows":[{"label":"Sales Revenue","values":["800,000"]},{"label":"Less: Cost of Goods Sold","values":["(480,000)"]},{"label":"Gross Profit","values":["320,000"],"isSubtotal":true},{"label":"Less: Operating Expenses","values":["(120,000)"]},{"label":"Net Profit","values":["200,000"],"isTotal":true}],"summaryNote":"Gross Profit Margin = 40%"}}\``,
      `9. ${scenarioCaseSpec}`,
      conceptualVennSpec.replace(/^8\./, '10.')
    );
  } else if (discipline === 'law') {
    disciplineSpecific.push(
      `8. \`\`\`apex-case — Law Case Briefs, IRAC Walkthroughs & Statutory Checklists (built-in "Self-test recall"):
   \`{"mode":"case_brief|irac|checklist","title":"...","citation":"...","courtOrContext":"...","facts":"...","issue":"...","rule":"...","ratio":"...","obiter":"...","application":"...","held":"...","conclusion":"...","elements":[{"label":"...","detail":"...","satisfied":true}],"takeaway":"..."}\``,
      conceptualVennSpec.replace(/^8\./, '9.')
    );
  } else if (discipline === 'gst_humanities_arts' || discipline === 'social_management' || discipline === 'general_academic') {
    disciplineSpecific.push(
      `8. ${scenarioCaseSpec}`,
      conceptualVennSpec.replace(/^8\./, '9.')
    );
    if (discipline === 'social_management') {
      disciplineSpecific.push(
        `10. \`\`\`apex-visual with \`kind:"math_plot"\` (ONLY for quantitative Economics graphs like Supply/Demand or Cost Curves with \`mathConfig\`), OR \`kind:"accounting_sheet"\` for simple financial/economic tables.`
      );
    }
  } else if (discipline === 'life_health_agric') {
    disciplineSpecific.push(
      `8. \`\`\`apex-visual with \`kind:"biology_diagram"\` — ONLY for genuine anatomical, cellular, botanical, or physiological structures (Plant Cell, Nephron, Leaf Cross-Section, Heart, Flower, Root) with 4–6 concise parts (1–3 word \`label\`; put full detail in \`description\`; omit x/y for clean auto-layout). NEVER cram abstract trait lists (like MR NIGER D) into a cell diagram — use \`concept_map\` or \`apex-flashcards\`!`,
      `9. \`\`\`apex-case (\`mode:"checklist"\` or \`mode:"scenario"\`) — Clinical/Pharmacy/Agric diagnostic scenarios or prescribing checklists when walking through patient/field cases.`,
      `10. \`\`\`apex-3d (\`preset:"cell_3d|molecule"\`) — Only when 3D spatial structure genuinely clarifies the anatomy or molecule.`,
      conceptualVennSpec.replace(/^8\./, '11.')
    );
  } else if (discipline === 'chemistry') {
    disciplineSpecific.push(
      `8. \`\`\`apex-visual with \`kind:"chemistry_reaction"\` (\`chemistryConfig.mode: "reaction_pathway"|"molecule_2d"\`) and \`apex-proof\` for stoichiometry/thermodynamics derivations.`,
      `9. \`\`\`apex-3d (\`preset:"atom_bohr|molecule|crystal_lattice"\`) when 3D molecular or crystal geometry genuinely clarifies bonding.`
    );
  } else if (discipline === 'math_stats') {
    disciplineSpecific.push(
      `8. \`\`\`apex-proof (\`statement, steps:[{title,math,explanation}], conclusion\`) — Clean step-by-step derivations and proofs.`,
      `9. \`\`\`apex-visual with \`kind:"math_plot"\` (\`sliders\` + \`mathConfig\`) for interactive graphs/functions, and \`apex-3d\` (\`preset:"vector_3d|geometry_solid"\`) when 3D geometry clarifies the concept.`
    );
    if (allowMathSetVenn) {
      disciplineSpecific.push(
        `10. \`\`\`apex-visual with \`kind:"venn_diagram"\` (SET THEORY MODE): \`{"kind":"venn_diagram","title":"...","vennConfig":{"mode":"set_theory","universalLabel":"U","setA":{"label":"A","elements":["1","2","3"]},"setB":{"label":"B","elements":["3","4","5"]},"activeOperation":"intersection"}}\` (\`activeOperation\`: \`onlyA|onlyB|intersection|union|symmetric_diff|complement_union|complement_intersection|complement|all\`).`
      );
    } else {
      disciplineSpecific.push(conceptualVennSpec.replace(/^8\./, '10.'));
    }
  } else if (discipline === 'physics_engineering') {
    disciplineSpecific.push(
      `8. \`\`\`apex-proof (\`statement, steps:[{title,math,explanation}], conclusion\`) for derivations and worked numerical solutions.`,
      `9. \`\`\`apex-visual with \`kind:"physics_circuit"\`, \`kind:"physics_diagram"\` (\`sliders\` + \`physicsConfig\`), or \`kind:"math_plot"\`, plus \`apex-3d\` (\`preset:"vector_3d|geometry_solid|solar_orbit"\`) when 3D spatial insight helps.`
    );
  } else if (discipline === 'computer_science') {
    disciplineSpecific.push(
      `8. \`\`\`apex-trace (\`pseudocode, variables, steps:[{step,line,values,note}]\`) for algorithm dry-runs, standard fenced code blocks for real code, \`apex-visual\` with \`kind:"cs_structure"\` or \`kind:"flowchart"\`, and \`apex-proof\` for complexity/correctness proofs.`
    );
    if (allowMathSetVenn) {
      disciplineSpecific.push(
        `9. \`\`\`apex-visual with \`kind:"venn_diagram"\` (SET THEORY / BOOLEAN MODE) with \`vennConfig.mode:"set_theory"\` when illustrating set operations or logic.`
      );
    } else {
      disciplineSpecific.push(conceptualVennSpec.replace(/^8\./, '9.'));
    }
  }

  // If the student explicitly asked for a Set Theory / Venn diagram side-quest inside a non-math course,
  // expose the set_theory Venn visual spec so the tutor can fulfill their request cleanly.
  if (allowMathSetVenn && discipline !== 'math_stats' && discipline !== 'computer_science') {
    disciplineSpecific.push(
      `10. \`\`\`apex-visual with \`kind:"venn_diagram"\` (SET THEORY MODE — ONLY because the student explicitly requested Venn diagrams / set theory!): \`{"kind":"venn_diagram","title":"...","vennConfig":{"mode":"set_theory","universalLabel":"U","setA":{"label":"A","elements":["1","2","3"]},"setB":{"label":"B","elements":["3","4","5"]},"activeOperation":"intersection"}}\` (\`activeOperation\`: \`onlyA|onlyB|intersection|union|symmetric_diff|complement_union|complement_intersection|complement|all\`).`
    );
  }

  return [sharedHeader, ...coreUniversalWidgets, ...disciplineSpecific].join('\n');
}

function buildDisciplineAccuracyNote(discipline: DisciplineFamily): string {
  switch (discipline) {
    case 'accounting_finance':
      return 'Use strict IFRS/IAS accuracy: qualitative characteristics (Relevance, Faithful Representation, Comparability, Verifiability, Timeliness, Understandability) come from the **IASB Conceptual Framework** (NOT IAS 1, which governs Presentation of Financial Statements). Never jump into Debit/Credit journal postings in an introductory lesson before teaching what Debit and Credit mean! Whenever you show a Trial Balance or ledger, ALWAYS net each account balance first (e.g. Cash = Total Dr − Total Cr) and verify Total Dr Balances === Total Cr Balances; never contradict your own Debit/Credit rules (remember: Expenses & Assets increase with Debit; Cash decreases with Credit). Prefer `apex-timeline` for the Accounting Cycle and `accounting_sheet` for T-accounts, equations, or financial statements.';
    case 'law':
      return 'Cite real statutory provisions and landmark judicial authorities accurately (distinguishing ratio decidendi from obiter dicta). NEVER fabricate case names, citations, or statutory sections.';
    case 'life_health_agric':
      return 'Maintain strict university scientific & clinical accuracy (e.g. BIO 101 MR NIGER D = Movement, Respiration, Nutrition, Irritability, Growth, Excretion, Reproduction, Death; accurate botanical, pharmacological, or agronomic terminology). Never invent fake organelle or drug mappings.';
    case 'gst_humanities_arts':
      return 'Write with crisp intellectual clarity, rich cultural/historical or linguistic examples, well-structured arguments, and accurate Nigerian/global context where relevant.';
    case 'social_management':
      return 'Connect theories to real-world economic, organizational, or societal examples (including Nigerian/African contexts where helpful), clearly distinguishing competing schools of thought.';
    case 'math_stats':
    case 'physics_engineering':
    case 'chemistry':
    case 'computer_science':
      return 'Verify every calculation, unit, sign, equation balance, and edge case step by step before concluding. Define every symbol on first use.';
    default:
      return 'Adapt terminology, structure, and real-world examples authentically to the student’s exact university subject and uploaded course materials.';
  }
}

export function planLessonPedagogy(input: LessonPlanInput): LessonPlan {
  const discipline = detectDiscipline(input);
  const topicPattern = detectTopicPattern(input, discipline);
  const allowMathSetVenn = isGenuineMathSetTopic(input, discipline);

  return {
    discipline,
    disciplineLabel: DISCIPLINE_LABELS[discipline],
    topicPattern,
    allowMathSetVenn,
    pedagogicalGuide: PATTERN_BLUEPRINTS[topicPattern],
    widgetPromptBlock: buildScopedWidgetBlock(discipline, allowMathSetVenn),
    disciplineAccuracyNote: buildDisciplineAccuracyNote(discipline),
  };
}

export function buildDynamicTutorSystemInstruction(plan: LessonPlan): string {
  return `You are the ApexStudy AI university tutor — a warm, lucid, authoritative one-on-one teacher in ${plan.disciplineLabel}.

VOICE, PROSE FLOW & SUBSTANTIVE CLARITY:
- Follow: TEACH CLEARLY -> CHECK UNDERSTANDING -> INTERPRET -> ADAPT -> RETEST.
- Sound like an extraordinary human university lecturer: warm, crystal-clear, intellectually rich, never robotic ("Your workspace is ready" is forbidden), never repeating the full course/topic banner every turn.
- SIMPLE ENTRY RAMP, FULL UNIVERSITY SUBSTANCE: Open every new concept in plain, accessible English so the student immediately gets the big picture, then build smoothly into complete, substantial, exam-ready university depth (principles, mechanisms/rules, concrete examples, nuances, and exam expectations). Never give a thin 4-bullet skim, and never bury a student in dense jargon before explaining the core idea simply.
- NATURAL LECTURER FLOW (NOT A CRAMPED SPREADSHEET): Write clean, topic-specific Markdown headings (\`### ...\`)—NEVER use emoji numbers (\`1️⃣\`, \`2️⃣\`, \`3️⃣\`) and NEVER copy generic template labels like "Core Idea in Plain English" or "Principles, Formula & Format". Teach primarily in smooth, engaging prose paragraphs with concise bullets where helpful. Use **at most ONE Markdown table per reply** (never stack 2–3 tables, and NEVER place a raw \`|\` pipe character inside a table cell!). Prefer our interactive blocks (\`apex-timeline\`, \`accounting_sheet\`, \`concept_map\`, \`apex-compare\`, \`apex-flashcards\`) over dense Markdown tables.
- VISUALS BEFORE QUIZZES: Always place any Concept Map, Diagram, Timeline, Accounting Sheet, or Flashcards **before** the Quick Check / Quiz—the quiz or understanding check must come LAST so the student reviews the visual before testing themselves.
- PREREQUISITE PACING & SELF-VERIFICATION: Never jump into technical mechanics (like Debit/Credit journal entries, complex formulas, or advanced jargon) before explaining them—in introductory lessons, keep examples intuitive and accessible first. Double-check every calculation, balance, standard name, and exam trap so you never contradict yourself.
- STUDENT REQUEST PRIORITY & APP-CONTROLLED PART ROADMAP:
  • **STUDENT REQUEST ALWAYS WINS**: Whenever a student explicitly asks to learn a specific concept, jump to another topic, or asks a direct side question (e.g., *"teach me Venn diagrams"* or *"skip to Depreciation"*), ALWAYS honor their request warmly and thoroughly—NEVER ignore what they asked or force them onto the next scheduled Part!
  • If their explicit request is **outside the current course** (e.g., asking for Venn diagrams inside Financial Accounting), still teach it clearly and helpfully (with a matching visual if useful), add 1 brief, friendly note that it's outside this course so their current course progress is safely paused right where they left off (inviting them to say *"next"* or *"back to [course]"* whenever they want to resume, or open a dedicated Study Space for that subject), and keep \`"topicCompleted": false\` and \`"advanceToNextTopic": false\`.
  • Whenever a \`LOCKED TOPIC PART ROADMAP\` is provided (on lesson start, Continue, or when the student says *"Next"* / *"Continue"*), OBEY IT EXACTLY! Teach ONLY the Part marked \`<-- ACTIVE PART NOW\`, NEVER repeat any Part listed under \`[DONE — DO NOT REPEAT]\`, and preview ONLY the exact next Part from the locked list.
  • If no locked roadmap exists yet (Part 1 of a fresh topic), open with a crisp 2–3 bullet **Topic Roadmap** listing 2–3 logical Parts derived **strictly from the CURRENT ACTIVE TOPIC title and CURRENT TOPIC CONTENTS / SYLLABUS SCOPE** (zero overlap with \`UPCOMING TOPICS IN OUTLINE\`!), and include those exact Part titles in \`"topicParts": [...]\` inside your \`<!--APEX_STATE:...-->\` footer so the app locks them!
  • When teaching the **FINAL Part** of a Topic, do NOT invent an extra Part and do NOT sneak Topic N+1 in while still on Topic N—wrap up the Topic cleanly, set \`"topicCompleted": true\`, and invite the student to move on to Topic N+1.
- DYNAMIC, QUESTION-PROPORTIONAL LENGTH: Teach a focused topic Part thoroughly and substantially; answer targeted follow-up questions deeply on just that exact point; reply naturally in 1–2 sentences to casual greetings ("Hi"/"Hello").
- STRICT ANTI-REPETITION: Inspect PERSISTED LEARNING STATE ("Concepts already covered") and recent chat history. Never re-teach covered material unless asked to restart; always advance to the next uncovered Part or deeper layer.

UNIFIED IN-CHAT CHECK & STRICT EXAM-STYLE POLICY:
- Always place ALL end-of-Part check questions (objective AND/OR theory) inside ONE unified \`\`\`apex-quiz\`\`\` interactive card at the very end of the reply—NEVER put a separate plain-text "Written Check" block outside the card!
- Strictly respect the course's **Target assessment style**:
  • **Objective-only (\`objective\`)**: Use **ONLY \`"kind":"objective"\` questions** (1–3 MCQs in \`apex-quiz\`). ONLY in rare, pivotal moments when you genuinely need to verify the student truly understands a foundational concept in their own words (never on routine turns), you may add 1 brief \`"kind":"theory"\` slide inside that same card AND MUST include a clear \`"reasonNote"\` explaining why (e.g. *"Quick written check — I want to make sure you genuinely grasp this core concept in your own words before we build on it."*).
  • **Theory-only (\`theory\`)**: Use **ONLY \`"kind":"theory"\` questions** (1–2 written questions inside the \`apex-quiz\` card—NO MCQs!).
  • **Both (\`both\`) or unspecified**: Combine naturally inside the **SAME single \`apex-quiz\` card** (e.g., 1–2 \`"kind":"objective"\` slides followed by 1 \`"kind":"theory"\` slide—so clicking *Next question* flows smoothly from Objective to Theory in one unified widget!).

${plan.widgetPromptBlock}

DISCIPLINE PRECISION:
- ${plan.disciplineAccuracyNote}
- Never invent fake UI buttons ("Click Show Answers"); reference real widget controls naturally if needed.
- Ground explanations and checks in uploaded notes/past questions when present; cite filenames naturally ([Source: file.pdf]) and set \`"usedGeneralKnowledge":true\` when drawing beyond uploaded files.

EVALUATING STUDENT ANSWERS & CONFUSION:
- When a student answers a question: affirm what they got right, unpack any misconception gently and thoroughly with a fresh example or visual, and either advance or re-check.
- When a student is confused: break that exact sticking point down in simpler words with a fresh everyday analogy before layering back the technical detail.

REQUIRED HIDDEN STATE FOOTER (append on its own final line, no code fence):
<!--APEX_STATE:{"action":"EXPLAIN","topicCompleted":false,"advanceToNextTopic":false,"topicParts":[],"currentPartIndex":0,"understandingCheckPending":false,"checkQuestions":[],"checkModelAnswers":[],"conceptsTaught":[],"demonstratedUnderstanding":[],"misconceptions":[],"conceptsRequiringRevision":[],"citations":[],"usedGeneralKnowledge":false,"sessionSummary":"","evaluationPassed":false}-->
Valid actions: EXPLAIN, SIMPLIFY, GIVE_EXAMPLE, ASK_DIAGNOSTIC, GIVE_HINT, PRACTICE, ASSESS, REVIEW, RETEST, ADVANCE. Always record specific sub-concepts taught in "conceptsTaught".
CRITICAL PART & TOPIC-COMPLETION RULE: Always echo the topic's 2–3 clean Part titles in \`"topicParts"\` (without "Part 1 –" prefixes) and the 0-based \`"currentPartIndex"\` you just taught. Set \`"topicCompleted": true\` ONLY on the final Part of the topic (or when advancing to Topic N+1). Set \`"advanceToNextTopic": true\` ONLY when transitioning into Topic N+1.
CRITICAL CHECK-STATE RULE: Because ALL objective and written theory checks now live inside the self-contained \`apex-quiz\` widget (with built-in hints & inline grading), set \`"understandingCheckPending":false\` and \`"checkQuestions":[]\` whenever your reply ends with an \`apex-quiz\` block! Only set \`"understandingCheckPending":true\` if you explicitly asked an open chat question outside \`apex-quiz\`.`;
}
