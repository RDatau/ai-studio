import React, { useState, useMemo, useEffect } from 'react';
import {
  Compass,
  Copy,
  RefreshCw,
  Play,
  Bookmark,
  BookmarkCheck,
  Trash2,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  Maximize2,
  Layers,
  Film,
  ZoomIn,
  FileText,
  Upload,
  RotateCcw,
  Check,
  AlertCircle,
  Plus,
  History,
  X,
} from 'lucide-react';
import {
  inspectUniversalSpace,
  fetchSpaceAppPy,
  runUniversalEndpoint,
  LoadedUniversalSpace,
  UniversalParameterSchema,
  UniversalRunOutputItem,
  UniversalRunResult,
} from '../services/universalSpaceService';
import { ImageCompareSlider } from './ImageCompareSlider';
import { useBlobMediaUrl } from '../utils/mediaBlobUrl';
import { SPACE_HISTORY_EVENT } from './HFSpaceUrlInput';

const STORAGE_URL_KEY = 'universal_space_last_url';
const STORAGE_BOOKMARKS_KEY = 'universal_space_bookmarks';
const STORAGE_HISTORY_KEY = 'universal_space_url_history';
const MAX_HISTORY_URLS = 5;

interface SavedBookmark {
  url: string;
  title: string;
}

interface UrlHistoryItem {
  url: string;
  title?: string;
}

interface UniversalSpaceTabProps {
  getTokens: () => string[];
  onSendToEdit: (dataUrl: string) => void;
  onSendToVideo: (dataUrl: string) => void;
  onSendToUpscale: (dataUrl: string) => void;
  onOpenFullscreen: (media: { url?: string; blob?: Blob; type: 'image' | 'video' }) => void;
  onDownloadMedia: (url: string | undefined, type: 'image' | 'video', index?: number, blob?: Blob) => void;
  onSaveToGallery: (item: {
    type: 'generate' | 'edit' | 'video' | 'upscale';
    imageUrl?: string;
    videoBlob?: Blob;
    videoUrl?: string;
    prompt: string;
    seed: number;
    usedTokenMasked: string;
  }) => Promise<void>;
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

const MediaFilePreview: React.FC<{
  value: File | Blob | string | null;
  kind: 'image' | 'video' | 'audio' | 'file';
  onClear: () => void;
}> = ({ value, kind, onClear }) => {
  const src = useBlobMediaUrl(value, Boolean(value));
  const label = value instanceof File ? value.name : kind.toUpperCase();

  if (!value) return null;

  return (
    <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-2 relative">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-mono text-slate-300 truncate">{label}</span>
        <button
          type="button"
          onClick={onClear}
          className="p-1 bg-red-600/80 hover:bg-red-500 text-white rounded-md transition shrink-0"
          title="Hapus file"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      {kind === 'image' && src && (
        <img src={src} alt={label} className="w-full max-h-48 object-contain rounded-lg bg-slate-900" />
      )}
      {kind === 'video' && src && (
        <video src={src} controls className="w-full max-h-48 rounded-lg bg-black" />
      )}
      {kind === 'audio' && src && <audio src={src} controls className="w-full h-9" />}
    </div>
  );
};

const GalleryInputGrid: React.FC<{
  files: File[];
  onAdd: (newFiles: File[]) => void;
  onRemove: (idx: number) => void;
}> = ({ files, onAdd, onRemove }) => {
  const [urls, setUrls] = useState<string[]>([]);

  useEffect(() => {
    const created = files.map((f) => URL.createObjectURL(f));
    setUrls(created);
    return () => {
      created.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [files]);

  return (
    <div className="grid grid-cols-3 gap-2">
      {files.map((file, idx) => (
        <div
          key={`${file.name}-${idx}`}
          className="relative aspect-square rounded-lg overflow-hidden bg-slate-950 border border-slate-800"
        >
          {urls[idx] && <img src={urls[idx]} alt={file.name} className="w-full h-full object-cover" />}
          <button
            type="button"
            onClick={() => onRemove(idx)}
            className="absolute top-1 right-1 p-1 bg-red-600 text-white rounded"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      ))}
      <label className="aspect-square rounded-lg border border-dashed border-slate-700 hover:border-amber-500 bg-slate-950/60 flex flex-col items-center justify-center cursor-pointer transition text-slate-400 hover:text-amber-300">
        <Plus className="h-5 w-5" />
        <span className="text-[10px] mt-1">Add</span>
        <input
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length > 0) onAdd(list);
            e.target.value = '';
          }}
        />
      </label>
    </div>
  );
};

