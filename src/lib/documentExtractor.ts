import JSZip from 'jszip';

export interface ScannedPdfPageImage {
  mimeType: string;
  base64: string;
  pageNumber: number;
}

export interface PreparedMaterialPayload {
  filename: string;
  mimeType: string;
  originalFileSizeBytes: number;
  clientExtracted?: boolean;
  pageCount?: number;
  textContent?: string;
  base64Data?: string;
  scannedSampleImages?: ScannedPdfPageImage[];
}

interface PdfWorkerSetupState {
  configured: boolean;
}

const pdfWorkerState: PdfWorkerSetupState = { configured: false };

async function loadPdfJs() {
  const pdfjsLib = await import('pdfjs-dist');
  if (!pdfWorkerState.configured) {
    try {
      const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
    } catch {
      // Fallback: let pdfjs run with default worker resolution if Vite URL import is unavailable
    }
    pdfWorkerState.configured = true;
  }
  return pdfjsLib;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function extractDocxInBrowser(file: File): Promise<{ text: string }> {
  const buf = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('This DOCX file appears corrupted or empty.');
  }
  const xml = await docFile.async('string');
  const paragraphs = xml.split(/<\/w:p>/g);
  const lines: string[] = [];
  for (const p of paragraphs) {
    const matches = p.match(/<w:t[^>]*>([^<]*)<\/w:t>/g);
    if (matches) {
      const text = decodeXmlEntities(
        matches.map((m) => m.replace(/<w:t[^>]*>|<\/w:t>/g, '')).join('')
      ).trim();
      if (text) lines.push(text);
    }
  }
  return { text: lines.join('\n') };
}

async function extractPptxInBrowser(
  file: File,
  onProgress?: (label: string) => void
): Promise<{ text: string; slideCount: number }> {
  const buf = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return na - nb;
    });

  if (slideFiles.length === 0) {
    throw new Error('No slides were found inside this PowerPoint file.');
  }

  const slidesOut: string[] = [];
  for (let i = 0; i < slideFiles.length; i++) {
    if (i % 10 === 0) {
      onProgress?.(`Reading slide ${i + 1} of ${slideFiles.length}...`);
    }
    const xml = await zip.file(slideFiles[i])!.async('string');
    const matches = xml.match(/<a:t[^>]*>([^<]*)<\/a:t>/g);
    if (matches && matches.length > 0) {
      const slideText = decodeXmlEntities(
        matches.map((m) => m.replace(/<a:t[^>]*>|<\/a:t>/g, '')).join(' ')
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (slideText) slidesOut.push(`Slide ${i + 1}: ${slideText}`);
    }
    if (slidesOut.join('\n').length >= 34000) break;
  }

  return { text: slidesOut.join('\n'), slideCount: slideFiles.length };
}

async function compressImageFileForUpload(file: File): Promise<{ mimeType: string; base64: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode image.'));
    el.src = dataUrl;
  });

  const maxDim = 1500;
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > maxDim || height > maxDim) {
    const scale = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const comma = dataUrl.indexOf(',');
    return {
      mimeType: file.type || 'image/jpeg',
      base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
    };
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const jpegUrl = canvas.toDataURL('image/jpeg', 0.8);
  const comma = jpegUrl.indexOf(',');
  return {
    mimeType: 'image/jpeg',
    base64: comma >= 0 ? jpegUrl.slice(comma + 1) : jpegUrl,
  };
}

function buildSamplePageIndices(totalPages: number): number[] {
  if (totalPages <= 50) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  // Opening 20 pages (cover, table of contents, chapter 1) + distributed sample across the rest of the book
  const indices: number[] = [];
  for (let p = 1; p <= 20; p++) indices.push(p);
  const remainingSlots = 45;
  const span = totalPages - 20;
  const step = Math.max(1, Math.floor(span / remainingSlots));
  for (let p = 21; p <= totalPages && indices.length < 65; p += step) {
    indices.push(p);
  }
  if (indices[indices.length - 1] !== totalPages) {
    indices.push(totalPages);
  }
  return indices;
}

