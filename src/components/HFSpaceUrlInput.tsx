import React from 'react';
import { Link2, RotateCcw, Copy } from 'lucide-react';
import { resolveHFSpaceTargets } from '../utils/hfSpaceUrl';

interface HFSpaceUrlInputProps {
  id: string;
  value: string;
  defaultUrl: string;
  onChange: (value: string) => void;
  helperSuffix: string;
  accent?: 'purple' | 'pink' | 'cyan';
}

export const HFSpaceUrlInput: React.FC<HFSpaceUrlInputProps> = ({
  id,
  value,
  defaultUrl,
  onChange,
  helperSuffix,
  accent = 'purple',
}) => {
  const iconColor =
    accent === 'pink' ? 'text-pink-400' : accent === 'cyan' ? 'text-cyan-400' : 'text-purple-400';
  const hoverText =
    accent === 'pink' ? 'hover:text-pink-300' : accent === 'cyan' ? 'hover:text-cyan-300' : 'hover:text-purple-300';
  const focusBorder =
    accent === 'pink' ? 'focus:border-pink-500' : accent === 'cyan' ? 'focus:border-cyan-500' : 'focus:border-purple-500';
  const activeLabelColor =
    accent === 'pink' ? 'text-pink-300' : accent === 'cyan' ? 'text-cyan-300' : 'text-purple-300';

  const handlePaste = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip && clip.trim()) {
        onChange(clip.trim());
      }
    } catch {
      document.getElementById(id)?.focus();
    }
  };

  return (
    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-slate-200 flex items-center space-x-1.5">
          <Link2 className={`h-3.5 w-3.5 ${iconColor}`} />
          <span>Link Hugging Face Space (Cadangan / Pengganti)</span>
        </label>
        {value.trim() !== defaultUrl && (
          <button
            type="button"
            onClick={() => onChange(defaultUrl)}
            className={`text-[11px] text-slate-400 ${hoverText} flex items-center space-x-1 transition`}
            title="Kembalikan ke Space default"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset Default</span>
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={defaultUrl}
          className={`flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none ${focusBorder} transition font-mono`}
        />
        <button
          type="button"
          onClick={handlePaste}
          className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center space-x-1.5 transition shrink-0"
          title="Tempel link Space dari clipboard"
        >
          <Copy className={`h-3.5 w-3.5 ${iconColor}`} />
          <span>Paste</span>
        </button>
      </div>
      <p className="text-[11px] text-slate-500">
        Target aktif:{' '}
        <span className={`${activeLabelColor} font-mono`}>
          {resolveHFSpaceTargets(value, defaultUrl).displayLabel}
        </span>{' '}
        — {helperSuffix}
      </p>
    </div>
  );
};
