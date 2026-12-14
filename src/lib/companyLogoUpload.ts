const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i;
const ALLOWED_UPLOAD_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

const MAX_RAW_FILE_BYTES = 5 * 1024 * 1024;
const MAX_OUTPUT_DATA_URL_LENGTH = 380_000;
const TARGET_MAX_DIMENSION = 256;

export function getSafeCompanyLogoSrc(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }

  return null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Não foi possível ler o arquivo de imagem.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler o arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Arquivo de imagem inválido ou corrompido.'));
    img.src = src;
  });
}

export async function processCompanyLogoFile(file: File): Promise<string> {
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Formato inválido. Use PNG, JPG ou WebP para a logo da empresa.');
  }

  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('O arquivo selecionado ultrapassa 5 MB. Escolha uma imagem menor.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const srcWidth = img.naturalWidth || img.width || TARGET_MAX_DIMENSION;
  const srcHeight = img.naturalHeight || img.height || TARGET_MAX_DIMENSION;
  const scale = Math.min(1, TARGET_MAX_DIMENSION / Math.max(srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível processar a imagem neste navegador.');
  }

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const isJpegInput = file.type.toLowerCase() === 'image/jpeg' || file.type.toLowerCase() === 'image/jpg';
  let output = isJpegInput ? canvas.toDataURL('image/jpeg', 0.86) : canvas.toDataURL('image/png');

  if (output.length > MAX_OUTPUT_DATA_URL_LENGTH) {
    output = canvas.toDataURL('image/webp', 0.82);
  }
  if (output.length > MAX_OUTPUT_DATA_URL_LENGTH || (!output.startsWith('data:image/webp') && !isJpegInput && output.length > MAX_OUTPUT_DATA_URL_LENGTH)) {
    output = canvas.toDataURL('image/jpeg', 0.82);
  }

  if (output.length > MAX_OUTPUT_DATA_URL_LENGTH) {
    throw new Error('A imagem ficou muito grande após otimização. Use uma logo mais simples.');
  }

  return output;
}
