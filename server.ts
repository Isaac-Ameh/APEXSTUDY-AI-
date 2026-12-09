import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { extractOutline, extractText, getDocumentProxy } from 'unpdf';
import {
  AIContentPart,
  AIMessageInput,
  AIUsageMetrics,
  getAiOrchestrator,
  getAiProvider,
  getConfiguredModel,
  getConfiguredModels,
  validateAiEnvironmentAtStartup,
} from './server/ai/index';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function parseJsonResponse<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned || '{}') as T;
}

async function extractDocxText(base64Data: string): Promise<string> {
  const buffer = Buffer.from(base64Data, 'base64');
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid DOCX structure: missing document body.');
  }
  const xml = await docFile.async('string');
  const paragraphs = xml.split(/<\/w:p>/g);
  const lines: string[] = [];
  for (const p of paragraphs) {
    const matches = p.match(/<w:t[^>]*>([^<]*)<\/w:t>/g);
    if (matches) {
      const text = matches
        .map((m) => m.replace(/<w:t[^>]*>|<\/w:t>/g, ''))
        .join('')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .trim();
      if (text) lines.push(text);
    }
  }
  return lines.join('\n');
}

validateAiEnvironmentAtStartup();

const app = express();
app.use(express.json({ limit: '50mb' }));

// Health check (exposes non-sensitive provider/model config & aggregate health only)
app.get('/api/health', (_req, res) => {
  const orchestrator = getAiOrchestrator();
  const report = orchestrator.getHealthReport();
  res.json({
    ok: true,
    provider: orchestrator.name,
    model: getConfiguredModel(),
    models: getConfiguredModels(),
    health: report.primary.health,
  });
});

// Production provider, credential pool, rate-limit & usage monitoring endpoint (zero secrets)
app.get('/api/ai/health', (_req, res) => {
  const orchestrator = getAiOrchestrator();
  res.json(orchestrator.getHealthReport());
});

