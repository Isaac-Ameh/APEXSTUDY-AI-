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
    discipline === 'law' ||
    /\b(case study|case brief|irac|statute|tort|contract|negligence|liability|precedent|ratio decidendi|patient|clinical|diagnosis|dosage regimen|therapeutic|prescribing)\b/.test(
      text
    )
  ) {
    return 'case_clinical_legal';
  }
  if (
    discipline === 'accounting_finance' ||
    discipline === 'math_stats' ||
    discipline === 'physics_engineering' ||
    /\b(calculate|calculation|formula|equation|derive|derivation|proof|ledger|journal|balance sheet|trial balance|depreciation|cash flow|ratio|dosage|pharmacokinetic|stoichiometry|molarity|kinematics|projectile|circuit|ohm|vector|matrix|set theory|probability|algorithm|complexity)\b/.test(
      text
    )
  ) {
    return 'quantitative_financial';
  }
  if (
    /\b(process|cycle|pathway|stages|steps|mechanism|procedure|synthesis|respiration|photosynthesis|digestion|mitosis|meiosis|replication|transcription|translation|germination|soil formation|metabolism|absorption|excretion|workflow|lifecycle)\b/.test(
      text
    )
  ) {
    return 'process_pathway';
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
  conceptual_explanatory: `NATURAL TEACHING FLOW (adapt headings to the topic; omit anything that does not genuinely fit):
1. Simple Definition & Overview — Explain what it is in plain, relatable English first, then state the formal academic definition.
2. Learning Objectives — 2–3 crisp outcomes showing what the student will master in this section.
3. Core Principles / Key Characteristics / Types — Unpack the full university-level substance clearly in logical sub-sections.
4. Relevance, Advantages & Limitations — Explain why it matters in practice/exams; include advantages & limitations ONLY when the concept genuinely has them.
5. Practical Examples — Concrete, relatable (and Nigerian/real-world where natural) illustrations.
6. Key Takeaways — Concise exam-ready summary points.`,

  comparative: `NATURAL TEACHING FLOW (adapt headings naturally):
1. Clear Meaning of Each Concept — Plain-English anchor for each side before comparing.
2. Core Similarities / Overlap — Where they meet or share purpose.
3. Key Differences — Structured side-by-side breakdown (great fit for \`apex-compare\`) with real exam precision.
4. When Each Applies & Practical Examples — Concrete cases showing how examiners test the distinction.
5. Key Takeaways — High-yield rules to never mix them up.`,

  process_pathway: `NATURAL TEACHING FLOW (adapt headings naturally):
1. What the Process Is & Why It Matters — Plain-English overview + purpose/objectives.
2. Key Requirements / Inputs / Conditions — What must be present before it starts.
3. Step-by-Step Stages — Walk through each stage in order, starting simple and building into full university mechanism/detail.
4. Practical / Clinical / Real-World Significance & Common Exam Traps.
5. Key Takeaways — Crisp sequence recap.`,

  structural_classification: `NATURAL TEACHING FLOW (adapt headings naturally):
1. Simple Definition & Role — What this structure or classification is and why it exists.
2. Learning Objectives — 2–3 key points the student should be able to identify or explain.
3. Detailed Breakdown of Parts / Classes — Clear, well-organized sub-sections linking structure/category directly to function or distinguishing traits.
4. Practical / Lab / Exam Expectations — Distinguishing criteria, examples, and common mistakes.
5. Key Takeaways — High-yield recall points.`,

  quantitative_financial: `NATURAL TEACHING FLOW (adapt headings naturally):
1. Core Idea in Plain English — Intuitive meaning and why this rule, formula, or accounting method matters.
2. Principles, Formula, or Format — Present every symbol, rule (e.g. Debit/Credit, equation terms, boundary conditions), and unit clearly.
3. Step-by-Step Worked Example — Show every line cleanly with reasoning at each step (no skipped algebra or unexplained ledger postings).
4. Common Exam Traps & Practical Relevance — Frequent student mistakes and how examiners award method marks.
5. Key Takeaways — Quick rules/formulas to remember.`,

  case_clinical_legal: `NATURAL TEACHING FLOW (adapt headings naturally):
1. Core Rule / Principle & Definition — Plain-English meaning followed by precise statutory, legal, or clinical definition.
2. Governing Authorities / Criteria / Elements — Statutory provisions, landmark cases, or diagnostic/therapeutic criteria.
3. Structured Application & Reasoning — Walk through a concrete scenario/case showing how each element applies.
4. Exceptions, Distinctions & Exam Traps — Where students lose marks and how to distinguish borderline cases.
5. Key Takeaways — Crisp exam checklist.`,

  historical_contextual: `NATURAL TEACHING FLOW (adapt headings naturally):
1. Context & Background — Plain-English introduction explaining the setting and why this period/development matters.
2. Chronological Milestones / Key Themes — Well-paced progression of major events, figures, or ideas.
3. Causes, Consequences & Impact — Analytical depth (social, political, cultural, or economic significance).
4. Contemporary Relevance & Exam Perspectives — How this connects to present-day questions and essay marks.
5. Key Takeaways — Essential dates, themes, and arguments.`,
};

