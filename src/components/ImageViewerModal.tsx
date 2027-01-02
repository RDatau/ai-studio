import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Download,
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useBlobMediaUrl } from '../utils/mediaBlobUrl';

export interface ViewerMediaItem {
  url?: string;
  blob?: Blob;
  type: 'image' | 'video';
  label?: string;
}

interface ImageViewerModalProps {
  media: ViewerMediaItem | null;
  items?: ViewerMediaItem[];
  currentIndex?: number;
  onNavigate?: (nextIndex: number) => void;
  onClose: () => void;
  onDownload: (url: string | undefined, type: 'image' | 'video', index?: number, blob?: Blob) => void;
}

export const ImageViewerModal: React.FC<ImageViewerModalProps> = ({
  media,
  items,
  currentIndex,
  onNavigate,
  onClose,
  onDownload,
}) => {
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);

  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const touchPinchDistRef = useRef<number | null>(null);
  const touchSwipeStartRef = useRef<{ x: number; y: number; time: number; locked: 'h' | 'v' | null } | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const hasGallery =
    Boolean(items && items.length > 1) &&
    typeof currentIndex === 'number' &&
    currentIndex >= 0 &&
    currentIndex < (items?.length || 0) &&
    typeof onNavigate === 'function';

  const activeMedia: ViewerMediaItem | null =
    hasGallery && items && typeof currentIndex === 'number'
      ? items[currentIndex]
      : media;

  const canGoPrev = hasGallery && typeof currentIndex === 'number' && currentIndex > 0;
  const canGoNext =
    hasGallery &&
    items !== undefined &&
    typeof currentIndex === 'number' &&
    currentIndex < items.length - 1;

  const goPrev = useCallback(() => {
    if (canGoPrev && typeof currentIndex === 'number' && onNavigate) {
      onNavigate(currentIndex - 1);
    }
  }, [canGoPrev, currentIndex, onNavigate]);

  const goNext = useCallback(() => {
    if (canGoNext && typeof currentIndex === 'number' && onNavigate) {
      onNavigate(currentIndex + 1);
    }
  }, [canGoNext, currentIndex, onNavigate]);

  const resolvedVideoUrl = useBlobMediaUrl(
    activeMedia?.type === 'video' ? (activeMedia.blob || activeMedia.url) : null,
    Boolean(activeMedia && activeMedia.type === 'video')
  );

  // Reset zoom, pan & swipe offset whenever the active media changes
  useEffect(() => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
    setSwipeOffsetX(0);
    setIsDragging(false);
    setIsSwiping(false);
  }, [activeMedia?.url, activeMedia?.blob, currentIndex]);

  const handleZoom = useCallback((delta: number) => {
    setScale(prev => {
      const nextScale = Math.min(Math.max(prev + delta, 0.5), 6);
      if (nextScale <= 1) setPosition({ x: 0, y: 0 });
      return nextScale;
    });
  }, []);

  const handleReset = useCallback(() => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  }, []);

  const handleDoubleClick = () => {
    if (activeMedia?.type !== 'image') return;
    if (scale > 1.05) {
      handleReset();
    } else {
      setScale(2);
      setPosition({ x: 0, y: 0 });
    }
  };

  // Keyboard shortcuts (Left/Right arrow, Escape, +/-/0 for zoom)
  useEffect(() => {
    if (!activeMedia) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft') {
        if (hasGallery) {
          e.preventDefault();
          goPrev();
        }
      } else if (e.key === 'ArrowRight') {
        if (hasGallery) {
          e.preventDefault();
          goNext();
        }
      } else if (activeMedia.type === 'image') {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          handleZoom(0.25);
        } else if (e.key === '-') {
          e.preventDefault();
          handleZoom(-0.25);
        } else if (e.key === '0') {
          e.preventDefault();
          handleReset();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeMedia, hasGallery, goPrev, goNext, onClose, handleZoom, handleReset]);

  // Wheel event for direct scroll zooming on images
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !activeMedia || activeMedia.type !== 'image') return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const zoomFactor = e.deltaY < 0 ? 0.2 : -0.2;
      setScale(prev => {
        const nextScale = Math.min(Math.max(prev + zoomFactor, 0.5), 6);
        if (nextScale <= 1) setPosition({ x: 0, y: 0 });
        return nextScale;
      });
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [activeMedia?.type]);

  // Mouse pan (when zoomed in) & backdrop click-to-close
  const handleMouseDown = (e: React.MouseEvent) => {
    pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
    if (activeMedia?.type !== 'image' || scale <= 1.05) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX - position.x, y: e.clientY - position.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || activeMedia?.type !== 'image' || scale <= 1.05) return;
    setPosition({
      x: e.clientX - dragStartRef.current.x,
      y: e.clientY - dragStartRef.current.y,
    });
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    const down = pointerDownPosRef.current;
    pointerDownPosRef.current = null;
    setIsDragging(false);

    // Close when clicking empty dark backdrop (not dragging, not clicking controls/media)
    if (
      down &&
      e.target === containerRef.current &&
      Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6
    ) {
      onClose();
    }
  };

  // Touch handling: pinch-zoom & pan (when zoomed in) + horizontal swipe prev/next (when unzoomed or video)
  const handleTouchStart = (e: React.TouchEvent) => {
    if (!activeMedia) return;

    if (e.touches.length === 2 && activeMedia.type === 'image') {
      setIsDragging(false);
      setIsSwiping(false);
      setSwipeOffsetX(0);
      touchSwipeStartRef.current = null;
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      touchPinchDistRef.current = dist;
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      if (activeMedia.type === 'image' && scale > 1.05) {
        setIsDragging(true);
        dragStartRef.current = {
          x: t.clientX - position.x,
          y: t.clientY - position.y,
        };
      } else if (hasGallery) {
        touchSwipeStartRef.current = {
          x: t.clientX,
          y: t.clientY,
          time: performance.now(),
          locked: null,
        };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!activeMedia) return;

    if (e.touches.length === 2 && activeMedia.type === 'image' && touchPinchDistRef.current !== null) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const factor = (dist - touchPinchDistRef.current) * 0.01;
      touchPinchDistRef.current = dist;
      setScale(prev => {
        const nextScale = Math.min(Math.max(prev + factor, 0.5), 6);
        if (nextScale <= 1) setPosition({ x: 0, y: 0 });
        return nextScale;
      });
      return;
    }

    if (e.touches.length !== 1) return;
    const t = e.touches[0];

    if (isDragging && activeMedia.type === 'image' && scale > 1.05) {
      setPosition({
        x: t.clientX - dragStartRef.current.x,
        y: t.clientY - dragStartRef.current.y,
      });
      return;
    }

    const swipe = touchSwipeStartRef.current;
    if (swipe && hasGallery) {
      const dx = t.clientX - swipe.x;
      const dy = t.clientY - swipe.y;

      if (!swipe.locked) {
        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
          swipe.locked = Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v';
        }
      }

      if (swipe.locked === 'h') {
        setIsSwiping(true);
        // Apply rubber-band resistance at the first/last item
        const atBlockedEdge = (dx > 0 && !canGoPrev) || (dx < 0 && !canGoNext);
        setSwipeOffsetX(atBlockedEdge ? dx * 0.25 : dx);
      }
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
    touchPinchDistRef.current = null;

    const swipe = touchSwipeStartRef.current;
    touchSwipeStartRef.current = null;

    if (swipe && swipe.locked === 'h') {
      const elapsed = performance.now() - swipe.time;
      const effectiveDx = swipeOffsetX;
      // Threshold accounts for resistance-damped edges automatically (blocked edges won't navigate)
      const isStrongSwipe = Math.abs(effectiveDx) >= 60;
      const isQuickFlick = Math.abs(effectiveDx) >= 32 && elapsed < 250;

      if ((isStrongSwipe || isQuickFlick) && effectiveDx < 0 && canGoNext) {
        setSwipeOffsetX(0);
        setIsSwiping(false);
        goNext();
        return;
      }
      if ((isStrongSwipe || isQuickFlick) && effectiveDx > 0 && canGoPrev) {
        setSwipeOffsetX(0);
        setIsSwiping(false);
        goPrev();
        return;
      }
    }

    setSwipeOffsetX(0);
    setIsSwiping(false);
  };

  if (!activeMedia) return null;

  return (
    <div className="dark-surface fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 select-none">
      <div
        ref={containerRef}
        className="relative w-full h-full flex items-center justify-center overflow-hidden touch-none"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          setIsDragging(false);
          pointerDownPosRef.current = null;
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onDoubleClick={handleDoubleClick}
      >
        <div
          className={`origin-center ${isSwiping || isDragging ? '' : 'transition-transform duration-200 ease-out'}`}
          style={{
            transform: `translate(${position.x + swipeOffsetX}px, ${position.y}px) scale(${scale})`,
            cursor:
              activeMedia.type === 'image' && scale > 1.05
                ? isDragging
                  ? 'grabbing'
                  : 'grab'
                : 'default',
          }}
        >
          {activeMedia.type === 'video' ? (
            <video
              key={resolvedVideoUrl || activeMedia.url || currentIndex}
              src={resolvedVideoUrl || activeMedia.url}
              controls
              autoPlay
              loop
              playsInline
              className="max-w-full max-h-[90vh] object-contain rounded-xl shadow-2xl pointer-events-auto"
            />
          ) : (
            <img
              key={activeMedia.url || currentIndex}
              src={activeMedia.url}
              alt="Fullscreen preview"
              draggable={false}
              className="max-w-full max-h-[90vh] object-contain rounded-xl shadow-2xl pointer-events-none"
            />
          )}
        </div>
      </div>

      {/* Top Left Index Counter & Badge (Gallery Navigation) */}
      {hasGallery && typeof currentIndex === 'number' && items && (
        <div className="absolute top-4 left-4 flex items-center gap-2 z-20">
          <div className="px-3 py-1.5 bg-slate-900/85 backdrop-blur-lg border border-slate-700/80 rounded-xl text-xs sm:text-sm font-mono font-semibold text-slate-100 shadow-lg">
            {currentIndex + 1} / {items.length}
          </div>
          {activeMedia.label && (
            <span className="hidden sm:inline-block px-2.5 py-1 bg-slate-900/75 backdrop-blur border border-slate-700/70 rounded-lg text-[10px] font-bold uppercase tracking-wider text-slate-300">
              {activeMedia.label}
            </span>
          )}
        </div>
      )}

      {/* Left / Right Arrow Navigation Buttons */}
      {hasGallery && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            disabled={!canGoPrev}
            className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 z-20 p-2.5 sm:p-3 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-slate-100 shadow-2xl backdrop-blur-md transition active:scale-95 disabled:opacity-25 disabled:cursor-not-allowed disabled:hover:bg-slate-900/80"
            title="Sebelumnya (←)"
            aria-label="Sebelumnya"
          >
            <ChevronLeft className="h-5 w-5 sm:h-6 sm:w-6" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            disabled={!canGoNext}
            className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 z-20 p-2.5 sm:p-3 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-slate-100 shadow-2xl backdrop-blur-md transition active:scale-95 disabled:opacity-25 disabled:cursor-not-allowed disabled:hover:bg-slate-900/80"
            title="Berikutnya (→)"
            aria-label="Berikutnya"
          >
            <ChevronRight className="h-5 w-5 sm:h-6 sm:w-6" />
          </button>
        </>
      )}

      {/* Floating Toolbar: Zoom Controls for Images */}
      {activeMedia.type === 'image' && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-slate-900/90 backdrop-blur-lg rounded-full px-4 py-2 border border-slate-700/80 shadow-2xl z-20">
          <button
            onClick={() => handleZoom(-0.2)}
            className="p-2 hover:bg-slate-800 text-slate-200 hover:text-white rounded-full transition active:scale-95"
            title="Zoom Out (-)"
          >
            <ZoomOut className="h-4 w-4" />
          </button>

          <span className="text-xs font-mono font-bold text-slate-200 w-14 text-center select-none">
            {Math.round(scale * 100)}%
          </span>

          <button
            onClick={() => handleZoom(0.2)}
            className="p-2 hover:bg-slate-800 text-slate-200 hover:text-white rounded-full transition active:scale-95"
            title="Zoom In (+)"
          >
            <ZoomIn className="h-4 w-4" />
          </button>

          <div className="w-px h-5 bg-slate-700 mx-1" />

          <button
            onClick={handleReset}
            className="px-3 py-1 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 rounded-full transition active:scale-95 flex items-center gap-1.5"
            title="Reset Zoom & Position"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        </div>
      )}

      {/* Top Right Action Buttons (Download & Close) */}
      <div className="absolute top-4 right-4 flex items-center space-x-2 sm:space-x-3 z-20">
        <button
          onClick={() => onDownload(activeMedia.url, activeMedia.type, currentIndex, activeMedia.blob)}
          className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs sm:text-sm font-semibold rounded-xl flex items-center space-x-2 shadow-lg transition active:scale-95"
        >
          <Download className="h-4 w-4" />
          <span>Download</span>
        </button>
        <button
          onClick={onClose}
          className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl transition shadow-lg active:scale-95"
          title="Tutup Preview (Esc)"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
};