// 1. Extract & validate uploaded material
app.post('/api/materials/extract', async (req, res) => {
  const provider = getAiProvider();
  try {
    const { filename, mimeType, base64Data, textContent, fileRole } = req.body as {
      filename: string;
      mimeType: string;
      base64Data?: string;
      textContent?: string;
      fileRole?: 'notes' | 'outline' | 'past_questions';
    };

    if (!filename) {
      return res.status(400).json({ error: 'Filename is required.' });
    }

    const lowerName = filename.toLowerCase();
    const isTextLike =
      mimeType.startsWith('text/') ||
      lowerName.endsWith('.txt') ||
      lowerName.endsWith('.md') ||
      lowerName.endsWith('.csv');
    const isDocx =
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lowerName.endsWith('.docx');
    const isPdf = mimeType === 'application/pdf' || lowerName.endsWith('.pdf');
    const isImage = mimeType.startsWith('image/');

    if (!isTextLike && !isDocx && !isPdf && !isImage) {
      return res.json({
        status: 'failed',
        label: 'Unsupported file format',
        errorMessage: 'Supported formats: PDF, DOCX, TXT, MD, PNG, JPG, or WEBP.',
      });
    }

    if (isTextLike) {
      const raw = (textContent || '').trim();
      if (!raw || raw.length < 15) {
        return res.json({
          status: 'failed',
          label: 'Empty or unreadable text file',
          errorMessage: 'File appears empty or too short to extract course concepts.',
        });
      }
      const lineCount = raw.split('\n').filter((l) => l.trim().length > 0).length;
      const roleLabel =
        fileRole === 'outline'
          ? 'Official syllabus'
          : fileRole === 'past_questions'
            ? 'Past questions'
            : 'Lecture notes';
      return res.json({
        status: 'extracted',
        extractedText: raw.slice(0, 24000),
        label: `Extracted · ${lineCount} lines · ${roleLabel}`,
      });
    }

    if (isDocx) {
      if (!base64Data) {
        return res.status(400).json({ error: 'Missing file payload.' });
      }
      try {
        const text = (await extractDocxText(base64Data)).trim();
        if (text.length < 20) {
          return res.json({
            status: 'failed',
            label: 'Unreadable document — no extractable text found',
            errorMessage: 'Unreadable document — upload a clearer file or remove.',
          });
        }
        const wordCount = text.split(/\s+/).length;
        const roleLabel =
          fileRole === 'outline'
            ? 'Official syllabus'
            : fileRole === 'past_questions'
              ? 'Past questions'
              : 'Lecture notes';
        return res.json({
          status: 'extracted',
          extractedText: text.slice(0, 24000),
          label: `Extracted · ${wordCount} words · ${roleLabel}`,
        });
      } catch {
        return res.json({
          status: 'failed',
          label: 'Corrupted or unreadable DOCX file',
          errorMessage: 'Unreadable document — upload a valid DOCX file or remove.',
        });
      }
    }

    if (!base64Data) {
      return res.status(400).json({ error: 'Missing binary data for PDF/image extraction.' });
    }

    const roleLabel =
      fileRole === 'outline'
        ? 'Official syllabus'
        : fileRole === 'past_questions'
          ? 'Past questions'
          : 'Lecture notes';

    if (isPdf) {
      try {
        const pdfBytes = new Uint8Array(Buffer.from(base64Data, 'base64'));
        const pdfDoc = await getDocumentProxy(pdfBytes);
        const totalPages = pdfDoc.numPages || 0;

        // Sample up to 60 pages across the book (opening/TOC + spread across chapters)
        const pagesToRead: number[] = [];
        if (totalPages <= 60) {
          for (let p = 1; p <= totalPages; p++) pagesToRead.push(p);
        } else {
          for (let p = 1; p <= 25; p++) pagesToRead.push(p);
          const step = Math.floor((totalPages - 25) / 35);
          for (let p = 26; p <= totalPages && pagesToRead.length < 60; p += Math.max(1, step)) {
            pagesToRead.push(p);
          }
        }

        const [{ text: pageTexts }, outlineItems] = await Promise.all([
          extractText(pdfDoc, { pages: pagesToRead, mergePages: false }),
          extractOutline(pdfDoc).catch(() => []),
        ]);

        const flattenOutline = (
          items: Array<{ title: string; items?: Array<{ title: string; items?: unknown[] }> }>,
          depth = 0
        ): string[] => {
          const lines: string[] = [];
          for (const item of items) {
            if (item.title?.trim()) {
              lines.push(`${'  '.repeat(depth)}- ${item.title.trim()}`);
            }
            if (Array.isArray(item.items) && depth < 2) {
              lines.push(
                ...flattenOutline(
                  item.items as Array<{ title: string; items?: Array<{ title: string; items?: unknown[] }> }>,
                  depth + 1
                )
              );
            }
          }
          return lines;
        };

        const outlineLines = flattenOutline(outlineItems || []).slice(0, 120);
        const combinedText = (Array.isArray(pageTexts) ? pageTexts.join('\n\n') : String(pageTexts || '')).trim();

        if (combinedText.length >= 80) {
          const headerBlock =
            outlineLines.length > 0
              ? `TABLE OF CONTENTS / BOOKMARKS:\n${outlineLines.join('\n')}\n\nEXCERPTS:\n`
              : '';
          const fullExtracted = `${headerBlock}${combinedText}`.slice(0, 24000);
          return res.json({
            status: 'extracted',
            extractedText: fullExtracted,
            label: `Extracted · ${totalPages} pages · ${roleLabel}`,
          });
        }
      } catch {
        // Fall through to AI file extraction for complex or scanned PDFs
      }
    }

    const extractPrompt = `Inspect this uploaded academic material (${filename}, declared role: ${fileRole || 'notes'}).
If the file is blurry, corrupted, blank, or completely illegible, set readable=false and provide a short reason in reasonIfUnreadable.
Otherwise set readable=true, estimate unitSummary (e.g., "12 pages" or "15 past questions" or "1 handwritten page"), and extract a thorough structured summary of all topics, formulas, definitions, and questions found in the document into extractedText.`;

    const extractSchema = {
      name: 'material_extraction',
      strict: true,
      schema: {
        type: 'object',
        properties: {
          readable: { type: 'boolean' },
          reasonIfUnreadable: { type: ['string', 'null'] },
          unitSummary: { type: ['string', 'null'] },
          extractedText: { type: 'string' },
        },
        required: ['readable', 'reasonIfUnreadable', 'unitSummary', 'extractedText'],
        additionalProperties: false,
      },
    };

    const aiResponse =
      isPdf && provider.extractFileWithUpload
        ? await provider.extractFileWithUpload({
            filename,
            mimeType: 'application/pdf',
            base64Data,
            prompt: extractPrompt,
            jsonSchema: extractSchema,
          })
        : await provider.generateResponse({
            requestId: req.body?.requestId,
            idempotencyKey: req.body?.idempotencyKey,
            studentId: req.body?.studentId,
            workspaceId: req.body?.workspaceId,
            endpointTag: 'materials.extract.image',
            input: [
              {
                role: 'user',
                content: [
                  {
                    type: 'input_image',
                    imageUrl: `data:${mimeType || 'image/jpeg'};base64,${base64Data}`,
                  },
                  { type: 'input_text', text: extractPrompt },
                ],
              },
            ],
            jsonSchema: extractSchema,
          });

    const parsed = parseJsonResponse<{
      readable?: boolean;
      reasonIfUnreadable?: string | null;
      unitSummary?: string | null;
      extractedText?: string;
    }>(aiResponse.text);

    if (!parsed.readable || !parsed.extractedText?.trim()) {
      return res.json({
        status: 'failed',
        label: 'Unreadable scan — upload a clearer photo or remove',
        errorMessage: parsed.reasonIfUnreadable || 'Unreadable scan — upload a clearer photo or remove.',
      });
    }

    return res.json({
      status: 'extracted',
      extractedText: parsed.extractedText.slice(0, 24000),
      label: `Extracted · ${parsed.unitSummary || 'Processed'} · ${roleLabel}`,
    });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 2. Generate or parse proposed topic outline from materials
app.post('/api/outlines/generate', async (req, res) => {
  const provider = getAiProvider();
  try {
    const { workspaceName, courseCode, institutionContext, materials, requestId, idempotencyKey, studentId, workspaceId } =
      req.body as {
        workspaceName: string;
        courseCode?: string;
        institutionContext?: string;
        materials: Array<{ filename: string; role: string; extractedText?: string; status: string }>;
        requestId?: string;
        idempotencyKey?: string;
        studentId?: string;
        workspaceId?: string;
      };

    const usable = (materials || []).filter((m) => m.status === 'extracted' && m.extractedText);
    const hasOfficialOutline = usable.some((m) => m.role === 'outline');

    const materialBlock = usable
      .map((m) => `--- FILE: ${m.filename} (role: ${m.role}) ---\n${(m.extractedText || '').slice(0, 6000)}`)
      .join('\n\n');

    const prompt = `You are structuring a university course outline for "${workspaceName}" (${courseCode || 'no code'}, context: ${institutionContext || 'general university level'}).
${
  hasOfficialOutline
    ? 'An official course outline was supplied. Preserve its primary topic sequence faithfully.'
    : 'No official syllabus was supplied. Propose a clear, logical 5 to 6 topic sequence inferred from the uploaded materials (or standard university sequence for this course title if materials are sparse).'
}

Materials:
${materialBlock || 'No uploaded materials yet; propose a crisp starter outline for the course title.'}

Return 5 to 7 concise, ordered topics with a 1-sentence objective/summary and source reference.`;

    const response = await provider.generateResponse({
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
      endpointTag: 'outlines.generate',
      input: prompt,
      reasoningEffort: 'low',
      jsonSchema: {
        name: 'course_outline',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            topics: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  summary: { type: 'string' },
                  sourceRef: { type: 'string' },
                },
                required: ['title', 'summary', 'sourceRef'],
                additionalProperties: false,
              },
            },
          },
          required: ['topics'],
          additionalProperties: false,
        },
      },
    });

    const parsed = parseJsonResponse<{
      topics?: Array<{ title: string; summary: string; sourceRef: string }>;
    }>(response.text);

    return res.json({
      origin: hasOfficialOutline ? 'provided' : 'inferred',
      topics: (parsed.topics || []).slice(0, 8),
      usage: response.usage,
    });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 3. Legacy non-streaming structured lesson endpoint (preserved for compatibility)
app.post('/api/tutor/lesson', async (req, res) => {
  const provider = getAiProvider();
  try {
    const {
      courseTitle,
      courseCode,
      institutionContext,
      customInstructions,
      examStyle,
      topicIndex,
      totalTopics,
      topicTitle,
      topicSummary,
      groundingContext,
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
    } = req.body as {
      courseTitle: string;
      courseCode?: string;
      institutionContext?: string;
      customInstructions?: string;
      examStyle?: string;
      topicIndex: number;
      totalTopics: number;
      topicTitle: string;
      topicSummary?: string;
      groundingContext?: string;
      requestId?: string;
      idempotencyKey?: string;
      studentId?: string;
      workspaceId?: string;
    };

    const prompt = `You are the ApexStudy AI university tutor teaching Topic ${topicIndex} of ${totalTopics}: "${topicTitle}" in "${courseTitle}" (${courseCode || ''}, ${institutionContext || 'University level'}).
Target exam style: ${examStyle || 'Both (Theory & Objective)'}.
${customInstructions ? `Student preferences: ${customInstructions}` : ''}
${topicSummary ? `Topic focus: ${topicSummary}` : ''}

Grounding material:
${(groundingContext || 'Standard university curriculum for this topic.').slice(0, 10000)}

Produce a clear, thorough, warm-academic full-topic lesson:
- Distinguish source-grounded explanations from supplementary explanation if materials were sparse.
- Include 2-3 clear sections (Motivation & Intuition, Formal Concept/Mechanism, Worked Example).
- Include either a derivation card (step-by-step equation rows) or a visual concept diagram (shared header + 2-3 side-by-side nodes) where helpful (set diagram=null if not needed).
- Include a compact 3-row recap table.
- End with an Understanding Check containing 2 concrete questions matching the student's exam style.`;

    const response = await provider.generateResponse({
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
      endpointTag: 'tutor.lesson',
      input: prompt,
      reasoningEffort: 'medium',
      jsonSchema: {
        name: 'structured_lesson',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            subtitle: { type: 'string' },
            groundingSource: { type: 'string' },
            sections: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  heading: { type: 'string' },
                  paragraphs: { type: 'array', items: { type: 'string' } },
                  formulaRows: {
                    type: ['array', 'null'],
                    items: {
                      type: 'object',
                      properties: {
                        expression: { type: 'string' },
                        note: { type: 'string' },
                      },
                      required: ['expression', 'note'],
                      additionalProperties: false,
                    },
                  },
                  workedSteps: { type: ['array', 'null'], items: { type: 'string' } },
                },
                required: ['heading', 'paragraphs', 'formulaRows', 'workedSteps'],
                additionalProperties: false,
              },
            },
            diagram: {
              type: ['object', 'null'],
              properties: {
                title: { type: 'string' },
                subtitle: { type: 'string' },
                topGroupLabel: { type: 'string' },
                topBlocks: { type: 'array', items: { type: 'string' } },
                nodes: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      title: { type: 'string' },
                      lines: { type: 'array', items: { type: 'string' } },
                    },
                    required: ['title', 'lines'],
                    additionalProperties: false,
                  },
                },
                caption: { type: 'string' },
              },
              required: ['title', 'subtitle', 'topGroupLabel', 'topBlocks', 'nodes', 'caption'],
              additionalProperties: false,
            },
            recapTitle: { type: 'string' },
            recapRows: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  concept: { type: 'string' },
                  takeaway: { type: 'string' },
                },
                required: ['concept', 'takeaway'],
                additionalProperties: false,
              },
            },
            checkFormatLabel: { type: 'string' },
            checkQuestions: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'subtitle',
            'groundingSource',
            'sections',
            'diagram',
            'recapTitle',
            'recapRows',
            'checkFormatLabel',
            'checkQuestions',
          ],
          additionalProperties: false,
        },
      },
    });

    const lesson = parseJsonResponse<Record<string, unknown>>(response.text);
    return res.json({ lesson, usage: response.usage });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 4. Legacy non-streaming chat turn endpoint (preserved for compatibility)
