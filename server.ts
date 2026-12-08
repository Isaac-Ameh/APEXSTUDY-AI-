import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { extractOutline, extractText, getDocumentProxy } from 'unpdf';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_ID = 'gemini-4-hydrogen';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY')) {
    return { status: 400, message: raw };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403') || raw.includes('401')) {
    return {
      status: 403,
      message: 'The Gemini API key was rejected. Please verify your key in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'AI rate limit or quota exceeded. Please wait a moment and try again.',
    };
  }
  return { status: 500, message: raw || 'Failed to reach AI service.' };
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

const app = express();
app.use(express.json({ limit: '50mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// 1. Extract & validate uploaded material
app.post('/api/materials/extract', async (req, res) => {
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

    // PDF or Image -> try local PDF text/outline extraction first for digital PDFs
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

        // Sample up to 60 pages across the book (opening/TOC + spread across chapters) for fast, complete coverage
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
        // Fall back to Gemini multimodal extraction for complex or scanned PDFs
      }
    }

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: MODEL_ID,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: isPdf ? 'application/pdf' : mimeType,
              data: base64Data,
            },
          },
          {
            text: `Inspect this uploaded academic material (${filename}, declared role: ${fileRole || 'notes'}).
If the file is blurry, corrupted, blank, or completely illegible, set readable=false and provide a short reason.
Otherwise set readable=true, estimate pageOrQuestionCount (e.g., "12 pages" or "15 past questions" or "1 handwritten page"), and extract a thorough structured summary of all topics, formulas, definitions, and questions found in the document.`,
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            readable: { type: Type.BOOLEAN },
            reasonIfUnreadable: { type: Type.STRING },
            unitSummary: { type: Type.STRING },
            extractedText: { type: Type.STRING },
          },
          required: ['readable', 'extractedText'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim()) as {
      readable?: boolean;
      reasonIfUnreadable?: string;
      unitSummary?: string;
      extractedText?: string;
    };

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
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 2. Generate or parse proposed topic outline from materials
app.post('/api/outlines/generate', async (req, res) => {
  try {
    const { workspaceName, courseCode, institutionContext, materials } = req.body as {
      workspaceName: string;
      courseCode?: string;
      institutionContext?: string;
      materials: Array<{ filename: string; role: string; extractedText?: string; status: string }>;
    };

    const usable = (materials || []).filter((m) => m.status === 'extracted' && m.extractedText);
    const hasOfficialOutline = usable.some((m) => m.role === 'outline');

    const ai = getAiClient();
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

    const response = await ai.models.generateContent({
      model: MODEL_ID,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            topics: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  sourceRef: { type: Type.STRING },
                },
                required: ['title', 'summary', 'sourceRef'],
              },
            },
          },
          required: ['topics'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim()) as {
      topics?: Array<{ title: string; summary: string; sourceRef: string }>;
    };

    return res.json({
      origin: hasOfficialOutline ? 'provided' : 'inferred',
      topics: (parsed.topics || []).slice(0, 8),
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 3. Generate a full-topic structured lesson in the conversation
app.post('/api/tutor/lesson', async (req, res) => {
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
    };

    const ai = getAiClient();
    const prompt = `You are the ApexStudy AI university tutor teaching Topic ${topicIndex} of ${totalTopics}: "${topicTitle}" in "${courseTitle}" (${courseCode || ''}, ${institutionContext || 'University level'}).
Target exam style: ${examStyle || 'Both (Theory & Objective)'}.
${customInstructions ? `Student preferences: ${customInstructions}` : ''}
${topicSummary ? `Topic focus: ${topicSummary}` : ''}

Grounding material:
${(groundingContext || 'Standard university curriculum for this topic.').slice(0, 10000)}

Produce a clear, thorough, warm-academic full-topic lesson:
- Distinguish source-grounded explanations from supplementary explanation if materials were sparse.
- Include 2-3 clear numbered sections (Motivation & Intuition, Formal Concept/Mechanism, Worked Example).
- Include either a derivation card (step-by-step equation rows) or a visual concept diagram (shared header + 2-3 side-by-side nodes) where helpful.
- Include a compact 3-row recap table.
- End with an Understanding Check containing 2 concrete questions matching the student's exam style.`;

    const response = await ai.models.generateContent({
      model: MODEL_ID,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            subtitle: { type: Type.STRING },
            groundingSource: { type: Type.STRING },
            sections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  heading: { type: Type.STRING },
                  paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
                  formulaRows: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        expression: { type: Type.STRING },
                        note: { type: Type.STRING },
                      },
                      required: ['expression', 'note'],
                    },
                  },
                  workedSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['heading', 'paragraphs'],
              },
            },
            diagram: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                subtitle: { type: Type.STRING },
                topGroupLabel: { type: Type.STRING },
                topBlocks: { type: Type.ARRAY, items: { type: Type.STRING } },
                nodes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      lines: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['title', 'lines'],
                  },
                },
                caption: { type: Type.STRING },
              },
            },
            recapTitle: { type: Type.STRING },
            recapRows: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  concept: { type: Type.STRING },
                  takeaway: { type: Type.STRING },
                },
                required: ['concept', 'takeaway'],
              },
            },
            checkFormatLabel: { type: Type.STRING },
            checkQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['subtitle', 'groundingSource', 'sections', 'recapTitle', 'recapRows', 'checkFormatLabel', 'checkQuestions'],
        },
      },
    });

    const lesson = JSON.parse((response.text || '{}').trim());
    return res.json({ lesson });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 4. Handle student chat turn: follow-up question, understanding check evaluation, hint, or targeted revision