async function extractPdfInBrowser(
  file: File,
  onProgress?: (label: string) => void
): Promise<{
  text: string;
  totalPages: number;
  scannedSampleImages?: ScannedPdfPageImage[];
}> {
  onProgress?.('Opening PDF in browser...');
  const pdfjsLib = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
  });

  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages || 0;

  try {
    // 1. Extract Table of Contents / PDF Bookmarks if present
    const outlineLines: string[] = [];
    try {
      const outline = await pdfDoc.getOutline();
      const walk = (items: Array<{ title?: string; items?: unknown[] }> | null, depth = 0) => {
        if (!items) return;
        for (const item of items) {
          if (outlineLines.length >= 120) return;
          if (item.title?.trim()) {
            outlineLines.push(`${'  '.repeat(depth)}- ${item.title.trim()}`);
          }
          if (Array.isArray(item.items) && depth < 2) {
            walk(item.items as Array<{ title?: string; items?: unknown[] }>, depth + 1);
          }
        }
      };
      walk(outline as Array<{ title?: string; items?: unknown[] }> | null);
    } catch {
      // Outline is optional
    }

    // 2. Incrementally read sampled pages with an early character cap so huge PDFs stay fast & memory-safe
    const pagesToRead = buildSamplePageIndices(totalPages);
    const pageChunks: string[] = [];
    let collectedChars = 0;
    const MAX_BROWSER_CHARS = 32000;

    for (let idx = 0; idx < pagesToRead.length; idx++) {
      const pageNum = pagesToRead[idx];
      if (idx === 0 || idx % 4 === 0 || idx === pagesToRead.length - 1) {
        onProgress?.(`Reading page ${pageNum} of ${totalPages}...`);
      }

      try {
        const page = await pdfDoc.getPage(pageNum);
        const content = await page.getTextContent();
        const pageText = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        page.cleanup();

        if (pageText.length > 0) {
          const labeled = `[Page ${pageNum}] ${pageText}`;
          pageChunks.push(labeled);
          collectedChars += labeled.length;
        }
      } catch {
        // Skip single corrupt page without failing the whole document
      }

      // Stop early once we have plenty of rich content (after at least reading TOC/opening pages)
      if (collectedChars >= MAX_BROWSER_CHARS && idx >= 12) {
        break;
      }
    }

    const combinedText = pageChunks.join('\n\n').trim();
    const headerBlock =
      outlineLines.length > 0
        ? `TABLE OF CONTENTS / BOOKMARKS:\n${outlineLines.join('\n')}\n\nEXCERPTS:\n`
        : '';
    const fullText = `${headerBlock}${combinedText}`.trim();

    if (fullText.length >= 80) {
      return { text: fullText.slice(0, 30000), totalPages };
    }

    // 3. Scanned image-only PDF fallback: render up to 3 opening pages as lightweight JPEGs for vision OCR
    const scannedSampleImages: ScannedPdfPageImage[] = [];
    const sampleCount = Math.min(3, totalPages);
    for (let p = 1; p <= sampleCount; p++) {
      onProgress?.(`Scanned PDF detected — preparing page ${p} of ${sampleCount} for OCR...`);
      try {
        const page = await pdfDoc.getPage(p);
        const baseViewport = page.getViewport({ scale: 1 });
        const targetWidth = Math.min(1050, Math.max(700, baseViewport.width));
        const scale = Math.min(1.5, targetWidth / Math.max(1, baseViewport.width));
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          const jpegUrl = canvas.toDataURL('image/jpeg', 0.72);
          const comma = jpegUrl.indexOf(',');
          const base64 = comma >= 0 ? jpegUrl.slice(comma + 1) : jpegUrl;
          if (base64.length > 100) {
            scannedSampleImages.push({
              mimeType: 'image/jpeg',
              base64,
              pageNumber: p,
            });
          }
        }
        page.cleanup();
      } catch {
        // Continue if a scanned page fails to render
      }
    }

    return {
      text: fullText,
      totalPages,
      scannedSampleImages,
    };
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }
}

export function isSupportedMaterialFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();
  return (
    mime.startsWith('text/') ||
    mime.startsWith('image/') ||
    mime === 'application/pdf' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    /\.(pdf|docx|pptx|txt|md|csv|png|jpe?g|webp|gif|bmp|avif)$/.test(lower)
  );
}

/**
 * Extracts text from PDF, DOCX, PPTX, and text files directly in the user's browser
 * so large textbooks (35 MB – 175 MB) send < 35 KB of clean text instead of hitting
 * Vercel's 4.5 MB request body limit. Images are compressed to crisp lightweight JPEGs.
 */
export async function prepareMaterialForUpload(
  file: File,
  onProgress?: (label: string) => void
): Promise<PreparedMaterialPayload> {
  const lower = file.name.toLowerCase();
  const mime = file.type || '';
  const isText = mime.startsWith('text/') || /\.(txt|md|csv)$/.test(lower);
  const isImage = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/.test(lower);
  const isPdf = mime === 'application/pdf' || lower.endsWith('.pdf');
  const isDocx =
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lower.endsWith('.docx');
  const isPptx =
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    lower.endsWith('.pptx');

  if (isText) {
    onProgress?.('Reading text file...');
    const text = (await file.text()).trim();
    return {
      filename: file.name,
      mimeType: mime || 'text/plain',
      originalFileSizeBytes: file.size,
      clientExtracted: true,
      textContent: text.slice(0, 30000),
    };
  }

  if (isPdf) {
    const result = await extractPdfInBrowser(file, onProgress);
    if (result.text.length >= 80) {
      return {
        filename: file.name,
        mimeType: 'application/pdf',
        originalFileSizeBytes: file.size,
        clientExtracted: true,
        pageCount: result.totalPages,
        textContent: result.text,
      };
    }
    return {
      filename: file.name,
      mimeType: 'application/pdf',
      originalFileSizeBytes: file.size,
      clientExtracted: false,
      pageCount: result.totalPages,
      scannedSampleImages: result.scannedSampleImages,
    };
  }

  if (isDocx) {
    onProgress?.('Extracting Word document in browser...');
    const { text } = await extractDocxInBrowser(file);
    return {
      filename: file.name,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      originalFileSizeBytes: file.size,
      clientExtracted: true,
      textContent: text.slice(0, 30000),
    };
  }

  if (isPptx) {
    onProgress?.('Extracting PowerPoint slides in browser...');
    const { text, slideCount } = await extractPptxInBrowser(file, onProgress);
    return {
      filename: file.name,
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      originalFileSizeBytes: file.size,
      clientExtracted: true,
      pageCount: slideCount,
      textContent: text.slice(0, 30000),
    };
  }

  if (isImage) {
    onProgress?.('Optimizing photo for handwriting & text reading...');
    const compressed = await compressImageFileForUpload(file);
    return {
      filename: file.name,
      mimeType: compressed.mimeType,
      originalFileSizeBytes: file.size,
      base64Data: compressed.base64,
    };
  }

  throw new Error('Supported formats: PDF, DOCX, PPTX, TXT, MD, or clear photos (PNG, JPG, WEBP).');
}
