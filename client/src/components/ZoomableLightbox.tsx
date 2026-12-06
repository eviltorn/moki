import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { haptic } from '../telegram';

interface Props {
  artworks: string[];
  artworkMarks?: Record<string, ('ai' | 'reart' | 'study')[]>;
  initialIndex: number;
  onClose: () => void;
}

export function ZoomableLightbox({ artworks, artworkMarks, initialIndex, onClose }: Props) {
  const [index, setIndex] = useState(initialIndex);
  const [slideDir, setSlideDir] = useState<number>(1);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragX, setDragX] = useState(0);
  const [isAnimating, setIsAnimating] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Gesture refs
  const pinchStartDist = useRef<number | null>(null);
  const pinchStartScale = useRef<number>(1);
  const panStart = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  const total = artworks.length;

  const resetZoom = (animate = false) => {
    setIsAnimating(animate);
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setDragX(0);
  };

  const goNext = () => {
    if (total <= 1) return;
    haptic('light');
    resetZoom(false);
    setSlideDir(1);
    setIndex((i) => (i + 1) % total);
  };

  const goPrev = () => {
    if (total <= 1) return;
    haptic('light');
    resetZoom(false);
    setSlideDir(-1);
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

  // Preload adjacent gallery images so slide transitions never stutter
  useEffect(() => {
    if (total <= 1) return;
    const nextIdx = (index + 1) % total;
    const prevIdx = (index - 1 + total) % total;
    [artworks[nextIdx], artworks[prevIdx]].forEach((src) => {
      if (!src) return;
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    });
  }, [index, total, artworks]);

  const clampOffset = (nx: number, ny: number, targetScale: number) => {
    const img = imgRef.current;
    const box = containerRef.current;
    if (!box || targetScale <= 1) return { x: 0, y: 0 };

    const baseW = img?.offsetWidth || box.clientWidth;
    const baseH = img?.offsetHeight || box.clientHeight;
    // Allow panning freely to inspect every edge and corner when zoomed in
    const maxX = Math.max((baseW * (targetScale - 1)) / 2, (baseW * targetScale - box.clientWidth) / 2 + 40);
    const maxY = Math.max((baseH * (targetScale - 1)) / 2, (baseH * targetScale - box.clientHeight) / 2 + 40);
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny)),
    };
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
      setDragX(0);
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      if (scale > 1.02) {
        panStart.current = { x: t.clientX, y: t.clientY, ox: offset.x, oy: offset.y };
        swipeStart.current = null;
      } else {
        swipeStart.current = { x: t.clientX, y: t.clientY };
        panStart.current = null;
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDist.current !== null) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const nextScale = Math.max(1, Math.min(5, pinchStartScale.current * (dist / pinchStartDist.current)));
      setScale(nextScale);
      setOffset((cur) => clampOffset(cur.x, cur.y, nextScale));
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      if (panStart.current && scale > 1.02) {
        const nx = panStart.current.ox + (t.clientX - panStart.current.x);
        const ny = panStart.current.oy + (t.clientY - panStart.current.y);
        setOffset(clampOffset(nx, ny, scale));
      } else if (swipeStart.current && scale <= 1.02 && total > 1) {
        const dx = t.clientX - swipeStart.current.x;
        setDragX(dx);
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) {
      pinchStartDist.current = null;
      if (scale <= 1.03) {
        setIsAnimating(true);
        setScale(1);
        setOffset({ x: 0, y: 0 });
      }
    }

    if (e.touches.length === 0 && swipeStart.current && scale <= 1.03) {
      const t = e.changedTouches[0];
      const dx = t.clientX - swipeStart.current.x;
      const dy = Math.abs(t.clientY - swipeStart.current.y);
      swipeStart.current = null;

      if (Math.abs(dx) > 55 && dy < 110 && total > 1) {
        setDragX(0);
        if (dx < 0) goNext();
        else goPrev();
      } else {
        setIsAnimating(true);
        setDragX(0);
      }
    }

    if (e.touches.length === 0) {
      panStart.current = null;
    }
  };

  // Desktop mouse pan & wheel zoom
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
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    const nextScale = Math.max(1, Math.min(5, scale + delta));
    setScale(nextScale);
    if (nextScale <= 1.02) {
      setOffset({ x: 0, y: 0 });
    } else {
      setOffset((cur) => clampOffset(cur.x, cur.y, nextScale));
    }
  };

  const slideVariants = {
    enter: (dir: number) => ({ x: dir > 0 ? '100%' : '-100%', opacity: 0.35 }),
    center: { x: 0, opacity: 1 },
    exit: (dir: number) => ({ x: dir > 0 ? '-100%' : '100%', opacity: 0.35 }),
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

      {/* Interactive Zoom / Pan / Smooth Slide Canvas */}
      <div
        ref={containerRef}
        onClick={(e) => e.stopPropagation()}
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
        <AnimatePresence initial={false} custom={slideDir} mode="popLayout">
          <motion.div
            key={index}
            custom={slideDir}
            variants={slideVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-0 flex items-center justify-center p-3"
          >
            {artworks[index]?.toLowerCase().endsWith('.webm') ? (
              <video
                src={artworks[index]}
                autoPlay
                loop
                playsInline
                controls
                onClick={(e) => e.stopPropagation()}
                className="max-w-full max-h-[82%] rounded-xl bg-black/40"
              />
            ) : (
              <img
                ref={imgRef}
                src={artworks[index]}
                alt={`Art ${index + 1}`}
                draggable={false}
                style={{
                  transform: `translate3d(${offset.x + dragX}px, ${offset.y}px, 0) scale(${scale})`,
                  transition: isAnimating ? 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
                }}
                className={`max-w-full max-h-[82%] rounded-xl object-contain will-change-transform ${
                  scale > 1.02 ? 'cursor-grab active:cursor-grabbing' : ''
                }`}
              />
            )}
            {(artworkMarks?.[artworks[index]] ?? []).length > 0 && (
              <div className="absolute bottom-14 left-4 flex flex-wrap gap-1.5 z-20 pointer-events-none">
                {(artworkMarks?.[artworks[index]] ?? []).map((mk) => (
                  <span
                    key={mk}
                    className={`px-2.5 py-1 rounded-full text-xs font-extrabold shadow-lg ${
                      mk === 'ai'
                        ? 'bg-amber-400 text-[#2B243A]'
                        : mk === 'reart'
                        ? 'bg-[#6C53A8] text-white'
                        : 'bg-emerald-500 text-white'
                    }`}
                  >
                    {mk === 'ai' ? 'ШІ' : mk === 'reart' ? 'Реарт' : 'Стадік'}
                  </span>
                ))}
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {/* Prev / Next arrows when not zoomed */}
        {total > 1 && scale <= 1.05 && (
          <>
            <button
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              className="absolute left-2 z-20 w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer backdrop-blur"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              className="absolute right-2 z-20 w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer backdrop-blur"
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
                setSlideDir(idx > index ? 1 : -1);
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
