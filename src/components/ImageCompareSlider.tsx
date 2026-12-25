import React, { useState, useRef, useCallback } from 'react';
import { MoveHorizontal } from 'lucide-react';

interface ImageCompareSliderProps {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel?: string;
  afterLabel?: string;
}

export const ImageCompareSlider: React.FC<ImageCompareSliderProps> = ({
  beforeSrc,
  afterSrc,
  beforeLabel = 'Bicubic',
  afterLabel = 'Steppe',
}) => {
  const [position, setPosition] = useState(50);
  const [isDragging, setIsDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const updateFromClientX = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.min(100, Math.max(0, pct)));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  return (
    <div className="space-y-2.5 w-full">
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative w-full aspect-[4/3] sm:aspect-auto sm:h-[480px] rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 shadow-2xl select-none touch-none cursor-ew-resize"
        style={{
          backgroundImage:
            'linear-gradient(45deg, rgba(56,56,64,0.45) 25%, transparent 25%), linear-gradient(-45deg, rgba(56,56,64,0.45) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(56,56,64,0.45) 75%), linear-gradient(-45deg, transparent 75%, rgba(56,56,64,0.45) 75%)',
          backgroundSize: '24px 24px',
          backgroundPosition: '0 0, 0 12px, 12px -12px, -12px 0',
        }}
      >
        {/* After image (Steppe) - full base layer */}
        <img
          src={afterSrc}
          alt={afterLabel}
          draggable={false}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none"
        />

        {/* Before image (Bicubic) - clipped left side */}
        <img
          src={beforeSrc}
          alt={beforeLabel}
          draggable={false}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        />

        {/* Corner Labels */}
        <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-slate-950/80 border border-slate-700/80 text-[11px] font-semibold text-slate-200 backdrop-blur pointer-events-none">
          {beforeLabel}
        </span>
        <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-cyan-950/80 border border-cyan-500/40 text-[11px] font-semibold text-cyan-200 backdrop-blur pointer-events-none">
          {afterLabel}
        </span>

        {/* Divider line & handle */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-white/90 shadow-[0_0_10px_rgba(0,0,0,0.6)] pointer-events-none"
          style={{ left: `${position}%` }}
        >
          <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-9 h-9 rounded-full bg-slate-900/95 border-2 border-cyan-400 text-cyan-300 shadow-lg flex items-center justify-center">
            <MoveHorizontal className="h-4 w-4" />
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3 px-1">
        <span className="text-[11px] text-slate-400 font-medium shrink-0">{beforeLabel}</span>
        <input
          type="range"
          min={0}
          max={100}
          step={0.5}
          value={position}
          onChange={(e) => setPosition(Number(e.target.value))}
          aria-label="Comparison slider"
          className="flex-1 accent-cyan-500 cursor-pointer"
        />
        <span className="text-[11px] text-cyan-300 font-medium shrink-0">{afterLabel}</span>
      </div>
    </div>
  );
};