app.post('/api/tutor/respond', async (req, res) => {
  try {
    const {
      mode, // 'auto' | 'evaluate' | 'hint' | 'revision'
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
    };

    const ai = getAiClient();

    if (mode === 'hint') {
      const resp = await ai.models.generateContent({
        model: MODEL_ID,
        contents: `Course: ${courseTitle}. Topic: ${topicTitle}.
Questions waiting for the student:
${(checkQuestions || []).map((q, i) => `${i + 1}. ${q}`).join('\n')}

Give a concise, helpful hint for these questions without revealing the final answers.`,
        config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
      });
      return res.json({
        kind: 'hint',
        hintText: resp.text || 'Try substituting the definition back into the original expression step by step.',
      });
    }

    if (mode === 'revision') {
      const resp = await ai.models.generateContent({
        model: MODEL_ID,
        contents: `You are starting a targeted revision session inside ${courseTitle}.
Priority revision topics identified from the student's Practice Exam:
${(revisionPriorities || []).join('\n')}
Grounding context: ${(groundingContext || '').slice(0, 6000)}

Provide:
1. A focused mini-lesson addressing the exact pitfalls in those priority topics.
2. Two fresh practice questions (clearly NOT repeating verbatim exam questions) to verify mastery before retaking the exam.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              heading: { type: Type.STRING },
              explanationParagraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
              practiceQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['heading', 'explanationParagraphs', 'practiceQuestions'],
          },
        },
      });
      return res.json({
        kind: 'revision',
        revision: JSON.parse((resp.text || '{}').trim()),
      });
    }

    // Decide whether student message is answering the pending Understanding Check or asking a mid-lesson follow-up
    const historySnippet = (recentHistory || [])
      .slice(-6)
      .map((h) => `${h.role}: ${h.text}`)
      .join('\n');

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (imageBase64 && imageMimeType) {
      parts.push({ inlineData: { mimeType: imageMimeType, data: imageBase64 } });
    }
    parts.push({
      text: `You are the ApexStudy AI tutor for "${courseTitle}", currently on Topic ${topicIndex} of ${totalTopics}: "${topicTitle}".
Pending understanding check questions (if any):
${(checkQuestions && checkQuestions.length > 0) ? checkQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n') : 'None pending'}

Recent conversation:
${historySnippet}

Student message (mode hint: ${mode}):
"${studentMessage}"
${imageBase64 ? '(The student also attached an image of their handwritten work.)' : ''}

Grounding context:
${(groundingContext || '').slice(0, 6000)}

Determine whether the student is:
(A) Asking a follow-up / clarification question -> set kind="followup", answer clearly in 1-2 paragraphs, and set continuityTopicTitle="${topicTitle}".
(B) Answering the understanding check (or uploaded handwritten solution) -> set kind="evaluation", evaluate honestly part by part (passed=true only if understanding is solid with no major conceptual or calculation error; otherwise passed=false), provide itemFeedback (with isCorrect boolean), and if passed=false include a concise targeted reteaching block + 1 quick re-check question.`,
    });

    const resp = await ai.models.generateContent({
      model: MODEL_ID,
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            kind: { type: Type.STRING }, // 'followup' | 'evaluation'
            answerParagraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
            continuityTopicTitle: { type: Type.STRING },
            passed: { type: Type.BOOLEAN },
            badgeText: { type: Type.STRING },
            summaryLine: { type: Type.STRING },
            itemFeedback: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  isCorrect: { type: Type.BOOLEAN },
                  text: { type: Type.STRING },
                },
                required: ['label', 'isCorrect', 'text'],
              },
            },
            reteachingHeading: { type: Type.STRING },
            reteachingBody: { type: Type.STRING },
            recheckQuestion: { type: Type.STRING },
          },
          required: ['kind'],
        },
      },
    });

    const data = JSON.parse((resp.text || '{}').trim());
    return res.json(data);
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 5. Generate Practice Exam questions with provenance labels
app.post('/api/exams/generate', async (req, res) => {
  try {
    const {
      courseTitle,
      courseCode,
      format, // 'objective' | 'theory' | 'mixed'
      questionCount,
      topics,
      groundingContext,
    } = req.body as {
      courseTitle: string;
      courseCode?: string;
      format: 'objective' | 'theory' | 'mixed';
      questionCount: number;
      topics: string[];
      groundingContext?: string;
    };

    const objCount =
      format === 'objective' ? questionCount : format === 'mixed' ? Math.max(4, questionCount - 2) : 0;
    const theoryCount =
      format === 'theory' ? questionCount : format === 'mixed' ? Math.min(2, Math.max(1, questionCount - objCount)) : 0;

    const ai = getAiClient();
    const prompt = `Create a university-level Practice Exam for "${courseTitle}" (${courseCode || ''}) covering these topics:
${topics.map((t, i) => `${i + 1}. ${t}`).join('\n')}

Requested structure:
- Objective MCQs: ${objCount} questions (2 marks each, 4 options A/B/C/D, exact correctOptionIndex 0..3, concise explanation)
- Theory / Free-response questions: ${theoryCount} questions (10 marks each, with Part (a) [4 marks] and Part (b) [6 marks], plus markingGuide)

Grounding materials:
${(groundingContext || '').slice(0, 9000)}

Every question MUST carry one of the exact topic titles listed above in topicTitle.`;

    const response = await ai.models.generateContent({
      model: MODEL_ID,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            objectiveQuestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  topicTitle: { type: Type.STRING },
                  prompt: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } },
                  correctIndex: { type: Type.INTEGER },
                  explanation: { type: Type.STRING },
                },
                required: ['topicTitle', 'prompt', 'options', 'correctIndex', 'explanation'],
              },
            },
            theoryQuestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  topicTitle: { type: Type.STRING },
                  partAPrompt: { type: Type.STRING },
                  partAMarks: { type: Type.INTEGER },
                  partBPrompt: { type: Type.STRING },
                  partBMarks: { type: Type.INTEGER },
                  markingGuide: { type: Type.STRING },
                },
                required: ['topicTitle', 'partAPrompt', 'partBPrompt', 'markingGuide'],
              },
            },
          },
          required: ['objectiveQuestions', 'theoryQuestions'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    return res.json(parsed);
  } catch (err) {
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 6. AI-assisted Theory Grading (against marking guide, supports image uploads)
app.post('/api/exams/grade-theory', async (req, res) => {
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

    const ai = getAiClient();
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

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (item.imageBase64 && item.imageMimeType) {
        parts.push({ inlineData: { mimeType: item.imageMimeType, data: item.imageBase64 } });
      }
      parts.push({
        text: `Grade this student's theory answer as an AI-assisted estimate against the marking guide.
Topic: ${item.topicTitle}
Part (a): ${item.partAPrompt}
Part (b): ${item.partBPrompt}
Max marks: ${item.maxMarks}
Marking guide: ${item.markingGuide}
Student typed response: ${item.studentAnswer || '(none typed — see attached handwritten work image)'}

Award partial credit fairly and return concise, specific feedback explaining marks earned and any missed steps.`,
      });

      const resp = await ai.models.generateContent({
        model: MODEL_ID,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              marksAwarded: { type: Type.INTEGER },
              feedback: { type: Type.STRING },
            },
            required: ['marksAwarded', 'feedback'],
          },
        },
      });

      const parsed = JSON.parse((resp.text || '{}').trim()) as { marksAwarded?: number; feedback?: string };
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
    const formatted = formatGeminiError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 7. Structured AI Review (observed results vs qualified hypotheses)
app.post('/api/exams/review', async (req, res) => {
  try {
    const { courseTitle, attemptSummary } = req.body as {
      courseTitle: string;
      attemptSummary: unknown;
    };

    const ai = getAiClient();
    const prompt = `Analyze this structured Practice Exam attempt for "${courseTitle}".
Rules:
1. "observedPerformance": Report ONLY factual, measurable observations directly evidenced in the attempt data (which questions/topics lost marks, unanswered items, time used).
2. "hypothesisSummary": State possible causes of mistakes as cautious hypotheses (e.g., "may suggest...", "could reflect...") rather than claiming certainty about unexpressed reasoning.
3. "priorities": Return 2 to 3 actionable revision priorities ordered by impact ("High priority" or "Review next") tied to actual topic names in the attempt.

Attempt data:
${JSON.stringify(attemptSummary).slice(0, 12000)}`;

    const resp = await ai.models.generateContent({
      model: MODEL_ID,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            observedPerformance: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  detail: { type: Type.STRING },
                },
                required: ['label', 'detail'],
              },
            },
            hypothesisSummary: { type: Type.STRING },
            priorities: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  priorityLevel: { type: Type.STRING },
                  topicTitle: { type: Type.STRING },
                },
                required: ['title', 'priorityLevel', 'topicTitle'],
              },
            },
          },
          required: ['observedPerformance', 'hypothesisSummary', 'priorities'],
        },
      },
    });

    return res.json({ review: JSON.parse((resp.text || '{}').trim()) });
  } catch (err) {
    const formatted = formatGeminiError(err);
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
    console.log(`ApexStudy AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
