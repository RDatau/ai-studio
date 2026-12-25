import React, { useEffect, useState } from 'react';
import { Link2, RotateCcw, Copy, History, X } from 'lucide-react';
import { resolveHFSpaceTargets } from '../utils/hfSpaceUrl';

export const MAX_SPACE_HISTORY_URLS = 5;
export const SPACE_HISTORY_EVENT = 'hf-space-url-history-updated';

export interface SpaceHistoryItem {
  url: string;
  label?: string;
}

export const loadSpaceUrlHistory = (storageKey: string): SpaceHistoryItem[] => {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (item): item is SpaceHistoryItem =>
              Boolean(item) && typeof item.url === 'string' && item.url.trim().length > 0
          )
          .slice(0, MAX_SPACE_HISTORY_URLS);
      }
    }
  } catch {}
  return [];
};

const emitHistoryUpdate = (storageKey: string) => {
  try {
    window.dispatchEvent(
      new CustomEvent(SPACE_HISTORY_EVENT, { detail: { storageKey } })
    );
  } catch {}
};

export const pushSpaceUrlHistory = (
  storageKey: string,
  rawUrl: string,
  label?: string
): SpaceHistoryItem[] => {
  const cleaned = rawUrl.trim();
  if (!cleaned) return loadSpaceUrlHistory(storageKey);
  const prev = loadSpaceUrlHistory(storageKey);
  const next: SpaceHistoryItem[] = [
    { url: cleaned, label: label?.trim() || undefined },
    ...prev.filter((item) => item.url !== cleaned),
  ].slice(0, MAX_SPACE_HISTORY_URLS);
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {}
  emitHistoryUpdate(storageKey);
  return next;
};

export const removeSpaceUrlHistory = (
  storageKey: string,
  urlToRemove: string
): SpaceHistoryItem[] => {
  const prev = loadSpaceUrlHistory(storageKey);
  const next = prev.filter((item) => item.url !== urlToRemove);
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {}
  emitHistoryUpdate(storageKey);
  return next;
};

export const clearSpaceUrlHistory = (storageKey: string): void => {
  try {
    localStorage.removeItem(storageKey);
  } catch {}
  emitHistoryUpdate(storageKey);
};

interface HFSpaceUrlInputProps {
  id: string;
  value: string;
  defaultUrl: string;
  onChange: (value: string) => void;
  helperSuffix: string;
  accent?: 'purple' | 'pink' | 'cyan';
  historyKey?: string;
  displayLabelOverride?: string;
}

export const HFSpaceUrlInput: React.FC<HFSpaceUrlInputProps> = ({
  id,
  value,
  defaultUrl,
  onChange,
  helperSuffix,
  accent = 'purple',
  historyKey,
  displayLabelOverride,
}) => {
  const [historyItems, setHistoryItems] = useState<SpaceHistoryItem[]>(() =>
    historyKey ? loadSpaceUrlHistory(historyKey) : []
  );

  useEffect(() => {
    if (!historyKey) {
      setHistoryItems([]);
      return;
    }
    setHistoryItems(loadSpaceUrlHistory(historyKey));

    const handleUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ storageKey?: string }>).detail;
      if (!detail || detail.storageKey === historyKey) {
        setHistoryItems(loadSpaceUrlHistory(historyKey));
      }
    };
    window.addEventListener(SPACE_HISTORY_EVENT, handleUpdate);
    return () => window.removeEventListener(SPACE_HISTORY_EVENT, handleUpdate);
  }, [historyKey]);

  const iconColor =
    accent === 'pink' ? 'text-pink-400' : accent === 'cyan' ? 'text-cyan-400' : 'text-purple-400';
  const hoverText =
    accent === 'pink' ? 'hover:text-pink-300' : accent === 'cyan' ? 'hover:text-cyan-300' : 'hover:text-purple-300';
  const groupHoverText =
    accent === 'pink'
      ? 'group-hover:text-pink-300'
      : accent === 'cyan'
      ? 'group-hover:text-cyan-300'
      : 'group-hover:text-purple-300';
  const focusBorder =
    accent === 'pink' ? 'focus:border-pink-500' : accent === 'cyan' ? 'focus:border-cyan-500' : 'focus:border-purple-500';
  const activeLabelColor =
    accent === 'pink' ? 'text-pink-300' : accent === 'cyan' ? 'text-cyan-300' : 'text-purple-300';

  const getShortLabel = (rawUrl: string) => {
    try {
      return resolveHFSpaceTargets(rawUrl, defaultUrl).displayLabel;
    } catch {
      return rawUrl.replace(/^https?:\/\/huggingface\.co\/spaces\//i, '');
    }
  };

  const recordUrl = (rawUrl: string) => {
    if (!historyKey) return;
    const cleaned = rawUrl.trim();
    if (!cleaned) return;
    pushSpaceUrlHistory(historyKey, cleaned, getShortLabel(cleaned));
  };

  const handlePaste = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip && clip.trim()) {
        const cleaned = clip.trim();
        onChange(cleaned);
        recordUrl(cleaned);
      }
    } catch {
      document.getElementById(id)?.focus();
    }
  };

  const activeDisplayLabel =
    displayLabelOverride ?? resolveHFSpaceTargets(value, defaultUrl).displayLabel;

  return (
    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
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

      {historyKey && historyItems.length > 0 && (
        <div className="space-y-1.5 bg-slate-900/50 border border-slate-800/80 rounded-lg p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
              <History className={`h-3 w-3 ${iconColor}`} />
              <span>History URL ({historyItems.length}/{MAX_SPACE_HISTORY_URLS})</span>
            </span>
            <button
              type="button"
              onClick={() => clearSpaceUrlHistory(historyKey)}
              className="text-[10px] text-slate-500 hover:text-red-300 transition"
              title="Hapus semua riwayat URL"
            >
              Hapus
            </button>
          </div>
          <div className="space-y-1">
            {historyItems.map((item) => (
              <div
                key={item.url}
                className="flex items-center gap-1.5 rounded-md bg-slate-950/90 hover:bg-slate-800/90 border border-slate-800 px-2 py-1 transition group"
              >
                <button
                  type="button"
                  onClick={() => {
                    onChange(item.url);
                    pushSpaceUrlHistory(historyKey, item.url, item.label || getShortLabel(item.url));
                  }}
                  className="flex-1 min-w-0 text-left"
                  title={item.url}
                >
                  <div className={`text-[11px] font-medium text-slate-200 ${groupHoverText} truncate transition`}>
                    {item.label || getShortLabel(item.url)}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 truncate">
                    {item.url}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => removeSpaceUrlHistory(historyKey, item.url)}
                  className="p-1 rounded text-slate-500 hover:text-red-300 hover:bg-slate-700/60 transition shrink-0"
                  title="Hapus URL ini dari history"
                  aria-label={`Hapus ${item.url} dari history`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => recordUrl(value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              recordUrl(value);
            }
          }}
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
          {activeDisplayLabel}
        </span>{' '}
        — {helperSuffix}
      </p>
    </div>
  );
};