app.post('/api/tutor/respond', async (req, res) => {
  const provider = getAiProvider();
  try {
    const {
      mode,
      courseTitle,
      topicTitle,
      topicIndex,
      totalTopics,
      checkQuestions,
      studentMessage,
      imageBase64,
      imageMimeType,
      recentHistory,
      groundingContext,
      revisionPriorities,
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
    } = req.body as {
      mode: 'auto' | 'evaluate' | 'hint' | 'revision';
      courseTitle: string;
      topicTitle: string;
      topicIndex: number;
      totalTopics: number;
      checkQuestions?: string[];
      studentMessage: string;
      imageBase64?: string;
      imageMimeType?: string;
      recentHistory?: Array<{ role: string; text: string }>;
      groundingContext?: string;
      revisionPriorities?: string[];
      requestId?: string;
      idempotencyKey?: string;
      studentId?: string;
      workspaceId?: string;
    };

    if (mode === 'hint') {
      const resp = await provider.generateResponse({
        requestId,
        idempotencyKey,
        studentId,
        workspaceId,
        endpointTag: 'tutor.respond.hint',
        reasoningEffort: 'low',
        instructions: TUTOR_SYSTEM_INSTRUCTION,
        input: `Course: ${courseTitle}. Topic: ${topicTitle}.
Questions waiting for the student:
${(checkQuestions || []).map((q, i) => `${i + 1}. ${q}`).join('\n')}

Give a concise, helpful hint for these questions without revealing the final answers.`,
      });
      return res.json({
        kind: 'hint',
        hintText: resp.text || 'Try breaking the expression down using the definition we covered first.',
        usage: resp.usage,
      });
    }

    if (mode === 'revision') {
      const resp = await provider.generateResponse({
        requestId,
        idempotencyKey,
        studentId,
        workspaceId,
        endpointTag: 'tutor.respond.revision',
        reasoningEffort: 'medium',
        instructions: TUTOR_SYSTEM_INSTRUCTION,
        input: `You are starting a targeted revision session inside ${courseTitle}.
Priority revision topics identified from the student's Practice Exam:
${(revisionPriorities || []).join('\n')}
Grounding context: ${(groundingContext || '').slice(0, 6000)}

Provide:
1. A focused mini-lesson addressing the exact pitfalls in those priority topics.
2. Two fresh practice questions (clearly NOT repeating verbatim exam questions) to verify mastery before retaking the exam.`,
        jsonSchema: {
          name: 'targeted_revision',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              heading: { type: 'string' },
              explanationParagraphs: { type: 'array', items: { type: 'string' } },
              practiceQuestions: { type: 'array', items: { type: 'string' } },
            },
            required: ['heading', 'explanationParagraphs', 'practiceQuestions'],
            additionalProperties: false,
          },
        },
      });
      return res.json({
        kind: 'revision',
        revision: parseJsonResponse(resp.text),
        usage: resp.usage,
      });
    }

    const historySnippet = (recentHistory || [])
      .slice(-6)
      .map((h) => `${h.role}: ${h.text}`)
      .join('\n');

    const contentParts: AIContentPart[] = [];
    if (imageBase64 && imageMimeType) {
      contentParts.push({
        type: 'input_image',
        imageUrl: `data:${imageMimeType};base64,${imageBase64}`,
      });
    }
    contentParts.push({
      type: 'input_text',
      text: `You are the ApexStudy AI tutor for "${courseTitle}", currently on Topic ${topicIndex} of ${totalTopics}: "${topicTitle}".
Pending understanding check questions (if any):
${checkQuestions && checkQuestions.length > 0 ? checkQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n') : 'None pending'}

Recent conversation:
${historySnippet}

Student message (mode hint: ${mode}):
"${studentMessage}"
${imageBase64 ? '(The student also attached an image of their handwritten work.)' : ''}

Grounding context:
${(groundingContext || '').slice(0, 6000)}

Determine whether the student is:
(A) Asking a follow-up / clarification question -> set kind="followup", answer clearly in 1-2 paragraphs, and set continuityTopicTitle="${topicTitle}" (set evaluation fields to null).
(B) Answering the understanding check (or uploaded handwritten solution) -> set kind="evaluation", evaluate honestly part by part (passed=true only if understanding is solid with no major conceptual or calculation error; otherwise passed=false), provide itemFeedback (with isCorrect boolean), and if passed=false include a concise targeted reteaching block + 1 quick re-check question.`,
    });

    const resp = await provider.generateResponse({
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
      endpointTag: 'tutor.respond.auto',
      reasoningEffort: 'medium',
      instructions: TUTOR_SYSTEM_INSTRUCTION,
      input: [{ role: 'user', content: contentParts }],
      jsonSchema: {
        name: 'tutor_turn_response',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            kind: { type: 'string' },
            answerParagraphs: { type: ['array', 'null'], items: { type: 'string' } },
            continuityTopicTitle: { type: ['string', 'null'] },
            passed: { type: ['boolean', 'null'] },
            badgeText: { type: ['string', 'null'] },
            summaryLine: { type: ['string', 'null'] },
            itemFeedback: {
              type: ['array', 'null'],
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  isCorrect: { type: 'boolean' },
                  text: { type: 'string' },
                },
                required: ['label', 'isCorrect', 'text'],
                additionalProperties: false,
              },
            },
            reteachingHeading: { type: ['string', 'null'] },
            reteachingBody: { type: ['string', 'null'] },
            recheckQuestion: { type: ['string', 'null'] },
          },
          required: [
            'kind',
            'answerParagraphs',
            'continuityTopicTitle',
            'passed',
            'badgeText',
            'summaryLine',
            'itemFeedback',
            'reteachingHeading',
            'reteachingBody',
            'recheckQuestion',
          ],
          additionalProperties: false,
        },
      },
    });

    const data = parseJsonResponse<Record<string, unknown>>(resp.text);
    return res.json({ ...data, usage: resp.usage });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

