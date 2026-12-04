import { useEffect, useRef, useState } from 'react';
import { Check, X, ZoomIn, ZoomOut } from 'lucide-react';

interface Props {
  file: File;
  aspect: number; // e.g. 3 for 3:1 cover, 1 for 1:1 avatar
  outputWidth: number;
  outputHeight: number;
  title: string;
  circle?: boolean;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void;
}

export function ImageCropModal({
  file,
  aspect,
  outputWidth,
  outputHeight,
  title,
  circle = false,
  onCancel,
  onConfirm,
}: Props) {
  const [imgUrl, setImgUrl] = useState<string>('');
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setImgUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleConfirm = () => {
    const img = imgRef.current;
    const frame = frameRef.current;
    if (!img || !frame || !natural) return;

    const frameRect = frame.getBoundingClientRect();
    const baseScale = Math.max(frameRect.width / natural.w, frameRect.height / natural.h);
    const totalScale = baseScale * zoom;

    const displayedW = natural.w * totalScale;
    const displayedH = natural.h * totalScale;

    // Top-left of image relative to frame center
    const imgLeft = frameRect.width / 2 - displayedW / 2 + offset.x;
    const imgTop = frameRect.height / 2 - displayedH / 2 + offset.y;

    const srcX = Math.max(0, -imgLeft / totalScale);
    const srcY = Math.max(0, -imgTop / totalScale);
    const srcW = Math.min(natural.w - srcX, frameRect.width / totalScale);
    const srcH = Math.min(natural.h - srcY, frameRect.height / totalScale);

    const canvas = document.createElement('canvas');
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      onConfirm(file);
      return;
    }

    ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, outputWidth, outputHeight);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          onConfirm(file);
          return;
        }
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
        onConfirm(new File([blob], `${baseName}.webp`, { type: 'image/webp' }));
      },
      'image/webp',
      0.88
    );
  };

  return (
    <div className="fixed inset-0 z-[70] bg-[#1B1626]/90 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-3xl bg-[#2B243A] border border-white/15 p-4 space-y-4 text-[#FBF7F2] shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="text-sm font-extrabold">{title}</div>
          <button
            type="button"
            onClick={onCancel}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="text-[11px] text-white/65">
          Перетягуй зображення, щоб вирівняти, та змінюй масштаб нижче.
        </div>

        {/* Crop Frame */}
        <div className="flex justify-center">
          <div
            ref={frameRef}
            onPointerDown={(e) => {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              dragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                origX: offset.x,
                origY: offset.y,
              };
            }}
            onPointerMove={(e) => {
              if (!dragRef.current) return;
              setOffset({
                x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
                y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
              });
            }}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onPointerCancel={() => {
              dragRef.current = null;
            }}
            style={{ aspectRatio: String(aspect) }}
            className={`relative w-full overflow-hidden bg-[#1F1A2B] border-2 border-[#D7BFE8]/70 touch-none select-none cursor-grab active:cursor-grabbing ${
              circle ? 'max-w-[220px] rounded-full' : 'rounded-2xl'
            }`}
          >
            {imgUrl && (
              <img
                ref={imgRef}
                src={imgUrl}
                alt="Попередній перегляд"
                draggable={false}
                onLoad={(e) => {
                  const el = e.currentTarget;
                  setNatural({ w: el.naturalWidth, h: el.naturalHeight });
                  setZoom(1);
                  setOffset({ x: 0, y: 0 });
                }}
                style={{
                  transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) scale(${zoom})`,
                  minWidth: '100%',
                  minHeight: '100%',
                }}
                className="absolute left-1/2 top-1/2 max-w-none object-cover pointer-events-none select-none"
              />
            )}
          </div>
        </div>

        {/* Zoom Slider */}
        <div className="flex items-center gap-2.5 px-1">
          <ZoomOut className="w-4 h-4 text-white/60 shrink-0" />
          <input
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="flex-1 accent-[#D7BFE8] cursor-pointer"
          />
          <ZoomIn className="w-4 h-4 text-white/60 shrink-0" />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-extrabold cursor-pointer"
          >
            Скасувати
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="py-2.5 rounded-xl bg-[#6C53A8] hover:bg-[#7D63BA] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            Зберегти
          </button>
        </div>
      </div>
    </div>
  );
}
