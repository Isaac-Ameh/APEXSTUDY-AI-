export interface PreparedImageUpload {
  name: string;
  base64: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
  sizeLabel: string;
}

const MAX_EDGE_PX = 1600;
const TARGET_MAX_BYTES = 1.8 * 1024 * 1024;

function formatByteSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function loadFileAsImage(file: File): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      URL.revokeObjectURL(objectUrl);
      if (!width || !height) {
        reject(new Error('Image has zero dimensions.'));
        return;
      }
      resolve({
        width,
        height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode this image file. Try PNG or JPG.'));
    };
    img.src = objectUrl;
  });
}

export async function prepareImageUpload(file: File): Promise<PreparedImageUpload> {
  const lower = file.name.toLowerCase();
  const isImage =
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp|avif)$/.test(lower);

  if (!isImage) {
    throw new Error('Please choose a valid image file (PNG, JPG, or WEBP).');
  }

  const loaded = await loadFileAsImage(file);
  const longestEdge = Math.max(loaded.width, loaded.height);
  const scale = longestEdge > MAX_EDGE_PX ? MAX_EDGE_PX / longestEdge : 1;
  const targetW = Math.max(1, Math.round(loaded.width * scale));
  const targetH = Math.max(1, Math.round(loaded.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image processing canvas is unavailable in this browser.');
  }

  // Paint white background first so transparent PNG handwriting remains readable after JPEG encoding
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  loaded.draw(ctx, targetW, targetH);

  let dataUrl = '';
  for (const quality of [0.86, 0.72, 0.56, 0.42]) {
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    const commaIdx = dataUrl.indexOf(',');
    const approxBytes = Math.round(((dataUrl.length - (commaIdx + 1)) * 3) / 4);
    if (approxBytes <= TARGET_MAX_BYTES) break;
  }

  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const sizeBytes = Math.round((base64.length * 3) / 4);

  return {
    name: file.name,
    base64,
    mimeType: 'image/jpeg',
    dataUrl,
    sizeBytes,
    sizeLabel: formatByteSize(sizeBytes),
  };
}