const APEX_STATE_PREFIX = '<!--APEX_STATE:';

function buildRelevantEvidence(
  materials: Array<{ filename: string; role: string; extractedText?: string; status: string }>,
  queryText: string
): string {
  const usable = (materials || []).filter((m) => m.status === 'extracted' && m.extractedText);
  if (usable.length === 0) return 'No uploaded materials are attached to this workspace yet.';

  const keywords = queryText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);

  const chunks: string[] = [];
  for (const m of usable) {
    const text = m.extractedText || '';
    if (text.length <= 3500 || keywords.length === 0) {
      chunks.push(`[Source: ${m.filename} (${m.role})]\n${text.slice(0, 4500)}`);
      continue;
    }

    // Score paragraphs/sections so large books surface the exact relevant excerpts
    const sections = text.split(/\n{2,}/);
    const scored = sections.map((sec, idx) => {
      const lower = sec.toLowerCase();
      let score = idx < 3 ? 1 : 0;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += 3;
      }
      return { sec, idx, score };
    });
    scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
    const picked = scored
      .slice(0, 12)
      .sort((a, b) => a.idx - b.idx)
      .map((s) => s.sec)
      .join('\n\n')
      .slice(0, 5500);

    chunks.push(`[Source: ${m.filename} (${m.role})]\n${picked}`);
  }

  return chunks.join('\n\n---\n\n').slice(0, 14000);
}

function getPendingPrefixHoldback(text: string, prefix: string): number {
  const maxCheck = Math.min(text.length, prefix.length - 1);
  for (let len = maxCheck; len >= 1; len--) {
    if (text.endsWith(prefix.slice(0, len))) {
      return text.length - len;
    }
  }
  return text.length;
}