const OutputCard: React.FC<{
  item: UniversalRunOutputItem;
  spaceTitle: string;
  usedTokenMasked: string;
  onSendToEdit: (dataUrl: string) => void;
  onSendToVideo: (dataUrl: string) => void;
  onSendToUpscale: (dataUrl: string) => void;
  onOpenFullscreen: (media: { url?: string; blob?: Blob; type: 'image' | 'video' }) => void;
  onDownloadMedia: (url: string | undefined, type: 'image' | 'video', index?: number, blob?: Blob) => void;
  onSaveToGallery: UniversalSpaceTabProps['onSaveToGallery'];
}> = ({
  item,
  spaceTitle,
  usedTokenMasked,
  onSendToEdit,
  onSendToVideo,
  onSendToUpscale,
  onOpenFullscreen,
  onDownloadMedia,
  onSaveToGallery,
}) => {
  const [savedNotice, setSavedNotice] = useState(false);
  const compLower = item.componentType.toLowerCase();

  const resolvedMediaUrl = useBlobMediaUrl(item.resolvedBlob || item.resolvedUrl, Boolean(item.resolvedBlob || item.resolvedUrl));
  const pairBeforeUrl = useBlobMediaUrl(item.pair?.[0]?.blob || item.pair?.[0]?.url, Boolean(item.pair?.[0]));
  const pairAfterUrl = useBlobMediaUrl(item.pair?.[1]?.blob || item.pair?.[1]?.url, Boolean(item.pair?.[1]));

  const getDataUrl = async (blob?: Blob, fallbackUrl?: string): Promise<string | null> => {
    if (blob) return await blobToDataUrl(blob);
    if (!fallbackUrl) return null;
    if (fallbackUrl.startsWith('data:')) return fallbackUrl;
    try {
      const resp = await fetch(fallbackUrl);
      const b = await resp.blob();
      return await blobToDataUrl(b);
    } catch {
      return null;
    }
  };

  const handleSave = async (kind: 'image' | 'video', blob?: Blob, url?: string) => {
    if (kind === 'video') {
      await onSaveToGallery({
        type: 'video',
        videoBlob: blob,
        videoUrl: blob ? undefined : url,
        prompt: `${spaceTitle} · ${item.label}`,
        seed: 0,
        usedTokenMasked,
      });
    } else {
      const dataUrl = await getDataUrl(blob, url);
      if (!dataUrl) {
        alert('Gagal mengonversi gambar untuk disimpan ke Gallery.');
        return;
      }
      await onSaveToGallery({
        type: 'generate',
        imageUrl: dataUrl,
        prompt: `${spaceTitle} · ${item.label}`,
        seed: 0,
        usedTokenMasked,
      });
    }
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const downloadGenericFile = () => {
    const filename = (item.raw?.orig_name as string) || `${item.label.replace(/\s+/g, '_').toLowerCase()}`;
    if (item.resolvedBlob) {
      const blobUrl = URL.createObjectURL(item.resolvedBlob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } else if (item.resolvedUrl) {
      const a = document.createElement('a');
      a.href = item.resolvedUrl;
      a.download = filename;
      a.target = '_blank';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  return (
    <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-amber-300">{item.label}</span>
        <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
          {item.componentType}
        </span>
      </div>

      {/* ImageSlider output */}
      {compLower === 'imageslider' && pairBeforeUrl && pairAfterUrl ? (
        <ImageCompareSlider
          beforeSrc={pairBeforeUrl}
          afterSrc={pairAfterUrl}
          beforeLabel="Before"
          afterLabel="After"
        />
      ) : compLower.includes('gallery') && Array.isArray(item.galleryItems) ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {item.galleryItems.map((gItem, idx) => (
            <GalleryOutputCell
              key={idx}
              entry={gItem}
              onFullscreen={() =>
                onOpenFullscreen({
                  url: gItem.url,
                  blob: gItem.blob,
                  type: gItem.isVideo ? 'video' : 'image',
                })
              }
              onDownload={() =>
                onDownloadMedia(gItem.url, gItem.isVideo ? 'video' : 'image', idx, gItem.blob)
              }
            />
          ))}
        </div>
      ) : compLower.includes('video') && resolvedMediaUrl ? (
        <div className="space-y-2.5">
          <video
            src={resolvedMediaUrl}
            controls
            autoPlay
            loop
            playsInline
            className="w-full max-h-[420px] rounded-xl bg-black border border-slate-800"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onDownloadMedia(item.resolvedUrl, 'video', undefined, item.resolvedBlob)}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download MP4</span>
            </button>
            <button
              type="button"
              onClick={() => handleSave('video', item.resolvedBlob, item.resolvedUrl)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5"
            >
              {savedNotice ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Bookmark className="h-3.5 w-3.5" />}
              <span>{savedNotice ? 'Tersimpan!' : 'Simpan ke Gallery'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenFullscreen({ url: item.resolvedUrl, blob: item.resolvedBlob, type: 'video' })}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : compLower.includes('image') && resolvedMediaUrl ? (
        <div className="space-y-2.5">
          <div className="rounded-xl overflow-hidden bg-slate-900 border border-slate-800 flex items-center justify-center max-h-[480px]">
            <img src={resolvedMediaUrl} alt={item.label} className="w-full h-full max-h-[480px] object-contain" />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onDownloadMedia(item.resolvedUrl, 'image', undefined, item.resolvedBlob)}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={() => handleSave('image', item.resolvedBlob, item.resolvedUrl)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5"
            >
              {savedNotice ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Bookmark className="h-3.5 w-3.5" />}
              <span>{savedNotice ? 'Tersimpan!' : 'Simpan Gallery'}</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const url = await getDataUrl(item.resolvedBlob, item.resolvedUrl);
                if (url) onSendToEdit(url);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 text-xs flex items-center gap-1"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const url = await getDataUrl(item.resolvedBlob, item.resolvedUrl);
                if (url) onSendToVideo(url);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-pink-300 border border-slate-700 text-xs flex items-center gap-1"
            >
              <Film className="h-3.5 w-3.5" />
              <span>Video</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const url = await getDataUrl(item.resolvedBlob, item.resolvedUrl);
                if (url) onSendToUpscale(url);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 text-xs flex items-center gap-1"
            >
              <ZoomIn className="h-3.5 w-3.5" />
              <span>Upscale</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenFullscreen({ url: item.resolvedUrl, blob: item.resolvedBlob, type: 'image' })}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : compLower.includes('audio') && resolvedMediaUrl ? (
        <div className="space-y-2">
          <audio src={resolvedMediaUrl} controls className="w-full" />
          <button
            type="button"
            onClick={downloadGenericFile}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download Audio</span>
          </button>
        </div>
      ) : compLower === 'file' && (item.resolvedUrl || item.resolvedBlob) ? (
        <div className="flex items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-lg p-3">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="h-4 w-4 text-amber-400 shrink-0" />
            <span className="text-xs font-mono text-slate-200 truncate">
              {item.raw?.orig_name || item.label}
            </span>
          </div>
          <button
            type="button"
            onClick={downloadGenericFile}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download</span>
          </button>
        </div>
      ) : (
        <div className="relative">
          <pre className="bg-slate-900 border border-slate-800 rounded-lg p-3 text-xs font-mono text-slate-200 whitespace-pre-wrap break-words max-h-60 overflow-auto">
            {typeof item.raw === 'string' ? item.raw : JSON.stringify(item.raw, null, 2)}
          </pre>
          <button
            type="button"
            onClick={() =>
              navigator.clipboard.writeText(
                typeof item.raw === 'string' ? item.raw : JSON.stringify(item.raw, null, 2)
              )
            }
            className="absolute top-2 right-2 p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300"
            title="Copy output"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

const GalleryOutputCell: React.FC<{
  entry: { url?: string; blob?: Blob; isVideo?: boolean; caption?: string };
  onFullscreen: () => void;
  onDownload: () => void;
}> = ({ entry, onFullscreen, onDownload }) => {
  const src = useBlobMediaUrl(entry.blob || entry.url, Boolean(entry.blob || entry.url));
  return (
    <div className="rounded-xl overflow-hidden bg-slate-900 border border-slate-800 flex flex-col">
      {entry.isVideo ? (
        <video src={src} controls className="w-full aspect-square object-contain bg-black" />
      ) : (
        <img src={src} alt={entry.caption || 'Result'} className="w-full aspect-square object-contain" />
      )}
      <div className="p-2 flex items-center justify-between gap-2 border-t border-slate-800">
        <span className="text-[11px] text-slate-400 truncate">{entry.caption || 'Result'}</span>
        <div className="flex gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onFullscreen}
            className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onDownload}
            className="p-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white"
          >
            <Download className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const UniversalSpaceTab: React.FC<UniversalSpaceTabProps> = ({
  getTokens,
  onSendToEdit,
  onSendToVideo,
  onSendToUpscale,
  onOpenFullscreen,
  onDownloadMedia,
  onSaveToGallery,
}) => {
  const [spaceUrlInput, setSpaceUrlInput] = useState<string>(() => {
    return localStorage.getItem(STORAGE_URL_KEY) || '';
  });
  const [bookmarks, setBookmarks] = useState<SavedBookmark[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_BOOKMARKS_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });
  const [urlHistory, setUrlHistory] = useState<UrlHistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_HISTORY_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((item): item is UrlHistoryItem => item && typeof item.url === 'string' && item.url.trim().length > 0)
            .slice(0, MAX_HISTORY_URLS);
        }
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    const syncFromStorage = (event: Event) => {
      const detail = (event as CustomEvent<{ storageKey?: string }>).detail;
      if (
        detail?.storageKey &&
        detail.storageKey !== STORAGE_URL_KEY &&
        detail.storageKey !== STORAGE_BOOKMARKS_KEY &&
        detail.storageKey !== STORAGE_HISTORY_KEY
      ) {
        return;
      }

      setSpaceUrlInput(localStorage.getItem(STORAGE_URL_KEY) || '');

      try {
        const savedBookmarks = localStorage.getItem(STORAGE_BOOKMARKS_KEY);
        const parsedBookmarks = savedBookmarks ? JSON.parse(savedBookmarks) : [];
        setBookmarks(Array.isArray(parsedBookmarks) ? parsedBookmarks : []);
      } catch {
        setBookmarks([]);
      }

      try {
        const savedHistory = localStorage.getItem(STORAGE_HISTORY_KEY);
        const parsedHistory = savedHistory ? JSON.parse(savedHistory) : [];
        if (Array.isArray(parsedHistory)) {
          setUrlHistory(
            parsedHistory
              .filter(
                (item): item is UrlHistoryItem =>
                  Boolean(item) && typeof item.url === 'string' && item.url.trim().length > 0
              )
              .slice(0, MAX_HISTORY_URLS)
          );
        } else {
          setUrlHistory([]);
        }
      } catch {
        setUrlHistory([]);
      }
    };

    window.addEventListener(SPACE_HISTORY_EVENT, syncFromStorage);
    return () => window.removeEventListener(SPACE_HISTORY_EVENT, syncFromStorage);
  }, []);

  const [isInspecting, setIsInspecting] = useState(false);
  const [inspectStatus, setInspectStatus] = useState('');
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [loadedSpace, setLoadedSpace] = useState<LoadedUniversalSpace | null>(null);
  const [selectedEndpointName, setSelectedEndpointName] = useState<string>('');
  const [formValues, setFormValues] = useState<Record<string, any>>({});
  const [openAccordions, setOpenAccordions] = useState<Record<string, boolean>>({});
  const [manualOverrideFields, setManualOverrideFields] = useState<Record<string, boolean>>({});

  const [isAppPyOpen, setIsAppPyOpen] = useState(false);
  const [isLoadingAppPy, setIsLoadingAppPy] = useState(false);
  const [appPyContent, setAppPyContent] = useState<string | null>(null);
  const [appPyError, setAppPyError] = useState<string | null>(null);

  const [isRunning, setIsRunning] = useState(false);
  const [runStatus, setRunStatus] = useState('');
  const [runError, setRunError] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<UniversalRunResult | null>(null);
  const [showRawJson, setShowRawJson] = useState(false);

  const activeEndpoint = useMemo(() => {
    if (!loadedSpace) return null;
    return (
      loadedSpace.endpoints.find((ep) => ep.apiName === selectedEndpointName) ||
      loadedSpace.endpoints[0] ||
      null
    );
  }, [loadedSpace, selectedEndpointName]);

  const initValuesForEndpoint = (ep: LoadedUniversalSpace['endpoints'][number]) => {
    const next: Record<string, any> = {};
    for (const p of ep.parameters) {
      if (p.kind === 'json' && p.defaultValue !== null && typeof p.defaultValue === 'object') {
        next[p.parameterName] = JSON.stringify(p.defaultValue, null, 2);
      } else {
        next[p.parameterName] = p.defaultValue;
      }
    }
    setFormValues(next);
  };

  const pushUrlHistory = (rawUrl: string, title?: string) => {
    const cleaned = rawUrl.trim();
    if (!cleaned) return;
    setUrlHistory((prev) => {
      const next: UrlHistoryItem[] = [
        { url: cleaned, title: title?.trim() || undefined },
        ...prev.filter((item) => item.url !== cleaned),
      ].slice(0, MAX_HISTORY_URLS);
      try {
        localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const removeHistoryItem = (urlToRemove: string) => {
    setUrlHistory((prev) => {
      const next = prev.filter((item) => item.url !== urlToRemove);
      try {
        localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const clearUrlHistory = () => {
    setUrlHistory([]);
    try {
      localStorage.removeItem(STORAGE_HISTORY_KEY);
    } catch {}
  };

  const handleLoadSpace = async (overrideUrl?: string) => {
    const targetUrl = (overrideUrl ?? spaceUrlInput).trim();
    if (!targetUrl) {
      setInspectError('Tempel alamat Hugging Face Space terlebih dahulu.');
      return;
    }

    setSpaceUrlInput(targetUrl);
    localStorage.setItem(STORAGE_URL_KEY, targetUrl);
    setIsInspecting(true);
    setInspectError(null);
    setRunError(null);
    setRunResult(null);
    setAppPyContent(null);
    setAppPyError(null);
    setIsAppPyOpen(false);

    try {
      const tokens = getTokens();
      const loaded = await inspectUniversalSpace(targetUrl, tokens, (msg) => setInspectStatus(msg));
      setLoadedSpace(loaded);
      pushUrlHistory(targetUrl, loaded.title || loaded.target.displayLabel);
      const firstEp = loaded.endpoints[0];
      setSelectedEndpointName(firstEp.apiName);
      initValuesForEndpoint(firstEp);
      setOpenAccordions({});
      setManualOverrideFields({});
    } catch (err: any) {
      setLoadedSpace(null);
      setInspectError(err?.message || 'Gagal membaca Space.');
    } finally {
      setIsInspecting(false);
      setInspectStatus('');
    }
  };

  const handleEndpointSwitch = (apiName: string) => {
    setSelectedEndpointName(apiName);
    setRunError(null);
    setRunResult(null);
    const ep = loadedSpace?.endpoints.find((e) => e.apiName === apiName);
    if (ep) {
      initValuesForEndpoint(ep);
    }
  };

  const handleLoadAppPy = async () => {
    if (!loadedSpace) return;
    setIsAppPyOpen((prev) => !prev);
    if (appPyContent || isLoadingAppPy) return;

    setIsLoadingAppPy(true);
    setAppPyError(null);
    try {
      const res = await fetchSpaceAppPy(loadedSpace.inputUrl, loadedSpace.usedToken);
      setAppPyContent(res.content);
    } catch (err: any) {
      setAppPyError(err?.message || 'Gagal memuat app.py.');
    } finally {
      setIsLoadingAppPy(false);
    }
  };

  const handleRun = async () => {
    if (!loadedSpace || !activeEndpoint) return;
    setIsRunning(true);
    setRunError(null);
    setRunStatus('Menyiapkan parameter...');
    try {
      const result = await runUniversalEndpoint({
        space: loadedSpace,
        endpoint: activeEndpoint,
        values: formValues,
        tokens: getTokens(),
        onStatus: (msg) => setRunStatus(msg),
      });
      setRunResult(result);
    } catch (err: any) {
      setRunError(err?.message || 'Gagal menjalankan endpoint Space.');
    } finally {
      setIsRunning(false);
      setRunStatus('');
    }
  };

  const isBookmarked = useMemo(() => {
    if (!spaceUrlInput.trim()) return false;
    return bookmarks.some((b) => b.url === spaceUrlInput.trim());
  }, [bookmarks, spaceUrlInput]);

  const toggleBookmark = () => {
    const cleanUrl = (loadedSpace?.inputUrl || spaceUrlInput).trim();
    if (!cleanUrl) return;
    setBookmarks((prev) => {
      const exists = prev.some((b) => b.url === cleanUrl);
      const next = exists
        ? prev.filter((b) => b.url !== cleanUrl)
        : [{ url: cleanUrl, title: loadedSpace?.title || cleanUrl }, ...prev].slice(0, 12);
      localStorage.setItem(STORAGE_BOOKMARKS_KEY, JSON.stringify(next));
      return next;
    });
  };

  const groupedParams = useMemo(() => {
    if (!activeEndpoint) return { root: [] as UniversalParameterSchema[], groups: [] as Array<{ name: string; params: UniversalParameterSchema[] }> };
    const root: UniversalParameterSchema[] = [];
    const groupMap = new Map<string, UniversalParameterSchema[]>();
    for (const p of activeEndpoint.parameters) {
      if (p.accordionPath.length === 0) {
        root.push(p);
      } else {
        const groupName = p.accordionPath.join(' › ');
        if (!groupMap.has(groupName)) groupMap.set(groupName, []);
        groupMap.get(groupName)!.push(p);
      }
    }
    return {
      root,
      groups: Array.from(groupMap.entries()).map(([name, params]) => ({ name, params })),
    };
  }, [activeEndpoint]);

  const setFieldValue = (name: string, val: any) => {
    setFormValues((prev) => ({ ...prev, [name]: val }));
  };

  const renderField = (param: UniversalParameterSchema) => {
    const value = formValues[param.parameterName];

    return (
      <div key={param.id} className="space-y-1.5 min-w-0">
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="min-w-0 flex-1">
            <label className="text-xs font-semibold text-slate-200 break-words block" title={param.parameterName}>
              {param.label}
              {param.required && <span className="text-amber-400 ml-1">*</span>}
            </label>
            {param.labelSource && param.labelSource !== 'gradio' && (
              <span className="text-[10px] font-mono text-slate-500 block truncate">
                API: {param.parameterName}
                {param.labelSource === 'app_py' ? ' (dari app.py)' : ''}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {param.choicesSource && param.choicesSource !== 'gradio' && (
              <button
                type="button"
                onClick={() =>
                  setManualOverrideFields((prev) => ({
                    ...prev,
                    [param.id]: !prev[param.id],
                  }))
                }
                className="text-[10px] font-medium text-amber-300 hover:text-amber-200 bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 rounded transition"
                title="Ganti antara pilihan Dropdown dan input manual"
              >
                {manualOverrideFields[param.id] ? 'Dropdown' : 'Manual'}
              </button>
            )}
            <span className="text-[10px] font-mono text-slate-400 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded shrink-0">
              {param.kind === 'dropdown' && param.choicesSource && param.choicesSource !== 'gradio' && !manualOverrideFields[param.id]
                ? 'Dropdown'
                : param.componentType.toLowerCase() === 'api'
                  ? param.kind === 'json'
                    ? 'JSON'
                    : param.kind.charAt(0).toUpperCase() + param.kind.slice(1)
                  : param.componentType}
            </span>
          </div>
        </div>

        {/* Image / Video / Audio / File */}
        {(param.kind === 'image' || param.kind === 'video' || param.kind === 'audio' || param.kind === 'file') && (
          param.multipleFiles ? (
            <div className="space-y-2">
              {Array.isArray(value) && value.length > 0 && (
                <div className="space-y-1.5">
                  {value.map((file: File, idx: number) => (
                    <div key={`${file.name}-${idx}`} className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs">
                      <span className="truncate font-mono text-slate-300">{file.name}</span>
                      <button
                        type="button"
                        onClick={() => setFieldValue(param.parameterName, value.filter((_: any, i: number) => i !== idx))}
                        className="text-red-400 hover:text-red-300 ml-2"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <label className="border border-dashed border-slate-700 hover:border-amber-500 rounded-xl p-3.5 flex items-center justify-center gap-2 cursor-pointer bg-slate-950/60 text-xs text-slate-300 transition">
                <Upload className="h-4 w-4 text-amber-400" />
                <span>Tambah file ({param.kind})</span>
                <input
                  type="file"
                  multiple
                  accept={
                    param.kind === 'image'
                      ? 'image/*'
                      : param.kind === 'video'
                        ? 'video/*'
                        : param.kind === 'audio'
                          ? 'audio/*'
                          : undefined
                  }
                  className="hidden"
                  onChange={(e) => {
                    const list = e.target.files ? Array.from(e.target.files) : [];
                    if (list.length > 0) {
                      setFieldValue(param.parameterName, [...(Array.isArray(value) ? value : []), ...list]);
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          ) : value ? (
            <MediaFilePreview
              value={value}
              kind={param.kind}
              onClear={() => setFieldValue(param.parameterName, null)}
            />
          ) : (
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) setFieldValue(param.parameterName, file);
              }}
              className="border-2 border-dashed border-slate-700 hover:border-amber-500 rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer bg-slate-950/50 transition text-center"
            >
              <Upload className="h-5 w-5 text-amber-400 mb-1" />
              <span className="text-xs text-slate-300 font-medium">
                Upload atau drop {param.kind === 'image' ? 'gambar' : param.kind === 'video' ? 'video' : param.kind === 'audio' ? 'audio' : 'file'}
              </span>
              <input
                type="file"
                accept={
                  param.kind === 'image'
                    ? 'image/*'
                    : param.kind === 'video'
                      ? 'video/*'
                      : param.kind === 'audio'
                        ? 'audio/*'
                        : undefined
                }
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setFieldValue(param.parameterName, file);
                  e.target.value = '';
                }}
              />
            </label>
          )
        )}

        {/* Gallery input */}
        {param.kind === 'gallery' && (
          <GalleryInputGrid
            files={Array.isArray(value) ? value : []}
            onAdd={(newFiles) =>
              setFieldValue(param.parameterName, [...(Array.isArray(value) ? value : []), ...newFiles])
            }
            onRemove={(idx) =>
              setFieldValue(
                param.parameterName,
                (Array.isArray(value) ? value : []).filter((_: any, i: number) => i !== idx)
              )
            }
          />
        )}

        {/* Slider */}
        {param.kind === 'slider' && (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <input
                type="range"
                min={param.min ?? 0}
                max={param.max ?? 100}
                step={param.step ?? 0.01}
                value={Number(value ?? param.defaultValue ?? 0)}
                onChange={(e) => setFieldValue(param.parameterName, Number(e.target.value))}
                className="flex-1 accent-amber-500 cursor-pointer"
              />
              <span className="text-xs font-mono text-amber-300 bg-slate-950 border border-slate-800 px-2 py-0.5 rounded min-w-[3.5rem] text-right">
                {Number(value ?? param.defaultValue ?? 0)}
              </span>
            </div>
          </div>
        )}

        {/* Number */}
        {param.kind === 'number' && (
          <input
            type="number"
            min={param.min}
            max={param.max}
            step={param.step ?? 'any'}
            value={value ?? ''}
            onChange={(e) => setFieldValue(param.parameterName, e.target.value === '' ? '' : Number(e.target.value))}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-sm text-slate-200 focus:outline-none focus:border-amber-500"
          />
        )}

        {/* Checkbox */}
        {param.kind === 'checkbox' && (
          <label className="flex items-center space-x-2.5 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={Boolean(value)}
              onChange={(e) => setFieldValue(param.parameterName, e.target.checked)}
              className="rounded border-slate-700 text-amber-600 focus:ring-amber-500 bg-slate-900 h-4 w-4"
            />
            <span className="text-xs text-slate-300">{Boolean(value) ? 'Aktif (True)' : 'Nonaktif (False)'}</span>
          </label>
        )}

        {/* CheckboxGroup */}
        {param.kind === 'checkboxgroup' && Array.isArray(param.choices) && (
          <div className="flex flex-wrap gap-2">
            {param.choices.map((choice) => {
              const selectedArr = Array.isArray(value) ? value : [];
              const checked = selectedArr.includes(choice.value);
              return (
                <button
                  key={String(choice.value)}
                  type="button"
                  onClick={() => {
                    const next = checked
                      ? selectedArr.filter((v) => v !== choice.value)
                      : [...selectedArr, choice.value];
                    setFieldValue(param.parameterName, next);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${
                    checked
                      ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  {choice.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Radio */}
        {param.kind === 'radio' && Array.isArray(param.choices) && (
          <div className="flex flex-wrap gap-2">
            {param.choices.map((choice) => {
              const active = value === choice.value;
              return (
                <button
                  key={String(choice.value)}
                  type="button"
                  onClick={() => setFieldValue(param.parameterName, choice.value)}
                  className={`px-3 py-2 rounded-xl border text-xs font-medium transition ${
                    active
                      ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                  }`}
                >
                  {choice.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Dropdown (or manual input when toggled on auto-inferred dropdowns) */}
        {param.kind === 'dropdown' && Array.isArray(param.choices) && (
          manualOverrideFields[param.id] ? (
            <input
              type="text"
              value={value ?? ''}
              onChange={(e) => setFieldValue(param.parameterName, e.target.value)}
              placeholder={param.placeholder || `Masukkan ${param.label}...`}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
            />
          ) : param.multiselect ? (
            <div className="flex flex-wrap gap-1.5 bg-slate-950 border border-slate-800 rounded-xl p-2.5">
              {param.choices.map((choice) => {
                const selectedArr = Array.isArray(value) ? value : [];
                const active = selectedArr.includes(choice.value);
                return (
                  <button
                    key={String(choice.value)}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? selectedArr.filter((v) => v !== choice.value)
                        : [...selectedArr, choice.value];
                      setFieldValue(param.parameterName, next);
                    }}
                    className={`px-2 py-1 rounded border text-[11px] transition ${
                      active
                        ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    {choice.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1">
              <select
                value={value === null || value === undefined ? '' : String(value)}
                onChange={(e) => {
                  const matched = param.choices?.find((c) => String(c.value) === e.target.value);
                  setFieldValue(param.parameterName, matched ? matched.value : e.target.value);
                }}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-200 focus:outline-none focus:border-amber-500"
              >
                {param.choices.map((choice) => (
                  <option key={String(choice.value)} value={String(choice.value)}>
                    {choice.label}
                  </option>
                ))}
              </select>
              {param.choicesSource && param.choicesSource !== 'gradio' && (
                <p className="text-[10px] text-slate-500">
                  Pilihan terdeteksi dari{' '}
                  {param.choicesSource === 'app_py'
                    ? 'app.py Space'
                    : param.choicesSource === 'html_config'
                      ? 'tampilan HTML/JS Space'
                      : 'preset umum'}.
                </p>
              )}
            </div>
          )
        )}

        {/* Color picker */}
        {param.kind === 'colorpicker' && (
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={typeof value === 'string' && value.startsWith('#') ? value : '#ffffff'}
              onChange={(e) => setFieldValue(param.parameterName, e.target.value)}
              className="h-9 w-12 rounded bg-slate-950 border border-slate-800 cursor-pointer"
            />
            <input
              type="text"
              value={value ?? ''}
              onChange={(e) => setFieldValue(param.parameterName, e.target.value)}
              className="flex-1 bg-slate-950 border border-slate-800 rounded-xl p-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500"
            />
          </div>
        )}

        {/* JSON / complex fallback */}
        {param.kind === 'json' && (
          <textarea
            rows={3}
            value={typeof value === 'string' ? value : JSON.stringify(value ?? '', null, 2)}
            onChange={(e) => setFieldValue(param.parameterName, e.target.value)}
            placeholder="JSON value..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500 resize-y"
          />
        )}

        {/* Textbox / fallback */}
        {param.kind === 'textbox' && (
          (param.lines ?? 1) > 1 || /prompt|instruction|text|negative|desc|script/i.test(param.label) ? (
            <textarea
              rows={Math.min(6, Math.max(2, param.lines ?? 3))}
              value={value ?? ''}
              onChange={(e) => setFieldValue(param.parameterName, e.target.value)}
              placeholder={param.placeholder || `Masukkan ${param.label}...`}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500 resize-y"
            />
          ) : (
            <input
              type="text"
              value={value ?? ''}
              onChange={(e) => setFieldValue(param.parameterName, e.target.value)}
              placeholder={param.placeholder || `Masukkan ${param.label}...`}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
            />
          )
        )}

        {param.info && <p className="text-[11px] text-slate-500 leading-relaxed">{param.info}</p>}
      </div>
    );
  };

  return (
    <>
      {/* Left Controls Column */}
      <div className="lg:col-span-5 space-y-5">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center space-x-2">
              <Compass className="h-5 w-5 text-amber-400" />
              <div>
                <h2 className="text-sm font-bold text-slate-100">Universal Space Loader</h2>
                <p className="text-[11px] text-slate-400">
                  Paste alamat Space Gradio apa pun — form input disusun otomatis.
                </p>
              </div>
            </div>
            {spaceUrlInput.trim() && (
              <button
                type="button"
                onClick={toggleBookmark}
                className={`p-2 rounded-lg border transition ${
                  isBookmarked
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-amber-300'
                }`}
                title={isBookmarked ? 'Hapus dari bookmark' : 'Simpan Space ke bookmark'}
              >
                {isBookmarked ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
              </button>
            )}
          </div>

          {urlHistory.length > 0 && (
            <div className="space-y-1.5 bg-slate-950/60 border border-slate-800/80 rounded-xl p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
                  <History className="h-3.5 w-3.5 text-amber-400" />
                  <span>History URL ({urlHistory.length}/{MAX_HISTORY_URLS})</span>
                </span>
                <button
                  type="button"
                  onClick={clearUrlHistory}
                  className="text-[10px] text-slate-500 hover:text-red-300 transition"
                  title="Hapus semua riwayat URL"
                >
                  Hapus
                </button>
              </div>
              <div className="space-y-1">
                {urlHistory.map((item) => (
                  <div
                    key={item.url}
                    className="flex items-center gap-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800/90 border border-slate-800 px-2 py-1.5 transition group"
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadSpace(item.url)}
                      disabled={isInspecting}
                      className="flex-1 min-w-0 text-left disabled:opacity-50"
                      title={item.url}
                    >
                      <div className="text-[11px] font-medium text-slate-200 group-hover:text-amber-300 truncate transition">
                        {item.title || item.url.replace(/^https?:\/\/huggingface\.co\/spaces\//i, '')}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 truncate">
                        {item.url}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeHistoryItem(item.url)}
                      className="p-1 rounded-md text-slate-500 hover:text-red-300 hover:bg-slate-700/60 transition shrink-0"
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
              id="universal-space-url"
              type="text"
              value={spaceUrlInput}
              onChange={(e) => setSpaceUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleLoadSpace();
              }}
              placeholder="https://huggingface.co/spaces/user/space atau user/space"
              className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500 transition"
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  const clip = await navigator.clipboard.readText();
                  if (clip && clip.trim()) {
                    const cleaned = clip.trim();
                    setSpaceUrlInput(cleaned);
                    localStorage.setItem(STORAGE_URL_KEY, cleaned);
                  }
                } catch {
                  document.getElementById('universal-space-url')?.focus();
                }
              }}
              className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 shrink-0"
              title="Paste dari clipboard"
            >
              <Copy className="h-3.5 w-3.5 text-amber-400" />
              <span>Paste</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleLoadSpace()}
            disabled={isInspecting}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 hover:opacity-90 text-white font-bold text-sm shadow-lg shadow-amber-600/20 transition flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isInspecting ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                <span>{inspectStatus || 'Membaca Skema Space...'}</span>
              </>
            ) : (
              <>
                <Compass className="h-4 w-4" />
                <span>Load Space & Susun Input Otomatis</span>
              </>
            )}
          </button>

          {bookmarks.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] font-medium text-slate-400">Bookmark Space:</span>
              <div className="flex flex-wrap gap-1.5">
                {bookmarks.map((bm) => (
                  <button
                    key={bm.url}
                    type="button"
                    onClick={() => handleLoadSpace(bm.url)}
                    className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 transition max-w-full truncate"
                    title={bm.url}
                  >
                    {bm.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          {inspectError && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-3 text-xs text-red-300 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
              <span>{inspectError}</span>
            </div>
          )}
        </div>

        {/* Dynamic Auto-Generated Form */}
        {loadedSpace && activeEndpoint && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl">
            <div className="space-y-2 border-b border-slate-800 pb-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-100">{loadedSpace.title}</h3>
                  <p className="text-[11px] font-mono text-amber-300">{loadedSpace.target.displayLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={() => initValuesForEndpoint(activeEndpoint)}
                  className="text-[11px] text-slate-400 hover:text-amber-300 flex items-center gap-1 shrink-0"
                  title="Reset semua input ke default Space"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              </div>

              {loadedSpace.endpoints.length > 1 && (
                <div>
                  <label className="text-[11px] font-semibold text-slate-300 mb-1 block">
                    Pilih Endpoint ({loadedSpace.endpoints.length})
                  </label>
                  <select
                    value={activeEndpoint.apiName}
                    onChange={(e) => handleEndpointSwitch(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500"
                  >
                    {loadedSpace.endpoints.map((ep) => (
                      <option key={ep.apiName} value={ep.apiName}>
                        {ep.apiName} ({ep.parameters.length} in → {ep.returns.length} out)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {activeEndpoint.description && (
                <p className="text-[11px] text-slate-400 leading-relaxed">{activeEndpoint.description}</p>
              )}

              {/* Optional app.py Viewer */}
              <button
                type="button"
                onClick={handleLoadAppPy}
                className="text-[11px] text-slate-400 hover:text-amber-300 flex items-center gap-1.5 pt-1 transition"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>{isAppPyOpen ? 'Sembunyikan app.py' : 'Lihat app.py (opsional)'}</span>
              </button>
              {isAppPyOpen && (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 mt-1">
                  {isLoadingAppPy ? (
                    <p className="text-xs text-slate-400 flex items-center gap-2">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Memuat app.py...
                    </p>
                  ) : appPyError ? (
                    <p className="text-xs text-amber-300">{appPyError}</p>
                  ) : (
                    <pre className="text-[10px] font-mono text-slate-300 max-h-56 overflow-auto whitespace-pre">
                      {appPyContent}
                    </pre>
                  )}
                </div>
              )}
            </div>

            {/* Root parameters */}
            <div className="space-y-4">
              {groupedParams.root.map((param) => renderField(param))}
            </div>

            {/* Accordion groups reconstructed from Space layout */}
            {groupedParams.groups.map((group) => {
              const isOpen = Boolean(openAccordions[group.name]);
              return (
                <div
                  key={group.name}
                  className="bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setOpenAccordions((prev) => ({ ...prev, [group.name]: !prev[group.name] }))
                    }
                    className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition"
                  >
                    <span className="text-xs font-bold text-slate-200">{group.name}</span>
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 text-slate-400" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-4 pt-3 space-y-4 border-t border-slate-800/80">
                      {group.params.map((param) => renderField(param))}
                    </div>
                  )}
                </div>
              );
            })}

            {activeEndpoint.parameters.length === 0 && (
              <p className="text-xs text-slate-400 text-center py-2">
                Endpoint ini tidak memerlukan input tambahan.
              </p>
            )}

            <button
              type="button"
              onClick={handleRun}
              disabled={isRunning}
              className="w-full py-4 rounded-xl bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 hover:opacity-90 text-white font-bold text-base shadow-xl shadow-amber-600/25 transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isRunning ? (
                <>
                  <RefreshCw className="h-5 w-5 animate-spin" />
                  <span>Menjalankan {activeEndpoint.apiName}...</span>
                </>
              ) : (
                <>
                  <Play className="h-5 w-5" />
                  <span>Run {activeEndpoint.apiName}</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Right Preview Column */}
      <div className="lg:col-span-7 space-y-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl flex flex-col min-h-[500px]">
          {isRunning ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4 py-20">
              <div className="relative w-20 h-20 mx-auto">
                <div className="absolute inset-0 rounded-full border-4 border-amber-500/20 animate-pulse" />
                <div className="absolute inset-0 rounded-full border-4 border-amber-500 border-t-transparent animate-spin" />
                <Compass className="absolute inset-0 m-auto h-8 w-8 text-amber-400 animate-bounce" />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-semibold text-slate-200">
                  Menjalankan {loadedSpace?.title || 'Space'}
                </h3>
                <p className="text-xs text-slate-400 max-w-xs mx-auto">{runStatus}</p>
              </div>
            </div>
          ) : runError ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center space-y-3 py-16">
              <AlertCircle className="h-10 w-10 text-red-400" />
              <h3 className="text-base font-semibold text-red-300">Gagal Menjalankan Space</h3>
              <p className="text-xs text-slate-400 max-w-md break-words">{runError}</p>
            </div>
          ) : runResult ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div className="text-xs text-slate-400 space-x-3">
                  <span>
                    Waktu:{' '}
                    <span className="text-amber-300 font-mono">
                      {(runResult.elapsedMs / 1000).toFixed(1)}s
                    </span>
                  </span>
                  <span>
                    Token:{' '}
                    <span className="text-slate-200 font-mono">
                      Token #{runResult.usedTokenIndex + 1}
                    </span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRawJson((prev) => !prev)}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-slate-200"
                >
                  {showRawJson ? 'Sembunyikan Raw JSON' : 'Raw JSON'}
                </button>
              </div>

              {showRawJson && (
                <pre className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-[11px] font-mono text-slate-300 max-h-60 overflow-auto whitespace-pre-wrap">
                  {JSON.stringify(runResult.rawData, null, 2)}
                </pre>
              )}

              <div className="space-y-4">
                {runResult.outputs.map((item) => (
                  <OutputCard
                    key={item.index}
                    item={item}
                    spaceTitle={loadedSpace?.title || loadedSpace?.target.displayLabel || 'Space'}
                    usedTokenMasked={`Token #${runResult.usedTokenIndex + 1}`}
                    onSendToEdit={onSendToEdit}
                    onSendToVideo={onSendToVideo}
                    onSendToUpscale={onSendToUpscale}
                    onOpenFullscreen={onOpenFullscreen}
                    onDownloadMedia={onDownloadMedia}
                    onSaveToGallery={onSaveToGallery}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-24 space-y-3">
              <div className="h-16 w-16 rounded-2xl bg-slate-800/50 border border-slate-700/50 flex items-center justify-center text-amber-400">
                <Compass className="h-8 w-8" />
              </div>
              <h3 className="text-lg font-medium text-slate-300">
                {loadedSpace ? 'Siap dijalankan!' : 'Universal Space Runner'}
              </h3>
              <p className="text-xs text-slate-500 max-w-sm">
                {loadedSpace
                  ? `Isi parameter di sebelah kiri (${activeEndpoint?.parameters.length || 0} input dari ${activeEndpoint?.apiName}), lalu klik Run.`
                  : 'Tempel alamat Space Hugging Face Gradio di panel kiri, lalu klik Load Space untuk menyusun seluruh kolom input dan menampilkan outputnya secara otomatis.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
