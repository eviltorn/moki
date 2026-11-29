import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { haptic } from '../telegram';

interface Props {
  artworks: string[];
  initialIndex: number;
  onClose: () => void;
}

export function ZoomableLightbox({ artworks, initialIndex, onClose }: Props) {
  const [index, setIndex] = useState(initialIndex);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isAnimating, setIsAnimating] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Gesture refs
  const pinchStartDist = useRef<number | null>(null);
  const pinchStartScale = useRef<number>(1);
  const panStart = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const swipeStart = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastTapTime = useRef<number>(0);

  const total = artworks.length;

  const resetZoom = (animate = false) => {
    setIsAnimating(animate);
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const goNext = () => {
    if (total <= 1) return;
    haptic('light');
    resetZoom(false);
    setIndex((i) => (i + 1) % total);
  };

  const goPrev = () => {
    if (total <= 1) return;
    haptic('light');
    resetZoom(false);
    setIndex((i) => (i - 1 + total) % total);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total]);

  const clampOffset = (nx: number, ny: number, targetScale: number) => {
    const img = imgRef.current;
    const box = containerRef.current;
    if (!img || !box || targetScale <= 1) return { x: 0, y: 0 };

    const baseW = img.offsetWidth;
    const baseH = img.offsetHeight;
    const maxX = Math.max(0, (baseW * targetScale - box.clientWidth) / 2);
    const maxY = Math.max(0, (baseH * targetScale - box.clientHeight) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny)),
    };
  };

  const getOriginalPixelScale = () => {
    const img = imgRef.current;
    if (!img || !img.offsetWidth || !img.offsetHeight) return 2.5;
    const dpr = window.devicePixelRatio || 1;
    // Scale needed so 1 CSS pixel roughly matches 1 original image pixel
    const ratioW = img.naturalWidth / (img.offsetWidth * dpr);
    const ratioH = img.naturalHeight / (img.offsetHeight * dpr);
    const orig = Math.max(ratioW, ratioH);
    // Ensure a noticeable zoom even on smaller images, cap at 6x
    return Math.max(2, Math.min(6, orig > 1.25 ? orig : 2.5));
  };

  const toggleDoubleTapZoom = (clientX: number, clientY: number) => {
    haptic('light');
    setIsAnimating(true);
    if (scale > 1.05) {
      setScale(1);
      setOffset({ x: 0, y: 0 });
      return;
    }

    const targetScale = getOriginalPixelScale();
    const box = containerRef.current;
    if (box) {
      const rect = box.getBoundingClientRect();
      const dx = clientX - (rect.left + rect.width / 2);
      const dy = clientY - (rect.top + rect.height / 2);
      const nextOffset = clampOffset(-dx * (targetScale - 1), -dy * (targetScale - 1), targetScale);
      setScale(targetScale);
      setOffset(nextOffset);
    } else {
      setScale(targetScale);
      setOffset({ x: 0, y: 0 });
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    setIsAnimating(false);
    if (e.touches.length === 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      pinchStartDist.current = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      pinchStartScale.current = scale;
      panStart.current = null;
      swipeStart.current = null;
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      const now = Date.now();
      if (now - lastTapTime.current < 280) {
        lastTapTime.current = 0;
        toggleDoubleTapZoom(t.clientX, t.clientY);
        return;
      }
      lastTapTime.current = now;

      if (scale > 1.02) {
        panStart.current = { x: t.clientX, y: t.clientY, ox: offset.x, oy: offset.y };
        swipeStart.current = null;
      } else {
        swipeStart.current = { x: t.clientX, y: t.clientY, time: now };
        panStart.current = null;
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDist.current !== null) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const maxScale = Math.max(4, getOriginalPixelScale() * 1.5);
      const nextScale = Math.max(1, Math.min(maxScale, pinchStartScale.current * (dist / pinchStartDist.current)));
      setScale(nextScale);
      setOffset((cur) => clampOffset(cur.x, cur.y, nextScale));
      return;
    }

    if (e.touches.length === 1 && panStart.current && scale > 1.02) {
      const t = e.touches[0];
      const nx = panStart.current.ox + (t.clientX - panStart.current.x);
      const ny = panStart.current.oy + (t.clientY - panStart.current.y);
      setOffset(clampOffset(nx, ny, scale));
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) {
      pinchStartDist.current = null;
      if (scale <= 1.03) {
        resetZoom(true);
      }
    }

    if (e.touches.length === 0 && swipeStart.current && scale <= 1.03) {
      const t = e.changedTouches[0];
      const dx = t.clientX - swipeStart.current.x;
      const dy = Math.abs(t.clientY - swipeStart.current.y);
      if (Math.abs(dx) > 55 && dy < 90) {
        if (dx < 0) goNext();
        else goPrev();
      }
      swipeStart.current = null;
    }

    if (e.touches.length === 0) {
      panStart.current = null;
    }
  };

  // Desktop mouse pan & double-click
  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale <= 1.02) return;
    setIsAnimating(false);
    panStart.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!panStart.current || scale <= 1.02) return;
    const nx = panStart.current.ox + (e.clientX - panStart.current.x);
    const ny = panStart.current.oy + (e.clientY - panStart.current.y);
    setOffset(clampOffset(nx, ny, scale));
  };

  const handleMouseUp = () => {
    panStart.current = null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    setIsAnimating(false);
    const maxScale = Math.max(4, getOriginalPixelScale() * 1.5);
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    const nextScale = Math.max(1, Math.min(maxScale, scale + delta));
    setScale(nextScale);
    if (nextScale <= 1.02) {
      setOffset({ x: 0, y: 0 });
    } else {
      setOffset((cur) => clampOffset(cur.x, cur.y, nextScale));
    }
  };

  return (
    <div
      onClick={() => {
        if (scale <= 1.02) onClose();
      }}
      className="absolute inset-0 z-50 bg-black/95 flex flex-col items-center justify-center select-none overflow-hidden"
    >
      {/* Top bar: counter + zoom pill + close */}
      <div className="absolute top-3 inset-x-4 z-20 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur text-white text-xs font-extrabold">
            {index + 1} / {total}
          </span>
          {scale > 1.05 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                resetZoom(true);
              }}
              className="px-2.5 py-1 rounded-full bg-[#FF4F79]/85 text-white text-xs font-extrabold cursor-pointer"
            >
              {scale.toFixed(1)}x ↺
            </button>
          )}
        </div>

        <button
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Interactive Zoom/Pan/Swipe Canvas */}
      <div
        ref={containerRef}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => toggleDoubleTapZoom(e.clientX, e.clientY)}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        style={{ touchAction: 'none' }}
        className="relative w-full h-full flex items-center justify-center overflow-hidden p-3"
      >
        <img
          ref={imgRef}
          key={index}
          src={artworks[index]}
          alt={`Art ${index + 1}`}
          draggable={false}
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
            transition: isAnimating ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
          }}
          className={`max-w-full max-h-[82%] rounded-xl object-contain will-change-transform ${
            scale > 1.02 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
          }`}
        />

        {/* Prev / Next arrows when not zoomed */}
        {total > 1 && scale <= 1.05 && (
          <>
            <button
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              className="absolute left-2 w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer backdrop-blur"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              className="absolute right-2 w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer backdrop-blur"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}
      </div>

      {/* Bottom dots */}
      {total > 1 && scale <= 1.05 && (
        <div className="absolute bottom-5 flex items-center gap-1.5 z-20" onClick={(e) => e.stopPropagation()}>
          {artworks.map((_, idx) => (
            <button
              key={idx}
              onClick={() => {
                resetZoom(false);
                setIndex(idx);
              }}
              className={`h-2 rounded-full transition-all cursor-pointer ${
                idx === index ? 'w-6 bg-[#D7BFE8]' : 'w-2 bg-white/35 hover:bg-white/60'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
