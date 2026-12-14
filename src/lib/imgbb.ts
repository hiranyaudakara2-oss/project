const DEFAULT_IMGBB_KEY = '81c5f8bc2100878e38515c02b28cf9ea';

export function getImgBBApiKey(): string {
  const envKey = import.meta.env.VITE_IMGBB_API_KEY;
  if (typeof envKey === 'string' && envKey.trim().length > 8) {
    return envKey.trim();
  }
  return DEFAULT_IMGBB_KEY;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

async function compressImageToBase64(
  file: File,
  maxDimension: number,
  quality: number
): Promise<string> {
  // Keep animated GIFs intact as base64 without re-encoding on canvas
  if (file.type === 'image/gif') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        resolve(result.includes(',') ? result.split(',')[1] : result);
      };
      reader.onerror = () => reject(new Error('Failed to read GIF file.'));
      reader.readAsDataURL(file);
    });
  }

  return new Promise<string>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Canvas context unavailable for compression.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        const targetMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(targetMime, quality);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err instanceof Error ? err : new Error('Image compression failed.'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Invalid or corrupted image file.'));
    };
    img.src = objectUrl;
  });
}

export async function uploadImageToImgBB(
  file: File,
  options?: { maxDimension?: number; quality?: number }
): Promise<string> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Please upload a valid JPG, PNG, WebP, or GIF image.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image file must be under 10 MB.');
  }

  const maxDimension = options?.maxDimension ?? 1280;
  const quality = options?.quality ?? 0.84;
  const base64Payload = await compressImageToBase64(file, maxDimension, quality);

  const formData = new FormData();
  formData.append('key', getImgBBApiKey());
  formData.append('image', base64Payload);

  const response = await fetch('https://api.imgbb.com/1/upload', {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error(`ImgBB upload failed (${response.status}). Check your ImgBB API key.`);
  }

  const json = (await response.json()) as {
    success?: boolean;
    data?: { display_url?: string; url?: string };
    error?: { message?: string };
  };

  if (!json.success || (!json.data?.display_url && !json.data?.url)) {
    throw new Error(json.error?.message || 'ImgBB did not return an image URL.');
  }

  const rawUrl = json.data.display_url || json.data.url || '';
  return rawUrl.replace(/^http:\/\//i, 'https://');
}
