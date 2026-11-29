/**
 * Client-side image pre-processor:
 * - Keeps standard JPG/PNG/WebP/GIF files <= 4 MB untouched (preserves GIFs and PNG metadata for AI-art detection).
 * - Automatically resizes (max 1920px) and compresses huge high-res exports (e.g. 15-30 MB Procreate/Photoshop PNGs)
 *   to crisp JPEG (~300-700 KB) so uploads never fail on mobile networks or server size limits.
 */
const STANDARD_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const COMPRESS_THRESHOLD = 4 * 1024 * 1024; // 4 MB
const MAX_DIMENSION = 1920;

export async function prepareImageForUpload(file: File): Promise<File> {
  if (STANDARD_TYPES.has(file.type) && file.size <= COMPRESS_THRESHOLD) {
    return file;
  }

  // Never destroy animated GIFs if under 18 MB
  if (file.type === 'image/gif' && file.size <= 18 * 1024 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
        const ratio = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, '') || 'artwork';
          resolve(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.88
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}
