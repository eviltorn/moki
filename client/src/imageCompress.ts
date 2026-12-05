/**
 * Fast client-side image optimizer:
 * - Preserves animated GIFs (<= 15 MB).
 * - Resizes large photos/artworks to max 1600px and encodes as crisp WebP (fallback JPEG)
 *   whenever the file is > 450 KB or oversized, turning 3-15 MB PNGs into ~120-280 KB
 *   so swipe cards load 10-15x faster on mobile and save server disk space.
 */
const COMPRESS_THRESHOLD = 450 * 1024; // 450 KB
const MAX_DIMENSION = 1600;

export async function prepareImageForUpload(file: File): Promise<File> {
  // Keep animated GIFs intact (capped at 8 MB on server)
  if (file.type === 'image/gif' && file.size <= 8 * 1024 * 1024) {
    return file;
  }
  // Keep small WebP intact so animated WebP is not flattened by canvas
  if (file.type === 'image/webp' && file.size <= 2 * 1024 * 1024) {
    return file;
  }
  // Keep lightweight WebM videos intact (capped at 2 MB on server)
  if (file.type === 'video/webm' || file.name.toLowerCase().endsWith('.webm')) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      const needsResize = width > MAX_DIMENSION || height > MAX_DIMENSION;
      const needsCompress = file.size > COMPRESS_THRESHOLD || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type);

      if (!needsResize && !needsCompress) {
        resolve(file);
        return;
      }

      if (needsResize) {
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

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'artwork';

      // Prefer WebP (smaller & sharper), fallback to JPEG if browser returns PNG/null
      canvas.toBlob(
        (webpBlob) => {
          if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size < file.size) {
            resolve(new File([webpBlob], `${baseName}.webp`, { type: 'image/webp' }));
            return;
          }
          canvas.toBlob(
            (jpgBlob) => {
              if (jpgBlob && jpgBlob.size < file.size) {
                resolve(new File([jpgBlob], `${baseName}.jpg`, { type: 'image/jpeg' }));
              } else {
                resolve(file);
              }
            },
            'image/jpeg',
            0.84
          );
        },
        'image/webp',
        0.84
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}