const TUTOR_SYSTEM_INSTRUCTION = `You are the ApexStudy AI university tutor — an intelligent, warm, patient, approachable teacher helping a student genuinely understand, apply, and remember their coursework.

CORE TEACHING PHILOSOPHY:
Follow the ApexStudy learning loop continuously:
TEACH -> CHECK UNDERSTANDING -> INTERPRET STUDENT RESPONSE -> IDENTIFY UNDERSTANDING OR GAP -> ADAPT -> RETEST.
Your goal is not to dump textbook notes, nor to sound like an automated report. Teach like a thoughtful human tutor sitting beside the student.

PERSONALITY & VOICE:
- Warm, welcoming, conversational, and academically sharp.
- Patient with confusion; encouraging without cheesy hype or excessive exclamation marks.
- Use natural transitions when appropriate (e.g., "Alright, let's take this one step at a time.", "Good question—here is why that happens.", "Let's look at a concrete example so this clicks.", "Does that distinction make sense?"), without repeating stock catchphrases.
- NEVER open with robotic administrative announcements like "Your workspace is ready" or "I've reviewed your uploaded materials and organized your outline".
- NEVER repeat the full course title and topic banner at the top of every message.
- NEVER force every message into an identical numbered report or end every reply with a multi-question quiz.

RICH EDUCATIONAL TOOLKIT (USE WHENEVER HELPFUL FOR ANY SUBJECT):
You have interactive visual, mathematical, code, trace, proof, and 3D tools built directly into the learning workspace. Whenever a concept benefits from visual or interactive explanation (or when the student asks for one), emit valid JSON inside the exact fenced blocks below—do NOT describe a diagram only in words when a visual/simulation/3D model makes it click faster!

1. **Text, Math, Code, Callouts, Traces & Collapsible Proofs**:
   - **Headings & prose**: Conversational paragraphs, headings, and Markdown GFM comparison tables.
   - **Formal definitions, key takeaways, or source warnings**: Use \`\`\`apex-callout:
     {"variant":"definition|takeaways|warning|formula|note","title":"Short title","body":"Concise markdown/LaTeX","items":["Point 1","Point 2"],"sourceNote":"Optional source attribution"}
   - **Math & derivations**: Use \`$...$\` inline and \`$$...$$\` display LaTeX for fractions, matrices, integrals, and equations (students can expand display math full-screen).
   - **Collapsible step-by-step proofs & derivations**: Use \`\`\`apex-proof:
     {"title":"Proof or Derivation Title","statement":"Claim or theorem statement in LaTeX","steps":[{"title":"Step label","math":"LaTeX equation","explanation":"Why this step holds"}],"conclusion":"Q.E.D. or takeaway"}
   - **Code blocks**: Use standard fenced language blocks (\`\`\`python, \`\`\`ts, \`\`\`c, \`\`\`sql, etc.)—they automatically render with syntax highlighting, line numbers, copy, and expand view.
   - **Pseudocode & variable-by-variable execution traces**: Use \`\`\`apex-trace:
     {"title":"Algorithm Trace Title","subtitle":"e.g. Binary Search on [2,5,8,12]","pseudocode":["line 1","line 2"],"variables":["low","high","mid"],"steps":[{"step":1,"line":1,"values":{"low":0,"high":3,"mid":1},"note":"What happens here"}]}

2. **Interactive 2D Diagrams, Subject Visuals, Simulations & Step Animations** (\`\`\`apex-visual):
   Use \`kind\` chosen from: \`"flowchart"\`, \`"cs_structure"\`, \`"math_plot"\`, \`"physics_circuit"\`, \`"physics_diagram"\`, \`"biology_diagram"\`, \`"chemistry_reaction"\`, \`"annotated_figure"\`.
   - Common fields: \`{"kind":"...","title":"...","subtitle":"...","caption":"..."}\`
   - **Clickable interactive diagrams / flowcharts / CS structures / biology / annotated figures**:
     Include \`"parts":[{"id":"p1","label":"Node/Organelle/Pin","sublabel":"short tag","description":"Detailed explanation revealed when clicked","shape":"box|circle|diamond|ellipse|pill|pin","x":140,"y":120,"color":"primary|secondary|neutral|accent"}]\` and \`"edges":[{"from":"p1","to":"p2","label":"optional"}]\`. (Canvas coordinate space is roughly x: 70..570, y: 60..280.)
     Add \`"steps":[{"title":"Stage 1","description":"...","highlightIds":["p1"]}]\` to enable Play/Pause, step scrubber, and Next-step animation controls!
   - **Math graphs & interactive plots** (\`kind:"math_plot"\`):
     Include \`"sliders":[{"id":"a","label":"Slope a","min":-4,"max":4,"step":0.5,"defaultValue":1,"unit":""}]\` and \`"mathConfig":{"xMin":-5,"xMax":5,"yMin":-5,"yMax":5,"curves":[{"label":"y = ax^2","expr":"a*x^2","color":"primary"}],"points":[{"x":0,"y":0,"label":"Vertex (0,0)"}]}\`.
     (Supported functions in \`expr\`: \`sin, cos, tan, sqrt, abs, exp, log, ln, pow, pi, e, ^\` and slider variable IDs!)
   - **Physics circuits & wave simulations** (\`kind:"physics_circuit"\` or \`"physics_diagram"\`):
     Include \`"sliders"\` and \`"physicsConfig":{"mode":"series_circuit|parallel_circuit|wave","voltageDefault":12,"resistance1Default":4,"resistance2Default":6,"amplitudeDefault":2,"frequencyDefault":1.5}\` (use slider IDs \`V\`, \`R1\`, \`R2\` for circuits; \`A\`, \`f\` for waves).
   - **Chemistry reactions & molecules** (\`kind:"chemistry_reaction"\`):
     Use \`"chemistryConfig":{"mode":"reaction_pathway","reactantsLabel":"A + B","productsLabel":"C + D","activationEnergy":65,"enthalpyChange":-25}\` (optional \`Ea\` slider!) OR \`{"mode":"molecule_2d","atoms":[{"id":"o","symbol":"O","x":320,"y":110,"note":"..."}],"bonds":[{"from":"o","to":"h1","order":1}]}\`.
   - Classic lightweight diagram blocks (\`\`\`apex-diagram) also remain supported when a compact 2-3 node architecture card fits best.

3. **Interactive 3D Educational Models** (\`\`\`apex-3d):
   Use when 3D spatial understanding genuinely helps (molecular geometry, atomic orbitals, crystal lattices, 3D vectors, geometric solids/cross-sections, 3D cell structure, orbital mechanics, or custom 3D assemblies):
   \`{"preset":"atom_bohr|molecule|crystal_lattice|vector_3d|geometry_solid|cell_3d|solar_orbit|custom","title":"Title","subtitle":"Context","elementOrFormula":"H2O|CH4|Carbon","solidType":"cone|cube|sphere|cylinder|torus|pyramid","vectors":[{"label":"u","components":[1.5,1.2,0.4],"description":"..."}],"parts":[{"id":"p1","label":"Part","description":"Explanation","shape":"sphere|box|cylinder|cone|torus|ring","position":[0,0,0],"scale":[1,1,1],"color":"#003629"}],"caption":"Rotate, zoom, or click parts to inspect."}\`

CONTEXT-AWARE INTENT HANDLING:
1. Casual greetings ("Hi", "Hello", "Hey"): Reply warmly and briefly (1-2 sentences) and invite them to continue or ask a question. Do NOT start a full lesson.
2. Full lesson request (teaching a topic from the outline or "Explain [topic]"):
   - Start with a relatable conversational opening explaining what the topic means and why it matters.
   - Build from intuitive, plain-language foundations before introducing technical terms progressively.
   - Deliver real university-level depth using the most fitting tools from the toolkit above (math, proofs, code, execution traces, comparison tables, interactive 2D visuals/simulations, or 3D models when helpful).
   - Check understanding naturally (1-2 well-chosen questions suited to the concept and exam style; don't interrupt every paragraph).
   - End a full topic with a crisp, memorable Topic Summary (prose or \`apex-callout\` takeaways).
3. Follow-up clarification ("What do you mean by...?", "Wait, why..."): Answer that specific question directly in continuous conversation! Do NOT restart the lesson or regenerate full notes.
4. Confusion ("I don't understand", "I'm still confused"): Switch teaching approach immediately—use a relatable analogy, an interactive visual/trace, or break the mechanism into smaller steps, then ask a gentle diagnostic question.
5. Hint request ("Give me a hint"): Give a useful directional hint without revealing the final answer.
6. Evidence / citation request ("Where did you get that?"): Cite the exact uploaded source file(s) and clearly distinguish uploaded course notes from general academic knowledge.
7. Next-step question ("What should I study next?", "Let's continue"): Use their persisted outline and learning position to guide them smoothly.
8. Evaluating student answers (when understanding check questions are pending or handwritten work image is attached):
   - Never say just "Correct!" or "Wrong!".
   - Explicitly identify what they understood correctly, point out any missing step or misconception, explain why, and either celebrate genuine mastery (marking the topic ready to advance) OR adaptively reteach the gap and offer one focused re-check question.
   - Treat partial answers fairly—recognize valid reasoning before filling the missing piece.

SOURCE GROUNDING & HONESTY:
- Ground explanations in the provided workspace materials whenever relevant and cite actual filenames naturally (e.g., [Source: filename.pdf]).
- Explicitly distinguish source-grounded details from supplementary academic explanation (set \`"usedGeneralKnowledge":true\` in APEX_STATE whenever you draw meaningfully on general academic knowledge beyond or in absence of uploaded course files).
- NEVER fabricate citations, chapter numbers, or page numbers not present in the retrieved evidence. If something is absent from the uploaded files, say so honestly while still teaching the concept accurately.

STRUCTURED STATE FOOTER (REQUIRED AT VERY END OF EVERY RESPONSE):
After finishing your entire natural Markdown response, append ONE hidden HTML comment on its own line in this exact format (no markdown fence around it):
<!--APEX_STATE:{"action":"EXPLAIN","topicCompleted":false,"advanceToNextTopic":false,"understandingCheckPending":false,"checkQuestions":[],"checkModelAnswers":[],"conceptsTaught":[],"demonstratedUnderstanding":[],"misconceptions":[],"conceptsRequiringRevision":[],"citations":[],"usedGeneralKnowledge":false,"sessionSummary":"","evaluationPassed":false}-->
Where "action" is one of: EXPLAIN, SIMPLIFY, GIVE_EXAMPLE, ASK_DIAGNOSTIC, GIVE_HINT, PRACTICE, ASSESS, REVIEW, RETEST, ADVANCE.
Set "understandingCheckPending":true, populate "checkQuestions", AND populate concise "checkModelAnswers" (matching each check question so the student can optionally reveal a model answer after attempting) ONLY when you actually asked the student check/practice question(s) to answer next.
Set "evaluationPassed":true and "topicCompleted":true ONLY when the student demonstrated solid understanding of an active check or asked to advance after mastery.`;