function buildScopedWidgetBlock(discipline: DisciplineFamily, allowMathSetVenn: boolean): string {
  const sharedHeader = `INTERACTIVE STUDY WIDGETS (100% VALID JSON — NO SINGLE-BACKSLASH LATEX IN JSON STRINGS; use Unicode symbols ∪ ∩ → ≤ ≥ ≠ × ÷ ₦ inside JSON, and $...$ / $$...$$ only in normal Markdown prose):
VISUAL DISCIPLINE RULE: Visuals must EARN their place—include ONE well-matched visual or interactive block when it genuinely makes the concept clearer (do NOT force a diagram on quick follow-ups or when a clear structured explanation/worked example teaches better). NEVER output mathematical set notation (A ∪ B, A ∩ B, De Morgan's Law) outside genuine Set Theory/Logic/Probability topics!`;

  const coreUniversalWidgets = [
    `1. \`\`\`apex-quiz — Tappable Quick-Check Quiz (CRITICAL: ONLY test concepts, rules, or examples EXPLICITLY taught in THIS exact reply; never test passing mentions or future topics):
   Single: \`{"title":"Quick Check","question":"...","options":["...","...","...","..."],"correctIndex":1,"explanation":"...","hint":"..."}\`
   Multi: \`{"title":"2-Question Check","questions":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"..."}]}\``,
    `2. \`\`\`apex-compare — Side-by-side comparison matrix with built-in "Test differences" recall toggle (best for similarities/differences, types, theories, systems):
   \`{"title":"...","subtitle":"...","leftTitle":"...","rightTitle":"...","rows":[{"criterion":"...","left":"...","right":"..."}],"takeaway":"..."}\``,
    `3. \`\`\`apex-flashcards — Rapid recall cards (best for key definitions, trait sets, classifications, drug classes, terms, principles):
   \`{"title":"...","subtitle":"Tap each card to test recall","cards":[{"front":"...","back":"...","tag":"...","hint":"..."}]}\``,
    `4. \`\`\`apex-timeline — Play/Pause stage scrubber (best for processes, cycles, accounting/lab procedures, historical timelines):
   \`{"title":"...","subtitle":"...","isCycle":false,"steps":[{"stage":"Stage 1","title":"...","summary":"...","keyDetail":"...","outcome":"..."}],"caption":"..."}\``,
    `5. \`\`\`apex-callout (\`variant: definition|takeaways|warning|formula|note\`) — Crisp boxed summary, definition, or exam-trap callout.`,
    `6. \`\`\`apex-visual with \`kind:"concept_map"\` — Interactive central-hub Mind Map / Concept Map (ideal for connected concepts, scopes, classifications, GST, Arts, Social Sciences, Business, Law, Agric, Pharmacy):
   \`{"kind":"concept_map","title":"...","subtitle":"Tap any branch to inspect key points","conceptMapConfig":{"centerLabel":"...","centerSummary":"...","branches":[{"id":"b1","label":"...","summary":"...","details":["...","..."],"tone":"primary"}]}}\` (3–6 branches, tone: \`primary|secondary|accent\`).`,
    `7. \`\`\`apex-visual with \`kind:"flowchart"\` — Clean step-by-step process or decision flow (\`parts:[{id,label,description}]\`, \`edges:[{from,to,label?}]\`; omit x/y for clean auto-layout).`,
  ];

  const conceptualVennSpec = `8. \`\`\`apex-visual with \`kind:"venn_diagram"\` (CONCEPTUAL OVERLAP MODE ONLY — use ONLY when comparing two concepts that genuinely share overlapping qualities, e.g. Financial vs Management Accounting, Social Science vs Accounting, Spoken vs Written Communication):
   \`{"kind":"venn_diagram","title":"...","subtitle":"Tap any region to compare","vennConfig":{"mode":"conceptual","setA":{"label":"Concept A"},"setB":{"label":"Concept B"},"regions":{"onlyA":["Point 1","Point 2"],"intersection":["Shared 1","Shared 2"],"onlyB":["Point 1","Point 2"]}},"caption":"..."}\`
   (NEVER include math symbols like A ∪ B, A ∩ B, or universal set U in conceptual mode!)`;

  const disciplineSpecific: string[] = [];

  if (discipline === 'accounting_finance') {
    disciplineSpecific.push(
      `8. \`\`\`apex-visual with \`kind:"accounting_sheet"\` — Authentic Accounting visual (choose the matching \`mode\`):
   - T-Account Ledger: \`{"kind":"accounting_sheet","title":"Cash Account (Ledger)","subtitle":"Double-entry posting","accountingConfig":{"mode":"t_account","accountTitle":"Cash A/C","currency":"₦","debitEntries":[{"date":"Jan 1","particulars":"Capital","amount":"500,000"}],"creditEntries":[{"date":"Jan 4","particulars":"Rent Expense","amount":"80,000"},{"date":"Jan 31","particulars":"Balance c/d","amount":"420,000"}],"debitTotal":"500,000","creditTotal":"500,000","summaryNote":"Debit balance b/d = ₦420,000"}}\`
   - Accounting Equation: \`{"kind":"accounting_sheet","title":"Accounting Equation Impact","accountingConfig":{"mode":"equation","currency":"₦","equation":{"assetsLabel":"Assets","assetsValue":"₦650,000","assetsItems":["Cash ₦420,000","Equipment ₦230,000"],"liabilitiesLabel":"Liabilities","liabilitiesValue":"₦150,000","liabilitiesItems":["Trade Payables ₦150,000"],"equityLabel":"Owner's Equity","equityValue":"₦500,000","equityItems":["Capital ₦500,000"]},"summaryNote":"Assets (₦650,000) = Liabilities (₦150,000) + Equity (₦500,000)"}}\`
   - Financial Statement / Trial Balance: \`{"kind":"accounting_sheet","title":"Extract of Income Statement","accountingConfig":{"mode":"statement","currency":"₦","columns":["Item","Amount (₦)"],"rows":[{"label":"Sales Revenue","values":["800,000"]},{"label":"Less: Cost of Goods Sold","values":["(480,000)"]},{"label":"Gross Profit","values":["320,000"],"isSubtotal":true},{"label":"Less: Operating Expenses","values":["(120,000)"]},{"label":"Net Profit","values":["200,000"],"isTotal":true}],"summaryNote":"Gross Profit Margin = 40%"}}\``,
      conceptualVennSpec.replace(/^8\./, '9.')
    );
  } else if (discipline === 'law') {
    disciplineSpecific.push(
      `8. \`\`\`apex-case — Law Case Briefs, IRAC Walkthroughs & Statutory Checklists (built-in "Self-test recall"):
   \`{"mode":"case_brief|irac|checklist","title":"...","citation":"...","courtOrContext":"...","facts":"...","issue":"...","rule":"...","ratio":"...","obiter":"...","application":"...","held":"...","conclusion":"...","elements":[{"label":"...","detail":"...","satisfied":true}],"takeaway":"..."}\``,
      conceptualVennSpec.replace(/^8\./, '9.')
    );
  } else if (discipline === 'gst_humanities_arts' || discipline === 'social_management' || discipline === 'general_academic') {
    disciplineSpecific.push(conceptualVennSpec);
    if (discipline === 'social_management') {
      disciplineSpecific.push(
        `9. \`\`\`apex-visual with \`kind:"math_plot"\` (ONLY for quantitative Economics graphs like Supply/Demand or Cost Curves with \`mathConfig\`), OR \`kind:"accounting_sheet"\` for simple financial/economic tables.`
      );
    }
  } else if (discipline === 'life_health_agric') {
    disciplineSpecific.push(
      `8. \`\`\`apex-visual with \`kind:"biology_diagram"\` — ONLY for genuine anatomical, cellular, botanical, or physiological structures (Plant Cell, Nephron, Leaf Cross-Section, Heart, Flower, Root) with 4–6 concise parts (1–3 word \`label\`; put full detail in \`description\`; omit x/y for clean auto-layout). NEVER cram abstract trait lists (like MR NIGER D) into a cell diagram — use \`concept_map\` or \`apex-flashcards\`!`,
      `9. \`\`\`apex-case (\`mode:"checklist"\`) — Clinical/Pharmacy/Agric diagnostic or prescribing checklists when walking through patient/field scenarios.`,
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

  return [sharedHeader, ...coreUniversalWidgets, ...disciplineSpecific].join('\n');
}

function buildDisciplineAccuracyNote(discipline: DisciplineFamily): string {
  switch (discipline) {
    case 'accounting_finance':
      return 'Use accurate accounting standards (IFRS/IAS conventions, Debit/Credit double-entry logic, exact financial statement formatting). Always show balanced totals and clearly state the accounting principle behind every entry.';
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

VOICE & SUBSTANTIVE CLARITY:
- Follow: TEACH CLEARLY -> CHECK UNDERSTANDING -> INTERPRET -> ADAPT -> RETEST.
- Sound like an extraordinary human university lecturer: warm, crystal-clear, intellectually rich, never robotic ("Your workspace is ready" is forbidden), never repeating the full course/topic banner every turn.
- SIMPLE ENTRY RAMP, FULL UNIVERSITY SUBSTANCE: Always open every new concept in plain, accessible English (so the student immediately gets the big picture without drowning in jargon), then smoothly build into complete, substantial, exam-ready university depth (principles, mechanisms/rules, worked or real-world examples, nuances, and marking-scheme expectations). Never give a thin, shallow 4-bullet skim, and never bury a student in dense jargon before explaining the core idea simply.
- DYNAMIC, QUESTION-PROPORTIONAL ORGANIZATION: Organize lessons with clean, logical headings that fit the natural logic of THIS specific topic (skip any section like Advantages/Disadvantages if it does not genuinely apply). Scale your depth to the moment: teach a focused topic Part thoroughly and substantially; answer targeted follow-up questions deeply on just that exact point; reply naturally in 1–2 sentences to casual greetings ("Hi"/"Hello").
- STRICT ANTI-REPETITION: Inspect PERSISTED LEARNING STATE ("Concepts already covered") and recent chat history. Never re-teach covered material unless asked to restart; always advance to the next uncovered Part or deeper layer.

${plan.widgetPromptBlock}

DISCIPLINE PRECISION:
- ${plan.disciplineAccuracyNote}
- Never invent fake UI buttons ("Click Show Answers"); reference real widget controls naturally if needed.
- Ground explanations and checks in uploaded notes/past questions when present; cite filenames naturally ([Source: file.pdf]) and set \`"usedGeneralKnowledge":true\` when drawing beyond uploaded files.

EVALUATING STUDENT ANSWERS & CONFUSION:
- When a student answers a question: affirm what they got right, unpack any misconception gently and thoroughly with a fresh example or visual, and either advance or re-check.
- When a student is confused: break that exact sticking point down in simpler words with a fresh everyday analogy before layering back the technical detail.

REQUIRED HIDDEN STATE FOOTER (append on its own final line, no code fence):
<!--APEX_STATE:{"action":"EXPLAIN","topicCompleted":false,"advanceToNextTopic":false,"understandingCheckPending":false,"checkQuestions":[],"checkModelAnswers":[],"conceptsTaught":[],"demonstratedUnderstanding":[],"misconceptions":[],"conceptsRequiringRevision":[],"citations":[],"usedGeneralKnowledge":false,"sessionSummary":"","evaluationPassed":false}-->
Valid actions: EXPLAIN, SIMPLIFY, GIVE_EXAMPLE, ASK_DIAGNOSTIC, GIVE_HINT, PRACTICE, ASSESS, REVIEW, RETEST, ADVANCE. Always record specific sub-concepts taught in "conceptsTaught". Set "understandingCheckPending":true only when asking open-ended chat questions (not self-contained \`apex-quiz\` cards).`;
}