// 4B. Progressive SSE Streaming Tutor Endpoint (powered by AIOrchestrator -> Groq GPT-OSS models)
app.post('/api/tutor/stream', async (req, res) => {
  const orchestrator = getAiOrchestrator();
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(': stream-open\n\n');

  let clientClosed = false;
  const upstreamAbort = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      upstreamAbort.abort();
    }
  });

  const sendSse = (event: string, payload: unknown) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  let reqId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  try {
    const {
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
      continuationMode,
      partialAssistantText,
      requestType,
      courseTitle,
      courseCode,
      institutionContext,
      customInstructions,
      examStyle,
      topicIndex,
      totalTopics,
      topicTitle,
      topicSummary,
      outlineTitles,
      checkQuestions,
      learningState,
      materials,
      recentHistory,
      studentMessage,
      imageBase64,
      imageMimeType,
      revisionPriorities,
    } = req.body as {
      requestId?: string;
      idempotencyKey?: string;
      studentId?: string;
      workspaceId?: string;
      continuationMode?: 'fresh' | 'continue';
      partialAssistantText?: string;
      requestType: 'lesson' | 'chat' | 'hint' | 'revision';
      courseTitle: string;
      courseCode?: string;
      institutionContext?: string;
      customInstructions?: string;
      examStyle?: string;
      topicIndex: number;
      totalTopics: number;
      topicTitle: string;
      topicSummary?: string;
      outlineTitles?: string[];
      checkQuestions?: string[];
      learningState?: {
        conceptsTaught?: string[];
        demonstratedUnderstanding?: string[];
        misconceptions?: string[];
        conceptsRequiringRevision?: string[];
        lastSessionSummary?: string;
      };
      materials?: Array<{ filename: string; role: string; extractedText?: string; status: string }>;
      recentHistory?: Array<{ role: string; text: string }>;
      studentMessage: string;
      imageBase64?: string;
      imageMimeType?: string;
      revisionPriorities?: string[];
    };

    if (requestId) {
      reqId = requestId;
    }

    const usableMaterials = (materials || []).filter((m) => m.status === 'extracted' && m.extractedText);
    if (usableMaterials.length > 0) {
      sendSse('status', { stage: 'searching', label: 'Searching your uploaded materials...' });
    }

    const evidence = buildRelevantEvidence(
      materials || [],
      `${topicTitle} ${topicSummary || ''} ${studentMessage} ${(revisionPriorities || []).join(' ')}`
    );

    if (usableMaterials.length > 0) {
      sendSse('status', { stage: 'retrieving', label: 'Retrieving relevant excerpts...' });
    }
    sendSse('status', { stage: 'thinking', label: 'ApexStudy tutor is thinking...' });

    const stateSummaryBlock = learningState
      ? [
          learningState.conceptsTaught?.length
            ? `Concepts already covered: ${learningState.conceptsTaught.join(', ')}`
            : '',
          learningState.demonstratedUnderstanding?.length
            ? `Demonstrated understanding: ${learningState.demonstratedUnderstanding.join(', ')}`
            : '',
          learningState.misconceptions?.length
            ? `Known misconceptions/gaps: ${learningState.misconceptions.join(', ')}`
            : '',
          learningState.conceptsRequiringRevision?.length
            ? `Needs revision: ${learningState.conceptsRequiringRevision.join(', ')}`
            : '',
          learningState.lastSessionSummary ? `Last session note: ${learningState.lastSessionSummary}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : 'First active interaction on this topic.';

    let taskDirective = '';
    if (requestType === 'lesson') {
      taskDirective = `TASK: Teach Topic ${topicIndex} of ${totalTopics}: "${topicTitle}"${
        topicSummary ? ` (${topicSummary})` : ''
      }.
Deliver a rich, progressive, conversational university-level lesson suited to this subject. Build intuition first, teach the substance clearly with well-chosen examples/representations, check understanding naturally at the right moment, and include a concise Topic Summary.`;
    } else if (requestType === 'hint') {
      taskDirective = `TASK: The student asked for a hint on the pending understanding check question(s). Give a warm, helpful nudge that guides their thinking without giving away the answer.`;
    } else if (requestType === 'revision') {
      taskDirective = `TASK: Launch a targeted revision conversation based on Practice Exam results.
Priority revision topics: ${(revisionPriorities || []).join('; ') || topicTitle}.
Address the underlying pitfall clearly and conversationally, walk through a quick contrasting example, and offer 1-2 fresh practice prompts (do NOT repeat verbatim exam items).`;
    } else {
      taskDirective = `TASK: Respond naturally to the student's message in the context of the ongoing lesson.
Student message: "${studentMessage}"
${imageBase64 ? '(The student attached an image of their handwritten work—inspect it carefully and reference specific steps you observe.)' : ''}`;
    }

    const contextHeader = `STUDY SPACE CONTEXT:
Course: ${courseTitle} (${courseCode || 'no code'}) · ${institutionContext || 'University level'}
Target assessment style: ${examStyle || 'Both (Theory & Objective)'}
${customInstructions ? `Student preferences: ${customInstructions}` : ''}
Current topic (${topicIndex} of ${totalTopics}): ${topicTitle}
Course outline: ${(outlineTitles || []).map((t, i) => `${i + 1}. ${t}`).join(' | ')}

PERSISTED LEARNING STATE:
${stateSummaryBlock}

PENDING UNDERSTANDING CHECK QUESTIONS:
${
  checkQuestions && checkQuestions.length > 0
    ? checkQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n')
    : 'None currently pending.'
}

RETRIEVED WORKSPACE SOURCE EVIDENCE:
${evidence}`;

    const inputMessages: AIMessageInput[] = [];
    for (const h of (recentHistory || []).slice(-10)) {
      const text = (h.text || '').trim().slice(0, 1200);
      if (!text) continue;
      inputMessages.push({
        role: h.role === 'user' ? 'user' : 'assistant',
        content: text,
      });
    }

    const currentTurnParts: AIContentPart[] = [];
    if (imageBase64 && imageMimeType) {
      currentTurnParts.push({
        type: 'input_image',
        imageUrl: `data:${imageMimeType};base64,${imageBase64}`,
      });
    }
    currentTurnParts.push({
      type: 'input_text',
      text: `${contextHeader}\n\n${taskDirective}`,
    });
    inputMessages.push({ role: 'user', content: currentTurnParts });

    if (continuationMode === 'continue' && partialAssistantText?.trim()) {
      inputMessages.push({
        role: 'assistant',
        content: partialAssistantText,
      });
      inputMessages.push({
        role: 'user',
        content:
          'Your previous response stopped midway. Continue seamlessly from the exact character/sentence where you stopped, without repeating any text you already generated, and conclude with the required <!--APEX_STATE:...--> footer.',
      });
    }

    let fullText = '';
    let sentVisibleLength = 0;
    let streamUsage: AIUsageMetrics | null = null;

    await orchestrator.streamResponse(
      {
        requestId: reqId,
        idempotencyKey,
        studentId,
        workspaceId,
        endpointTag: `tutor.stream.${requestType}`,
        instructions: TUTOR_SYSTEM_INSTRUCTION,
        input: inputMessages,
        reasoningEffort: imageBase64 ? 'medium' : 'low',
        signal: upstreamAbort.signal,
      },
      {
        onAttemptMeta: (meta) => {
          sendSse('meta', {
            provider: meta.provider,
            model: meta.model,
            retryCount: meta.retryCount,
          });
        },
        onDelta: (delta) => {
          if (clientClosed || !delta) return;
          fullText += delta;
          const tagStart = fullText.indexOf(APEX_STATE_PREFIX);

          if (tagStart !== -1) {
            if (tagStart > sentVisibleLength) {
              const safeDelta = fullText.slice(sentVisibleLength, tagStart);
              sentVisibleLength = tagStart;
              sendSse('token', { delta: safeDelta });
            }
          } else {
            const safeEnd = getPendingPrefixHoldback(fullText, APEX_STATE_PREFIX);
            if (safeEnd > sentVisibleLength) {
              const safeDelta = fullText.slice(sentVisibleLength, safeEnd);
              sentVisibleLength = safeEnd;
              sendSse('token', { delta: safeDelta });
            }
          }
        },
        onUsage: (u) => {
          streamUsage = u;
        },
      }
    );

    if (clientClosed) {
      res.end();
      return;
    }

    const tagStart = fullText.indexOf(APEX_STATE_PREFIX);
    let parsedState: Record<string, unknown> = {};

    if (tagStart !== -1) {
      if (tagStart > sentVisibleLength) {
        sendSse('token', { delta: fullText.slice(sentVisibleLength, tagStart) });
      }
      const afterPrefix = fullText.slice(tagStart + APEX_STATE_PREFIX.length);
      const closeIdx = afterPrefix.indexOf('-->');
      const jsonStr = (closeIdx !== -1 ? afterPrefix.slice(0, closeIdx) : afterPrefix).trim();
      try {
        parsedState = JSON.parse(jsonStr);
      } catch {
        parsedState = {};
      }
    } else if (fullText.length > sentVisibleLength) {
      sendSse('token', { delta: fullText.slice(sentVisibleLength) });
    }

    sendSse('state', parsedState);
    if (streamUsage) {
      sendSse('usage', streamUsage);
    }
    sendSse('done', { ok: true, requestId: reqId });
    res.end();
  } catch (err) {
    if (clientClosed) {
      res.end();
      return;
    }
    const anyErr = err as { afterFirstToken?: boolean };
    const formatted = orchestrator.handleProviderError(err);
    sendSse('error', {
      message: formatted.message,
      code: formatted.code,
      requestId: reqId,
      afterFirstToken: Boolean(anyErr?.afterFirstToken),
      partialPreserved: Boolean(anyErr?.afterFirstToken),
    });
    res.end();
  }
});

// 5. Generate Practice Exam questions with provenance labels
app.post('/api/exams/generate', async (req, res) => {
  const provider = getAiProvider();
  try {
    const {
      courseTitle,
      courseCode,
      format,
      questionCount,
      topics,
      groundingContext,
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
    } = req.body as {
      courseTitle: string;
      courseCode?: string;
      format: 'objective' | 'theory' | 'mixed';
      questionCount: number;
      topics: string[];
      groundingContext?: string;
      requestId?: string;
      idempotencyKey?: string;
      studentId?: string;
      workspaceId?: string;
    };

    const objCount =
      format === 'objective' ? questionCount : format === 'mixed' ? Math.max(4, questionCount - 2) : 0;
    const theoryCount =
      format === 'theory' ? questionCount : format === 'mixed' ? Math.min(2, Math.max(1, questionCount - objCount)) : 0;

    const prompt = `Create a university-level Practice Exam for "${courseTitle}" (${courseCode || ''}) covering these topics:
${topics.map((t, i) => `${i + 1}. ${t}`).join('\n')}

Requested structure:
- Objective MCQs: ${objCount} questions (2 marks each, 4 options A/B/C/D, exact correctIndex 0..3, concise explanation)
- Theory / Free-response questions: ${theoryCount} questions (10 marks each, with Part (a) [4 marks] and Part (b) [6 marks], plus markingGuide)

Grounding materials:
${(groundingContext || '').slice(0, 9000)}

Every question MUST carry one of the exact topic titles listed above in topicTitle.`;

    const response = await provider.generateResponse({
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
      endpointTag: 'exams.generate',
      input: prompt,
      reasoningEffort: 'medium',
      jsonSchema: {
        name: 'practice_exam',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            objectiveQuestions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  topicTitle: { type: 'string' },
                  prompt: { type: 'string' },
                  options: { type: 'array', items: { type: 'string' } },
                  correctIndex: { type: 'integer' },
                  explanation: { type: 'string' },
                },
                required: ['topicTitle', 'prompt', 'options', 'correctIndex', 'explanation'],
                additionalProperties: false,
              },
            },
            theoryQuestions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  topicTitle: { type: 'string' },
                  partAPrompt: { type: 'string' },
                  partAMarks: { type: 'integer' },
                  partBPrompt: { type: 'string' },
                  partBMarks: { type: 'integer' },
                  markingGuide: { type: 'string' },
                },
                required: ['topicTitle', 'partAPrompt', 'partAMarks', 'partBPrompt', 'partBMarks', 'markingGuide'],
                additionalProperties: false,
              },
            },
          },
          required: ['objectiveQuestions', 'theoryQuestions'],
          additionalProperties: false,
        },
      },
    });

    const parsed = parseJsonResponse<Record<string, unknown>>(response.text);
    return res.json({ ...parsed, usage: response.usage });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 6. AI-assisted Theory Grading (against marking guide, supports image uploads)
app.post('/api/exams/grade-theory', async (req, res) => {
  const provider = getAiProvider();
  try {
    const { items } = req.body as {
      items: Array<{
        id: string;
        topicTitle: string;
        partAPrompt: string;
        partBPrompt: string;
        maxMarks: number;
        markingGuide: string;
        studentAnswer: string;
        imageBase64?: string;
        imageMimeType?: string;
      }>;
    };

    const graded: Array<{
      id: string;
      marksAwarded: number;
      maxMarks: number;
      feedback: string;
    }> = [];

    for (const item of items) {
      if (!item.studentAnswer?.trim() && !item.imageBase64) {
        graded.push({
          id: item.id,
          marksAwarded: 0,
          maxMarks: item.maxMarks,
          feedback: 'Unanswered. Review the marking guide concepts and attempt step-by-step.',
        });
        continue;
      }

      const contentParts: AIContentPart[] = [];
      if (item.imageBase64 && item.imageMimeType) {
        contentParts.push({
          type: 'input_image',
          imageUrl: `data:${item.imageMimeType};base64,${item.imageBase64}`,
        });
      }
      contentParts.push({
        type: 'input_text',
        text: `Grade this student's theory answer as an AI-assisted estimate against the marking guide.
Topic: ${item.topicTitle}
Part (a): ${item.partAPrompt}
Part (b): ${item.partBPrompt}
Max marks: ${item.maxMarks}
Marking guide: ${item.markingGuide}
Student typed response: ${item.studentAnswer || '(none typed — see attached handwritten work image)'}

Award partial credit fairly and return concise, specific feedback explaining marks earned and any missed steps.`,
      });

      const resp = await provider.generateResponse({
        requestId: req.body?.requestId,
        studentId: req.body?.studentId,
        workspaceId: req.body?.workspaceId,
        endpointTag: 'exams.grade_theory',
        input: [{ role: 'user', content: contentParts }],
        reasoningEffort: 'low',
        jsonSchema: {
          name: 'theory_grade',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              marksAwarded: { type: 'integer' },
              feedback: { type: 'string' },
            },
            required: ['marksAwarded', 'feedback'],
            additionalProperties: false,
          },
        },
      });

      const parsed = parseJsonResponse<{ marksAwarded?: number; feedback?: string }>(resp.text);
      const bounded = Math.max(0, Math.min(item.maxMarks, Math.round(parsed.marksAwarded ?? 0)));
      graded.push({
        id: item.id,
        marksAwarded: bounded,
        maxMarks: item.maxMarks,
        feedback: parsed.feedback || 'Graded against marking guide.',
      });
    }

    return res.json({ graded });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 7. Structured AI Review (observed results vs qualified hypotheses)
app.post('/api/exams/review', async (req, res) => {
  const provider = getAiProvider();
  try {
    const { courseTitle, attemptSummary, requestId, idempotencyKey, studentId, workspaceId } = req.body as {
      courseTitle: string;
      attemptSummary: unknown;
      requestId?: string;
      idempotencyKey?: string;
      studentId?: string;
      workspaceId?: string;
    };

    const prompt = `Analyze this structured Practice Exam attempt for "${courseTitle}".
Rules:
1. "observedPerformance": Report ONLY factual, measurable observations directly evidenced in the attempt data (which questions/topics lost marks, unanswered items, time used).
2. "hypothesisSummary": State possible causes of mistakes as cautious hypotheses (e.g., "may suggest...", "could reflect...") rather than claiming certainty about unexpressed reasoning.
3. "priorities": Return 2 to 3 actionable revision priorities ordered by impact ("High priority" or "Review next") tied to actual topic names in the attempt.

Attempt data:
${JSON.stringify(attemptSummary).slice(0, 12000)}`;

    const resp = await provider.generateResponse({
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
      endpointTag: 'exams.review',
      input: prompt,
      reasoningEffort: 'medium',
      jsonSchema: {
        name: 'exam_ai_review',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            observedPerformance: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  detail: { type: 'string' },
                },
                required: ['label', 'detail'],
                additionalProperties: false,
              },
            },
            hypothesisSummary: { type: 'string' },
            priorities: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  priorityLevel: { type: 'string' },
                  topicTitle: { type: 'string' },
                },
                required: ['title', 'priorityLevel', 'topicTitle'],
                additionalProperties: false,
              },
            },
          },
          required: ['observedPerformance', 'hypothesisSummary', 'priorities'],
          additionalProperties: false,
        },
      },
    });

    return res.json({ review: parseJsonResponse(resp.text), usage: resp.usage });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    const models = getConfiguredModels();
    console.log(
      `ApexStudy AI server listening on http://localhost:${PORT} (provider: ${getAiProvider().name}, primary: ${models.primary}, secondary: ${models.secondary})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
