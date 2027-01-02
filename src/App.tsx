import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Sparkles,
  Image as ImageIcon,
  Settings,
  History,
  Download,
  Trash2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Sliders,
  Layers,
  Copy,
  Check,
  ExternalLink,
  Maximize2,
  Key,
  HelpCircle,
  ChevronRight,
  Send,
  Plus,
  Play,
  Film,
  Video,
  Link2,
  RotateCcw,
  ZoomIn,
  Compass,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon
} from 'lucide-react';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ImageViewerModal, ViewerMediaItem } from './components/ImageViewerModal';
import { GalleryVideoPreview } from './components/GalleryVideoPreview';
import {
  RapidAioControls,
  RAPID_AIO_SPACE_ID,
  RAPID_AIO_STYLES,
  DEFAULT_RAPID_AIO_SETTINGS,
  RapidAioSettingsState,
} from './components/RapidAioControls';
import {
  LtxAudioControls,
  DEFAULT_LTX_AUDIO_SETTINGS,
  LtxAudioSettingsState,
} from './components/LtxAudioControls';
import { HFSpaceUrlInput, pushSpaceUrlHistory, SPACE_HISTORY_EVENT } from './components/HFSpaceUrlInput';
import { DatabaseBackupSection } from './components/DatabaseBackupSection';
import { SteppeUpscaleControls } from './components/SteppeUpscaleControls';
import { ImageCompareSlider } from './components/ImageCompareSlider';
import { UniversalSpaceTab } from './components/UniversalSpaceTab';
import {
  generateQwenImageClientSide as generateQwenImageT2I,
  DEFAULT_QWEN_GEN_SPACE_URL,
} from './services/qwenGenerateClientService';
import {
  generateQwenImageClientSide as generateQwenImageI2I,
  addDerivedConditioningClientSide,
  DEFAULT_QWEN_EDIT_STANDARD_SPACE_URL,
  DEFAULT_QWEN_EDIT_RAPID_SPACE_URL,
} from './services/qwenClientService';
import {
  generateLtxVideoClientSide,
  DEFAULT_LTX_SPACE_URL,
  resolveLtxSpaceTargets,
} from './services/ltxClientService';
import {
  upscaleImageClientSide,
  DEFAULT_STEPPE_SPACE_URL,
  DEFAULT_STEPPE_SETTINGS,
  SteppeUpscaleSettings,
} from './services/steppeUpscaleClientService';
import { fetchUrlToBlob } from './services/huggingFaceService';
import { useBlobMediaUrl, createVideoThumbnail, compressImageToThumbnail, dataUrlToBlob } from './utils/mediaBlobUrl';
import { resizeImageForGemini } from './utils/resizeImageForGemini';
import { applyFitPadBlurAspectRatio, getImageDimensions } from './utils/fitPadBlurImage';
import { DEFAULT_GEMINI_MODEL, GEMINI_MODEL_OPTIONS } from './constants/geminiModels';

interface GenerationHistoryItem {
  id: string;
  type: 'generate' | 'edit' | 'video' | 'upscale';
  imageUrl?: string;
  videoUrl?: string;
  videoBlob?: Blob;
  thumbnailUrl?: string;
  prompt: string;
  seed: number;
  steps?: number;
  loraScale?: number;
  size?: string;
  timestamp: string;
  usedTokenMasked: string;
}

interface TokenStatus {
  token: string;
  status: 'untested' | 'valid' | 'invalid';
  error?: string;
}

const SIZE_PRESETS = [
  "1024x1024 (1:1)",
  "1344x768 (16:9)",
  "768x1344 (9:16)",
  "1184x864 (4:3)",
  "864x1184 (3:4)"
];

const SAMPLE_PROMPTS = [
  "A neon shop sign that reads \"QWEN IMAGE 2.1\", rainy cyberpunk night, highly detailed",
  "Oil painting of a majestic red fox in a snowy pine forest, soft morning golden light",
  "Cinematic portrait of a futuristic cyberpunk warrior in neon lighting, 8k resolution",
  "A cozy futuristic loft apartment with large glass windows overlooking a lush alien jungle, sunset lighting"
];

const LTX_PRESETS = ["tuned", "original", "tuned #2", "experimental #1"];

const convertToPngBase64 = async (imageUrl: string): Promise<string> => {
  const response = await fetch(imageUrl);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx!.drawImage(img, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(blob);
  });
};

export default function App() {
  // Navigation & Modal state
  const [activeTab, setActiveTab] = useState<'generate' | 'edit' | 'video' | 'upscale' | 'universal' | 'gallery'>('generate');
  const SIDEBAR_DEFAULT_WIDTH = 240;
  const SIDEBAR_COLLAPSED_WIDTH = 72;
  const SIDEBAR_MIN_WIDTH = 180;
  const SIDEBAR_MAX_WIDTH = 400;
  const SIDEBAR_COLLAPSE_THRESHOLD = 120;

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('app_theme') !== 'light';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    const theme = isDarkMode ? 'dark' : 'light';
    document.documentElement.classList.toggle('light', !isDarkMode);
    document.documentElement.dataset.theme = theme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDarkMode ? '#0f172a' : '#f1f5f9');
    }
    try {
      localStorage.setItem('app_theme', theme);
    } catch {}
  }, [isDarkMode]);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('sidebar_width'));
      if (Number.isFinite(saved) && saved >= SIDEBAR_MIN_WIDTH && saved <= SIDEBAR_MAX_WIDTH) {
        return saved;
      }
    } catch {}
    return SIDEBAR_DEFAULT_WIDTH;
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const sidebarWidthRef = useRef<number>(sidebarWidth);
  const sidebarCollapsedRef = useRef<boolean>(sidebarCollapsed);
  useEffect(() => {
    sidebarWidthRef.current = sidebarWidth;
  }, [sidebarWidth]);
  useEffect(() => {
    sidebarCollapsedRef.current = sidebarCollapsed;
  }, [sidebarCollapsed]);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [fullScreenMedia, setFullScreenMedia] = useState<ViewerMediaItem | null>(null);
  const [galleryViewerIndex, setGalleryViewerIndex] = useState<number | null>(null);
  const [editSpace, setEditSpace] = useState('rdata92/qwen-image-21-uncensored');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [infoModal, setInfoModal] = useState<GenerationHistoryItem | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({ isOpen: false, title: '', message: '', onConfirm: () => {} });

  // ... (existing state)

  // Token state
  const [tokenInputText, setTokenInputText] = useState<string>('');
  const [tokenStatuses, setTokenStatuses] = useState<TokenStatus[]>([]);
  const [testingTokenIdx, setTestingTokenIdx] = useState<number | null>(null);
  const [testingAll, setTestingAll] = useState(false);

  // Gemini API Key & Model state
  const [geminiKeyInputText, setGeminiKeyInputText] = useState<string>('');
  const [geminiModel, setGeminiModel] = useState<string>(DEFAULT_GEMINI_MODEL);
  const [isCustomGeminiModel, setIsCustomGeminiModel] = useState<boolean>(false);
  const [testingGemini, setTestingGemini] = useState(false);
  const [geminiTestResult, setGeminiTestResult] = useState<{ valid: boolean; message: string } | null>(null);

  const handleGeminiKeyTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setGeminiKeyInputText(val);
    setGeminiTestResult(null);
    localStorage.setItem('qwen_gemini_keys', val);
  };

  const handleGeminiModelSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setGeminiTestResult(null);
    if (val === '__custom__') {
      setIsCustomGeminiModel(true);
      return;
    }
    setIsCustomGeminiModel(false);
    setGeminiModel(val);
    localStorage.setItem('qwen_gemini_model', val);
  };

  const handleCustomGeminiModelChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setGeminiModel(val);
    setGeminiTestResult(null);
    localStorage.setItem('qwen_gemini_model', val.trim() || DEFAULT_GEMINI_MODEL);
  };

  const testGeminiKeys = async () => {
    const keyStr = geminiKeyInputText.trim() ? geminiKeyInputText : (localStorage.getItem('qwen_gemini_keys') || '');
    if (!keyStr.trim()) {
      setGeminiTestResult({ valid: false, message: 'Masukkan minimal 1 Gemini API Key terlebih dahulu.' });
      return;
    }
    setTestingGemini(true);
    setGeminiTestResult(null);
    try {
      const res = await fetch('/api/validate-gemini-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: keyStr,
          model: geminiModel.trim() || DEFAULT_GEMINI_MODEL,
        }),
      });
      const data = await res.json();
      setGeminiTestResult({
        valid: Boolean(data.valid),
        message: data.message || (data.valid ? 'API Key valid!' : 'Validasi gagal.'),
      });
    } catch (err: any) {
      setGeminiTestResult({
        valid: false,
        message: err?.message || 'Gagal menghubungi server validasi.',
      });
    } finally {
      setTestingGemini(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => e.preventDefault();

  const handleDrop = async (e: React.DragEvent, setter: (val: string) => void) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      const base64 = await convertToPngBase64(url);
      setter(base64);
      URL.revokeObjectURL(url);
    }
  };

  const handleExtraDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const files = e.dataTransfer.files;
    if (files) {
      for (const file of Array.from(files)) {
        if (file.type.startsWith('image/')) {
          const url = URL.createObjectURL(file);
          const base64 = await convertToPngBase64(url);
          setExtraImages(prev => [...prev, base64]);
          URL.revokeObjectURL(url);
        }
      }
    }
  };

  // Generator inputs
  const [genSpaceUrl, setGenSpaceUrl] = useState<string>(() => {
    return localStorage.getItem('qwen_gen_space_url') || DEFAULT_QWEN_GEN_SPACE_URL;
  });
  const [prompt, setPrompt] = useState('');
  const [size, setSize] = useState('1024x1024 (1:1)');
  const [steps, setSteps] = useState(28);
  const [seed, setSeed] = useState(0);
  const [randomizeSeed, setRandomizeSeed] = useState(true);
  const [loraScale, setLoraScale] = useState(1.0);
  const [isEnhancing, setIsEnhancing] = useState(false);

  // Editor inputs
  const [editSpaceUrls, setEditSpaceUrls] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('qwen_edit_space_urls');
      if (saved) return JSON.parse(saved);
    } catch {}
    return {};
  });
  const [editPrompt, setEditPrompt] = useState('');
  const [mainImage, setMainImage] = useState<string | null>(null);
  const [extraImages, setExtraImages] = useState<string[]>([]);
  const [editSteps, setEditSteps] = useState(28);
  const [editSeed, setEditSeed] = useState(0);
  const [editRandomizeSeed, setEditRandomizeSeed] = useState(true);
  const [editLoraScale, setEditLoraScale] = useState(1.0);
  const [rapidAioSettings, setRapidAioSettings] = useState<RapidAioSettingsState>(DEFAULT_RAPID_AIO_SETTINGS);
  const [isAddingDerived, setIsAddingDerived] = useState(false);

  const defaultEditSpaceUrl =
    editSpace === RAPID_AIO_SPACE_ID
      ? DEFAULT_QWEN_EDIT_RAPID_SPACE_URL
      : DEFAULT_QWEN_EDIT_STANDARD_SPACE_URL;
  const activeEditSpaceUrl = editSpaceUrls[editSpace] ?? defaultEditSpaceUrl;

  const handleEditSpaceUrlChange = (val: string) => {
    setEditSpaceUrls(prev => {
      const next = { ...prev, [editSpace]: val };
      localStorage.setItem('qwen_edit_space_urls', JSON.stringify(next));
      return next;
    });
  };

  // Video Generator Inputs (LTX 2.3)
  const [vidSpaceUrl, setVidSpaceUrl] = useState<string>(() => {
    return localStorage.getItem('ltx_video_space_url') || DEFAULT_LTX_SPACE_URL;
  });
  const [vidImage, setVidImage] = useState<string | null>(null);
  const [vidPrompt, setVidPrompt] = useState('');
  const [vidNegative, setVidNegative] = useState('captions, music, transition, VR, bad quality, subtitles, text, watermark, overlay effects, cartoon, childish, ugly, text, blur, logo, static, low quality, noise, mutant, horror, film grain');
  const [vidPreset, setVidPreset] = useState('tuned');
  const [vidSeconds, setVidSeconds] = useState(4.0);
  const [vidMaxWidth, setVidMaxWidth] = useState(1120);
  const [vidMaxHeight, setVidMaxHeight] = useState(1344);
  const [vidMode, setVidMode] = useState('anchor only');
  const [vidSeed, setVidSeed] = useState(-1);
  const [vidRandomize, setVidRandomize] = useState(true);
  const [vidLastFrame, setVidLastFrame] = useState<string | null>(null);
  const [vidKfStrength, setVidKfStrength] = useState<number>(0.82);
  const [vidMidKfEnabled, setVidMidKfEnabled] = useState<boolean>(false);
  const [vidMidKf1Image, setVidMidKf1Image] = useState<string | null>(null);
  const [vidMidKf1Pos, setVidMidKf1Pos] = useState<number>(50);
  const [vidAudioSettings, setVidAudioSettings] = useState<LtxAudioSettingsState>(DEFAULT_LTX_AUDIO_SETTINGS);
  const [currentVideoResult, setCurrentVideoResult] = useState<{
    videoUrl?: string;
    videoBlob?: Blob;
    seed: number;
    usedTokenMasked: string;
    usedToken?: string;
    saveError?: string;
    prompt?: string;
  } | null>(null);
  const [isRetryingVideoSave, setIsRetryingVideoSave] = useState(false);

  // Upscale Inputs (Steppe 2.0)
  const [upscaleSpaceUrl, setUpscaleSpaceUrl] = useState<string>(() => {
    return localStorage.getItem('steppe_upscale_space_url') || DEFAULT_STEPPE_SPACE_URL;
  });
  const [upscaleInput, setUpscaleInput] = useState<File | string | null>(null);
  const [upscaleSettings, setUpscaleSettings] = useState<SteppeUpscaleSettings>(DEFAULT_STEPPE_SETTINGS);
  const [currentUpscaleResult, setCurrentUpscaleResult] = useState<{
    baselinePreviewUrl?: string;
    baselinePreviewBlob?: Blob;
    resultPreviewUrl?: string;
    resultPreviewBlob?: Blob;
    fullResUrl: string;
    fullResBlob?: Blob;
    savedDataUrl?: string;
    seed: number;
    status: string;
    usedTokenMasked: string;
  } | null>(null);

  // Output & Loading state
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('');
  const [currentResult, setCurrentResult] = useState<{ imageUrl: string; seed: number; usedTokenMasked: string } | null>(null);

  // History state
  const [history, setHistory] = useState<GenerationHistoryItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const resolvedCurrentVideoUrl = useBlobMediaUrl(
    currentVideoResult?.videoBlob || currentVideoResult?.videoUrl,
    activeTab === 'video' && Boolean(currentVideoResult)
  );

  const resolvedUpscaleInputUrl = useBlobMediaUrl(
    upscaleInput,
    activeTab === 'upscale' && Boolean(upscaleInput)
  );

  const resolvedUpscaleBaselineUrl = useBlobMediaUrl(
    currentUpscaleResult?.baselinePreviewBlob || currentUpscaleResult?.baselinePreviewUrl,
    activeTab === 'upscale' && Boolean(currentUpscaleResult)
  );

  const resolvedUpscaleResultUrl = useBlobMediaUrl(
    currentUpscaleResult?.resultPreviewBlob ||
      currentUpscaleResult?.resultPreviewUrl ||
      currentUpscaleResult?.fullResBlob ||
      currentUpscaleResult?.savedDataUrl ||
      currentUpscaleResult?.fullResUrl,
    activeTab === 'upscale' && Boolean(currentUpscaleResult)
  );

  const handleVideoThumbnailGenerated = useCallback(async (id: string, thumbnailUrl: string) => {
    setHistory(prev => {
      const target = prev.find(item => item.id === id);
      if (target && !target.thumbnailUrl) {
        const updatedItem = { ...target, thumbnailUrl };
        import('./utils/db').then(({ addHistoryItem }) => addHistoryItem(updatedItem)).catch(() => {});
      }
      return prev.map(item => (item.id === id && !item.thumbnailUrl ? { ...item, thumbnailUrl } : item));
    });
  }, []);

  const handleVideoBlobRecovered = useCallback(async (id: string, videoBlob: Blob) => {
    setHistory(prev => {
      const target = prev.find(item => item.id === id);
      if (target && !target.videoBlob) {
        const updatedItem: GenerationHistoryItem = {
          ...target,
          videoBlob,
          videoUrl: undefined,
        };
        import('./utils/db').then(({ addHistoryItem }) => addHistoryItem(updatedItem)).catch(() => {});
        return prev.map(item => (item.id === id ? updatedItem : item));
      }
      return prev;
    });
  }, []);

  // Load tokens and history from IndexedDB on mount
  useEffect(() => {
    document.title = 'AI Studio';
    const savedTokens = localStorage.getItem('qwen_hf_tokens');
    if (savedTokens) {
      setTokenInputText(savedTokens);
      updateTokenStatuses(savedTokens);
    }

    const savedGeminiKeys = localStorage.getItem('qwen_gemini_keys');
    if (savedGeminiKeys) {
      setGeminiKeyInputText(savedGeminiKeys);
    }

    const savedGeminiModel = localStorage.getItem('qwen_gemini_model');
    if (savedGeminiModel && savedGeminiModel.trim()) {
      const trimmedModel = savedGeminiModel.trim();
      setGeminiModel(trimmedModel);
      if (!GEMINI_MODEL_OPTIONS.some(opt => opt.id === trimmedModel)) {
        setIsCustomGeminiModel(true);
      }
    }
    
    import('./utils/db').then(async ({ getHistory, requestPersistentStorage }) => {
      requestPersistentStorage().catch(() => {});
      try {
        const savedHistory = await getHistory();
        if (savedHistory && savedHistory.length > 0) {
          setHistory(savedHistory.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()));
        }
      } catch (e) {
        console.error('Failed to load history from IndexedDB', e);
      }
    });
  }, []);


  // Remove the useEffect that saves history to localStorage

  // Update token statuses array when textarea changes
  const updateTokenStatuses = (text: string) => {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    setTokenStatuses(prev => {
      return lines.map(line => {
        const existing = prev.find(p => p.token === line);
        return existing || { token: line, status: 'untested' };
      });
    });
  };

  const handleTokenTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setTokenInputText(val);
    localStorage.setItem('qwen_hf_tokens', val);
    updateTokenStatuses(val);
  };

  // Test individual token
  const testToken = async (index: number) => {
    const target = tokenStatuses[index];
    if (!target) return;
    setTestingTokenIdx(index);

    try {
      const res = await fetch('/api/test-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: target.token })
      });
      const data = await res.json();
      setTokenStatuses(prev => {
        const copy = [...prev];
        copy[index] = {
          ...copy[index],
          status: data.success ? 'valid' : 'invalid',
          error: data.error
        };
        return copy;
      });
    } catch (err: any) {
      setTokenStatuses(prev => {
        const copy = [...prev];
        copy[index] = { ...copy[index], status: 'invalid', error: err.message };
        return copy;
      });
    } finally {
      setTestingTokenIdx(null);
    }
  };

  // Test all tokens
  const testAllTokens = async () => {
    setTestingAll(true);
    for (let i = 0; i < tokenStatuses.length; i++) {
      await testToken(i);
    }
    setTestingAll(false);
  };

  const getTokensArray = () => {
    return tokenInputText.split('\n').map(l => l.trim()).filter(Boolean);
  };

  // Enhance prompt with Gemini using user keys with cycle rotation
  const handleEnhancePrompt = async (isEdit: boolean = false, isVideo: boolean = false) => {
    const targetPrompt = isVideo ? vidPrompt : (isEdit ? editPrompt : prompt);
    if (!targetPrompt.trim()) return;
    setIsEnhancing(true);
    try {
      const keyStr = geminiKeyInputText.trim() ? geminiKeyInputText : (localStorage.getItem('qwen_gemini_keys') || '');
      const keys = keyStr.split('\n').map(l => l.trim()).filter(Boolean);
      const lastWorkingIndex = localStorage.getItem('gemini_last_working_index') || 0;
      
      const rawImage = isVideo ? vidImage : (isEdit ? mainImage : null);
      const image = rawImage ? await resizeImageForGemini(rawImage) : null;
      
      const activeGeminiModel = geminiModel.trim() || DEFAULT_GEMINI_MODEL;

      const res = await fetch('/api/enhance-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          prompt: targetPrompt, 
          keys, 
          lastWorkingIndex, 
          image, 
          mode: isVideo ? 'video' : (isEdit ? 'edit' : 'generate'),
          model: activeGeminiModel,
        })
      });
      const text = await res.text();
      let parsed: any = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      if (!res.ok) {
        throw new Error(parsed?.error || `Server returned ${res.status}: ${text.substring(0, 120)}`);
      }
      const data = parsed ?? {};
      if (!data.success && data.error) {
        alert(data.error);
        return;
      }
      if (data.enhanced) {
        const resolvedIdx = data.usedIndex ?? data.usedKeyIndex;
        if (resolvedIdx !== undefined) {
          localStorage.setItem('gemini_last_working_index', resolvedIdx.toString());
        }
        if (isVideo) setVidPrompt(data.enhanced);
        else if (isEdit) setEditPrompt(data.enhanced);
        else setPrompt(data.enhanced);
      }
    } catch (e: any) {
      alert(`Error enhancing prompt: ${e.message || 'Failed'}`);
    } finally {
      setIsEnhancing(false);
    }
  };

  // Generate Image using client service with token rotation
  const handleGenerate = async () => {
    if (!prompt.trim()) {
      alert('Please enter a prompt.');
      return;
    }
    setIsLoading(true);
    setLoadingMessage('Preparing data & initializing connection...');

    try {
      const tokens = getTokensArray();
      const lastWorkingIndex = Number(localStorage.getItem('qwen_gen_last_working_index') || 0);

      const activeGenSpaceUrl = genSpaceUrl.trim() || DEFAULT_QWEN_GEN_SPACE_URL;
      pushSpaceUrlHistory('qwen_gen_space_url_history', activeGenSpaceUrl);

      const result = await generateQwenImageT2I({
        prompt,
        size,
        steps,
        seed,
        randomize_seed: randomizeSeed,
        lora_scale: loraScale,
        spaceUrl: activeGenSpaceUrl,
        tokens,
        lastWorkingIndex,
        onStatusUpdate: (status) => setLoadingMessage(status)
      });

      if (result.usedIndex !== undefined) {
        localStorage.setItem('qwen_gen_last_working_index', result.usedIndex.toString());
      }

      const pngBase64 = await convertToPngBase64(result.imageUrl);

      const resultObj = {
        imageUrl: pngBase64,
        seed: seed,
        usedTokenMasked: result.usedIndex !== undefined ? `Token #${Number(result.usedIndex) + 1}` : 'Anonymous'
      };
      setCurrentResult(resultObj);

      const historyItem: GenerationHistoryItem = {
        id: Math.random().toString(36).substring(2, 9),
        type: 'generate',
        imageUrl: pngBase64,
        prompt,
        seed: seed,
        steps,
        loraScale,
        size,
        timestamp: new Date().toISOString(),
        usedTokenMasked: result.usedIndex !== undefined ? `Token #${Number(result.usedIndex) + 1}` : 'Anonymous'
      };
      
      const { addHistoryItem } = await import('./utils/db');
      await addHistoryItem(historyItem);
      
      setHistory(prev => [historyItem, ...prev]);
    } catch (err: any) {
      alert(`Error: ${err.message || 'Failed to generate image'}`);
    } finally {
      setIsLoading(false);
      setLoadingMessage('');
    }
  };

  // Edit Image using client service with token rotation
  const handleEdit = async () => {
    if (!editPrompt.trim()) {
      alert('Please enter an edit instruction.');
      return;
    }
    if (!mainImage) {
      alert('Please upload a main reference image.');
      return;
    }

    const isRapidAio = editSpace === RAPID_AIO_SPACE_ID;
    const rapidStyleSpec = RAPID_AIO_STYLES.find(s => s.id === rapidAioSettings.loraAdapter);
    if (isRapidAio && rapidStyleSpec?.requiresTwoImages && !rapidAioSettings.inputImage2) {
      alert(`Style "${rapidAioSettings.loraAdapter}" requires Image 2 (${rapidStyleSpec.image2Label || 'Reference Image 2'}).`);
      return;
    }

    setIsLoading(true);
    setLoadingMessage('Checking prompt intent for aspect ratio...');

    try {
      const tokens = getTokensArray();
      const lastWorkingIndex = Number(localStorage.getItem('qwen_edit_last_working_index') || 0);

      let baseImageToSend = mainImage;
      let promptToSend = editPrompt;

      // AI "User Intent" detection for aspect ratio changes (mainImage only; extra images untouched)
      try {
        const geminiKeyStr = geminiKeyInputText.trim()
          ? geminiKeyInputText
          : (localStorage.getItem('qwen_gemini_keys') || '');
        const geminiKeys = geminiKeyStr.split('\n').map(l => l.trim()).filter(Boolean);
        const geminiLastWorkingIndex = localStorage.getItem('gemini_last_working_index') || 0;
        const activeGeminiModel = geminiModel.trim() || DEFAULT_GEMINI_MODEL;
        const origDims = await getImageDimensions(mainImage);

        const intentRes = await fetch('/api/detect-aspect-ratio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: editPrompt,
            keys: geminiKeys,
            lastWorkingIndex: geminiLastWorkingIndex,
            model: activeGeminiModel,
            currentWidth: origDims?.width,
            currentHeight: origDims?.height,
          }),
        });

        if (intentRes.ok) {
          const intentData = await intentRes.json();
          if (intentData?.usedIndex !== undefined) {
            localStorage.setItem('gemini_last_working_index', String(intentData.usedIndex));
          }
          if (
            intentData?.success &&
            intentData?.shouldChange &&
            Number(intentData.ratioWidth) > 0 &&
            Number(intentData.ratioHeight) > 0
          ) {
            const label = intentData.ratioLabel || `${intentData.ratioWidth}:${intentData.ratioHeight}`;
            setLoadingMessage(`Adapting canvas to ${label} (Fit/Pad Black)...`);
            const padded = await applyFitPadBlurAspectRatio(
              mainImage,
              Number(intentData.ratioWidth),
              Number(intentData.ratioHeight)
            );
            if (padded.changed) {
              baseImageToSend = padded.dataUrl;
              promptToSend = `Fill black area to match background. ${editPrompt.trim()}`;
              setLoadingMessage(
                `Canvas resized (${padded.origWidth}×${padded.origHeight} → ${padded.targetWidth}×${padded.targetHeight}). Pushing to Hugging Face...`
              );
            }
          }
        }
      } catch (intentErr) {
        console.warn('Aspect ratio intent check skipped:', intentErr);
      }

      if (baseImageToSend === mainImage) {
        setLoadingMessage('Preparing reference image & pushing to Hugging Face...');
      }

      const activeSteps = isRapidAio ? rapidAioSettings.steps : editSteps;
      const activeSeed = isRapidAio ? rapidAioSettings.seed : editSeed;
      const activeRandomizeSeed = isRapidAio ? rapidAioSettings.randomizeSeed : editRandomizeSeed;

      const editSpaceUrlToUse = activeEditSpaceUrl.trim() || defaultEditSpaceUrl;
      const editHistoryKey = isRapidAio
        ? 'qwen_edit_rapid_space_url_history'
        : 'qwen_edit_std_space_url_history';
      pushSpaceUrlHistory(editHistoryKey, editSpaceUrlToUse);

      const result = await generateQwenImageI2I({
        baseImage: baseImageToSend,
        inputImage2: isRapidAio ? rapidAioSettings.inputImage2 : null,
        prompt: promptToSend,
        spaceUrl: editSpaceUrlToUse,
        isRapidAio,
        tokens,
        steps: activeSteps,
        seed: activeSeed,
        randomize_seed: activeRandomizeSeed,
        lora_scale: editLoraScale,
        ...(isRapidAio
          ? {
              loraAdapter: rapidAioSettings.loraAdapter,
              guidanceScale: rapidAioSettings.guidanceScale,
              targetMegapixels: rapidAioSettings.targetMegapixels,
              extrasConditionOnly: rapidAioSettings.extrasConditionOnly,
              padToCanvas: rapidAioSettings.padToCanvas,
              vaeTiling: rapidAioSettings.vaeTiling,
              resolutionMultiple: rapidAioSettings.resolutionMultiple,
              vaeRefMegapixels: rapidAioSettings.vaeRefMegapixels,
              decoderVae: rapidAioSettings.decoderVae,
              keepDecoder2x: rapidAioSettings.keepDecoder2x,
              highlightProtection: rapidAioSettings.highlightProtection,
              highlightProtectionStrength: rapidAioSettings.highlightProtectionStrength,
            }
          : {}),
        lastWorkingIndex,
        additionalImages: extraImages,
        onStatusUpdate: (status) => setLoadingMessage(status)
      });

      if (result.usedIndex !== undefined) {
        localStorage.setItem('qwen_edit_last_working_index', result.usedIndex.toString());
      }

      const pngBase64 = await convertToPngBase64(result.imageUrl);
      const finalSeed = result.seed ?? activeSeed;

      const resultObj = {
        imageUrl: pngBase64,
        seed: finalSeed,
        usedTokenMasked: result.usedIndex !== undefined ? `Token #${Number(result.usedIndex) + 1}` : 'Anonymous'
      };
      setCurrentResult(resultObj);

      const historyItem: GenerationHistoryItem = {
        id: Math.random().toString(36).substring(2, 9),
        type: 'edit',
        imageUrl: pngBase64,
        prompt: editPrompt,
        seed: finalSeed,
        steps: activeSteps,
        loraScale: editLoraScale,
        timestamp: new Date().toISOString(),
        usedTokenMasked: result.usedIndex !== undefined ? `Token #${Number(result.usedIndex) + 1}` : 'Anonymous'
      };

      const { addHistoryItem } = await import('./utils/db');
      await addHistoryItem(historyItem);
      
      setHistory(prev => [historyItem, ...prev]);
    } catch (err: any) {
      alert(`Error: ${err.message || 'Failed to edit image'}`);
    } finally {
      setIsLoading(false);
      setLoadingMessage('');
    }
  };

  const handleRapidImage2Upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      const base64 = await convertToPngBase64(url);
      setRapidAioSettings(prev => ({ ...prev, inputImage2: base64 }));
      URL.revokeObjectURL(url);
    }
  };

  const handleRapidImage2Drop = async (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      const base64 = await convertToPngBase64(url);
      setRapidAioSettings(prev => ({ ...prev, inputImage2: base64 }));
      URL.revokeObjectURL(url);
    }
  };

  const handleAddDerivedRef = async () => {
    if (!mainImage) {
      alert('Please upload Image 1 first.');
      return;
    }
    if (rapidAioSettings.derivedType === 'None') {
      alert('Please select a Derived Type first.');
      return;
    }
    setIsAddingDerived(true);
    try {
      const tokens = getTokensArray();
      const { derivedImageUrl } = await addDerivedConditioningClientSide({
        baseImage: mainImage,
        additionalImages: extraImages,
        derivedType: rapidAioSettings.derivedType,
        useGpu: rapidAioSettings.derivedUseGpu,
        spaceUrl: (editSpaceUrls[RAPID_AIO_SPACE_ID] || '').trim() || DEFAULT_QWEN_EDIT_RAPID_SPACE_URL,
        tokens,
      });
      const derivedBase64 = await convertToPngBase64(derivedImageUrl);
      setExtraImages(prev => (prev.length < 9 ? [...prev, derivedBase64] : prev));
      setRapidAioSettings(prev => ({ ...prev, derivedPreview: derivedBase64 }));
    } catch (err: any) {
      alert(`Error generating derived ref: ${err.message || 'Failed'}`);
    } finally {
      setIsAddingDerived(false);
    }
  };

  // Generate Video using client service with token rotation
  const handleVideoGenerate = async () => {
    if (!vidPrompt.trim()) {
      alert('Please enter a prompt for video generation.');
      return;
    }
    if (!vidImage) {
      alert('Please upload a reference starting image for video generation.');
      return;
    }

    setIsLoading(true);
    setLoadingMessage('Preparing video reference data & pushing to Hugging Face...');

    try {
      const tokens = getTokensArray();
      const lastWorkingIndex = Number(localStorage.getItem('video_token_last_working_index') || 0);

      const activeVidSpaceUrl = vidSpaceUrl.trim() || DEFAULT_LTX_SPACE_URL;
      pushSpaceUrlHistory(
        'ltx_video_space_url_history',
        activeVidSpaceUrl,
        resolveLtxSpaceTargets(activeVidSpaceUrl).displayLabel
      );

      const result = await generateLtxVideoClientSide({
        startImage: vidImage,
        prompt: vidPrompt,
        duration: vidSeconds || 4.0,
        spaceUrl: activeVidSpaceUrl,
        tokens,
        lastWorkingIndex,
        kfLastImage: vidLastFrame,
        kfStrength: vidKfStrength,
        kfMidEnabled: vidMidKfEnabled,
        kfMid1Image: vidMidKf1Image,
        kfMid1Pos: vidMidKf1Pos,
        audioSettings: vidAudioSettings,
        onStatusUpdate: (status) => setLoadingMessage(status)
      });

      if (result.usedIndex !== undefined) {
        localStorage.setItem('video_token_last_working_index', result.usedIndex.toString());
      }

      const usedTokenMasked = result.usedIndex !== undefined ? `Token #${Number(result.usedIndex) + 1}` : 'Anonymous';
      let videoBlob = result.videoBlob;
      let saveError = result.downloadError;

      if (!videoBlob && result.videoUrl) {
        if (result.videoUrl.startsWith('data:')) {
          videoBlob = dataUrlToBlob(result.videoUrl) || undefined;
        } else {
          setLoadingMessage('Menyimpan video MP4 ke Blob biner IndexedDB...');
          try {
            videoBlob = await fetchUrlToBlob(result.videoUrl, result.usedToken);
            saveError = undefined;
          } catch (e: any) {
            saveError = e?.message || 'Gagal mengunduh file MP4 permanen dari server Gradio.';
            console.warn('Video download to Blob failed:', saveError);
          }
        }
      }

      if (videoBlob) {
        const thumbnailUrl =
          (await createVideoThumbnail(videoBlob)) ||
          (await compressImageToThumbnail(vidImage)) ||
          undefined;

        setCurrentVideoResult({
          videoBlob,
          seed: vidSeed || -1,
          usedTokenMasked,
        });

        const historyItem: GenerationHistoryItem = {
          id: Math.random().toString(36).substring(2, 9),
          type: 'video',
          videoBlob,
          thumbnailUrl,
          prompt: vidPrompt,
          seed: vidSeed || -1,
          timestamp: new Date().toISOString(),
          usedTokenMasked,
        };

        const { addHistoryItem } = await import('./utils/db');
        await addHistoryItem(historyItem);
        setHistory(prev => [historyItem, ...prev]);
      } else {
        setCurrentVideoResult({
          videoUrl: result.videoUrl,
          seed: vidSeed || -1,
          usedTokenMasked,
          usedToken: result.usedToken,
          saveError: saveError || 'Video gagal diunduh sebagai Blob permanen sehingga belum disimpan ke Gallery.',
          prompt: vidPrompt,
        });
      }
    } catch (err: any) {
      alert(`Error: ${err.message || 'Failed to generate video'}`);
    } finally {
      setIsLoading(false);
      setLoadingMessage('');
    }
  };

  const handleRetrySaveVideoOffline = async () => {
    if (!currentVideoResult?.videoUrl || currentVideoResult.videoBlob) return;
    setIsRetryingVideoSave(true);
    try {
      const videoBlob = await fetchUrlToBlob(currentVideoResult.videoUrl, currentVideoResult.usedToken);
      const thumbnailUrl =
        (await createVideoThumbnail(videoBlob)) ||
        (vidImage ? await compressImageToThumbnail(vidImage) : null) ||
        undefined;

      const historyItem: GenerationHistoryItem = {
        id: Math.random().toString(36).substring(2, 9),
        type: 'video',
        videoBlob,
        thumbnailUrl,
        prompt: currentVideoResult.prompt || vidPrompt || 'LTX Video',
        seed: currentVideoResult.seed,
        timestamp: new Date().toISOString(),
        usedTokenMasked: currentVideoResult.usedTokenMasked,
      };

      const { addHistoryItem } = await import('./utils/db');
      await addHistoryItem(historyItem);
      setHistory(prev => [historyItem, ...prev]);
      setCurrentVideoResult({
        videoBlob,
        seed: currentVideoResult.seed,
        usedTokenMasked: currentVideoResult.usedTokenMasked,
      });
    } catch (err: any) {
      alert(`Masih gagal mengunduh video permanen: ${err?.message || 'Error'}`);
    } finally {
      setIsRetryingVideoSave(false);
    }
  };

  // Upscale Image using Steppe 2.0 client service with token rotation
  const handleUpscale = async () => {
    if (!upscaleInput) {
      alert('Silakan unggah gambar yang ingin di-upscale terlebih dahulu.');
      return;
    }

    setIsLoading(true);
    setLoadingMessage('Preparing image & connecting to Steppe 2.0 Space...');

    try {
      const tokens = getTokensArray();
      const lastWorkingIndex = Number(localStorage.getItem('steppe_upscale_last_working_index') || 0);

      const activeUpscaleSpaceUrl = upscaleSpaceUrl.trim() || DEFAULT_STEPPE_SPACE_URL;
      pushSpaceUrlHistory('steppe_upscale_space_url_history', activeUpscaleSpaceUrl);

      const result = await upscaleImageClientSide({
        image: upscaleInput,
        settings: upscaleSettings,
        spaceUrl: activeUpscaleSpaceUrl,
        tokens,
        lastWorkingIndex,
        onStatusUpdate: (status) => setLoadingMessage(status),
      });

      if (result.usedIndex !== undefined) {
        localStorage.setItem('steppe_upscale_last_working_index', result.usedIndex.toString());
      }

      const usedTokenMasked =
        result.usedIndex !== undefined ? `Token #${Number(result.usedIndex) + 1}` : 'Anonymous';

      let savedDataUrl: string | undefined;
      if (result.fullResBlob) {
        try {
          savedDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(result.fullResBlob!);
          });
        } catch (err) {
          console.warn('Failed to convert upscaled PNG Blob to Data URL:', err);
        }
      }

      setCurrentUpscaleResult({
        baselinePreviewUrl: result.baselinePreviewUrl,
        baselinePreviewBlob: result.baselinePreviewBlob,
        resultPreviewUrl: result.resultPreviewUrl,
        resultPreviewBlob: result.resultPreviewBlob,
        fullResUrl: result.fullResUrl,
        fullResBlob: result.fullResBlob,
        savedDataUrl,
        seed: result.seed,
        status: result.status,
        usedTokenMasked,
      });

      if (savedDataUrl) {
        const historyItem: GenerationHistoryItem = {
          id: Math.random().toString(36).substring(2, 9),
          type: 'upscale',
          imageUrl: savedDataUrl,
          prompt: `Steppe 2.0 Upscale · ${upscaleSettings.scale} · ${upscaleSettings.model} · Decoder ${upscaleSettings.decoder}`,
          seed: result.seed,
          size: `${upscaleSettings.scale} (HFF ${upscaleSettings.hff.toFixed(2)}${upscaleSettings.scale !== '2x' ? ` / ${upscaleSettings.secondHff.toFixed(2)}` : ''})`,
          timestamp: new Date().toISOString(),
          usedTokenMasked,
        };

        const { addHistoryItem } = await import('./utils/db');
        await addHistoryItem(historyItem);
        setHistory((prev) => [historyItem, ...prev]);
      }
    } catch (err: any) {
      alert(`Error: ${err.message || 'Failed to upscale image'}`);
    } finally {
      setIsLoading(false);
      setLoadingMessage('');
    }
  };

  const renderMarkdownBold = (text: string) => {
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, idx) =>
      part.startsWith('**') && part.endsWith('**') ? (
        <strong key={idx} className="text-cyan-200 font-semibold">
          {part.slice(2, -2)}
        </strong>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  };

  // Handle file uploads
  const handleMainImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      const base64 = await convertToPngBase64(url);
      setMainImage(base64);
      URL.revokeObjectURL(url);
    }
  };

  const handleVidImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      const base64 = await convertToPngBase64(url);
      setVidImage(base64);
      URL.revokeObjectURL(url);
    }
  };

  const handleExtraImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files) {
      for (const file of Array.from(files)) {
        const url = URL.createObjectURL(file);
        const base64 = await convertToPngBase64(url);
        setExtraImages(prev => [...prev, base64]);
        URL.revokeObjectURL(url);
      }
    }
  };

  const downloadMedia = (url: string | undefined, type: 'image' | 'video', index?: number, blob?: Blob) => {
    const now = new Date();
    const day = String(now.getDate()).padStart(2, '0');
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const year = now.getFullYear();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');
    
    const seqNum = String(index !== undefined ? index + 1 : Math.max(1, history.length)).padStart(3, '0');
    const ext = type === 'video' ? 'mp4' : 'png';
    const filename = `${type === 'video' ? 'video' : 'image'}-${day}-${month}-${year}_${hours}-${minutes}-${seconds}-${seqNum}.${ext}`;

    if (blob) {
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      return;
    }

    if (!url) return;

    if (url.startsWith('data:')) {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    fetch(url)
      .then(res => res.blob())
      .then(fetchedBlob => {
        const blobUrl = URL.createObjectURL(fetchedBlob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      })
      .catch(() => {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.target = '_blank';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      });
  };

  const handleRestoreComplete = async (result: { restoredSettings: Record<string, string> }) => {
    const { getHistory } = await import('./utils/db');
    const items = await getHistory();
    items.sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    setHistory(items);

    const s = result.restoredSettings;
    if (s.qwen_hf_tokens !== undefined) {
      setTokenInputText(s.qwen_hf_tokens);
      const parsedTokens = s.qwen_hf_tokens
        .split('\n')
        .map((t) => t.trim())
        .filter(Boolean);
      setTokenStatuses(parsedTokens.map((token) => ({ token, status: 'untested' })));
    }
    if (s.qwen_gemini_keys !== undefined) {
      setGeminiKeyInputText(s.qwen_gemini_keys);
    }
    if (s.qwen_gemini_model !== undefined) {
      setGeminiModel(s.qwen_gemini_model || DEFAULT_GEMINI_MODEL);
    }
    if (s.qwen_gen_space_url !== undefined) {
      setGenSpaceUrl(s.qwen_gen_space_url || DEFAULT_QWEN_GEN_SPACE_URL);
    }
    if (s.qwen_edit_space_urls !== undefined) {
      try {
        setEditSpaceUrls(JSON.parse(s.qwen_edit_space_urls));
      } catch {}
    }
    if (s.ltx_video_space_url !== undefined) {
      setVidSpaceUrl(s.ltx_video_space_url || DEFAULT_LTX_SPACE_URL);
    }
    if (s.steppe_upscale_space_url !== undefined) {
      setUpscaleSpaceUrl(s.steppe_upscale_space_url || DEFAULT_STEPPE_SPACE_URL);
    }
    if (s.sidebar_collapsed !== undefined) {
      setSidebarCollapsed(s.sidebar_collapsed === 'true');
    }
    if (s.sidebar_width !== undefined) {
      const savedW = Number(s.sidebar_width);
      if (Number.isFinite(savedW) && savedW >= SIDEBAR_MIN_WIDTH && savedW <= SIDEBAR_MAX_WIDTH) {
        setSidebarWidth(savedW);
      }
    }

    // Notify all Space URL history inputs to reload from localStorage
    try {
      window.dispatchEvent(new CustomEvent(SPACE_HISTORY_EVENT));
    } catch {}
  };

  const handleResetComplete = (result: {
    clearedGallery: boolean;
    clearedCredentials: boolean;
    clearedBookmarksHistory: boolean;
  }) => {
    if (result.clearedGallery) {
      setHistory([]);
      setSelectedIds([]);
      setIsSelectMode(false);
      setGalleryViewerIndex(null);
      setFullScreenMedia(null);
    }
    if (result.clearedCredentials) {
      setTokenInputText('');
      setTokenStatuses([]);
      setGeminiKeyInputText('');
      setGeminiModel(DEFAULT_GEMINI_MODEL);
      setGeminiTestResult(null);
    }
    if (result.clearedBookmarksHistory) {
      setGenSpaceUrl(DEFAULT_QWEN_GEN_SPACE_URL);
      setEditSpaceUrls({});
      setVidSpaceUrl(DEFAULT_LTX_SPACE_URL);
      setUpscaleSpaceUrl(DEFAULT_STEPPE_SPACE_URL);
      setSidebarCollapsed(false);
      try {
        window.dispatchEvent(new CustomEvent(SPACE_HISTORY_EVENT));
      } catch {}
    }
  };

  const galleryViewerItems = useMemo<ViewerMediaItem[]>(
    () =>
      history.map((item) => ({
        url: item.type === 'video' ? item.videoUrl : item.imageUrl,
        blob: item.videoBlob,
        type: item.type === 'video' ? 'video' : 'image',
        label: item.type,
      })),
    [history]
  );

  useEffect(() => {
    if (galleryViewerIndex !== null && galleryViewerIndex >= galleryViewerItems.length) {
      setGalleryViewerIndex(galleryViewerItems.length > 0 ? galleryViewerItems.length - 1 : null);
    }
  }, [galleryViewerIndex, galleryViewerItems.length]);

  const activeTabLabel =
    activeTab === 'generate'
      ? 'Generate'
      : activeTab === 'edit'
        ? 'Edit'
        : activeTab === 'video'
          ? 'Video'
          : activeTab === 'upscale'
            ? 'Upscale'
            : activeTab === 'universal'
              ? 'Space'
              : `Gallery (${history.length})`;

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  const handleSidebarResizeStart = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setIsResizingSidebar(true);

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onPointerMove = (moveEvent: PointerEvent) => {
      const rawX = moveEvent.clientX;
      if (rawX < SIDEBAR_COLLAPSE_THRESHOLD) {
        if (!sidebarCollapsedRef.current) {
          sidebarCollapsedRef.current = true;
          setSidebarCollapsed(true);
        }
      } else {
        const clamped = Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, rawX));
        if (sidebarCollapsedRef.current) {
          sidebarCollapsedRef.current = false;
          setSidebarCollapsed(false);
        }
        sidebarWidthRef.current = clamped;
        setSidebarWidth(clamped);
      }
    };

    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      setIsResizingSidebar(false);
      try {
        localStorage.setItem('sidebar_collapsed', String(sidebarCollapsedRef.current));
        localStorage.setItem('sidebar_width', String(Math.round(sidebarWidthRef.current)));
      } catch {}
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }, []);

  const handleSidebarResizeReset = useCallback(() => {
    setSidebarCollapsed(false);
    setSidebarWidth(SIDEBAR_DEFAULT_WIDTH);
    try {
      localStorage.setItem('sidebar_collapsed', 'false');
      localStorage.setItem('sidebar_width', String(SIDEBAR_DEFAULT_WIDTH));
    } catch {}
  }, []);

  const navItems: Array<{
    id: 'generate' | 'edit' | 'video' | 'upscale' | 'universal' | 'gallery';
    label: string;
    icon: React.ReactNode;
    activeClass: string;
    iconClass: string;
    badge?: number;
  }> = [
    {
      id: 'generate',
      label: 'Generate',
      icon: <Sparkles className="h-4 w-4 shrink-0" />,
      activeClass: 'bg-purple-600 border-purple-500 text-white shadow-lg shadow-purple-600/25',
      iconClass: 'text-purple-400',
    },
    {
      id: 'edit',
      label: 'Edit',
      icon: <Layers className="h-4 w-4 shrink-0" />,
      activeClass: 'bg-purple-600 border-purple-500 text-white shadow-lg shadow-purple-600/25',
      iconClass: 'text-purple-400',
    },
    {
      id: 'video',
      label: 'Video',
      icon: <Film className="h-4 w-4 shrink-0" />,
      activeClass: 'bg-pink-600 border-pink-500 text-white shadow-lg shadow-pink-600/25',
      iconClass: 'text-pink-300',
    },
    {
      id: 'upscale',
      label: 'Upscale',
      icon: <ZoomIn className="h-4 w-4 shrink-0" />,
      activeClass: 'bg-cyan-600 border-cyan-500 text-white shadow-lg shadow-cyan-600/25',
      iconClass: 'text-cyan-300',
    },
    {
      id: 'universal',
      label: 'Space',
      icon: <Compass className="h-4 w-4 shrink-0" />,
      activeClass: 'bg-amber-600 border-amber-500 text-white shadow-lg shadow-amber-600/25',
      iconClass: 'text-amber-300',
    },
    {
      id: 'gallery',
      label: 'Gallery',
      icon: <History className="h-4 w-4 shrink-0" />,
      activeClass: 'bg-purple-600 border-purple-500 text-white shadow-lg shadow-purple-600/25',
      iconClass: 'text-slate-300',
      badge: history.length,
    },
  ];

  return (
    <div className="h-dvh overflow-hidden bg-slate-950 text-slate-100 flex font-sans selection:bg-purple-500 selection:text-white">
      {/* Info Modal */}
      {infoModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <h3 className="text-lg font-bold mb-4">Creation Info</h3>
            <div className="space-y-3 text-sm text-slate-300">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <strong className="text-slate-400">Prompt:</strong>
                  <button 
                    onClick={async (e) => {
                      const btn = e.currentTarget;
                      const originalText = btn.innerHTML;
                      await navigator.clipboard.writeText(infoModal.prompt);
                      btn.innerHTML = '<span class="flex items-center space-x-1 text-emerald-400"><svg class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg><span>Tersalin!</span></span>';
                      setTimeout(() => { btn.innerHTML = originalText; }, 2000);
                    }}
                    className="text-xs bg-slate-800 hover:bg-slate-700 px-2 py-1 rounded flex items-center space-x-1 transition-all"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </button>
                </div>
                <pre className="bg-slate-950 p-3 rounded-lg text-xs font-mono text-slate-400 whitespace-pre-wrap border border-slate-800">{infoModal.prompt}</pre>
              </div>
              <p><strong>Size:</strong> {infoModal.size || 'N/A'}</p>
              <p><strong>Steps:</strong> {infoModal.steps || 'N/A'}</p>
              <p><strong>LoRA Scale:</strong> {infoModal.loraScale || 'N/A'}</p>
              <p><strong>Seed:</strong> {infoModal.seed}</p>
              <p><strong>Timestamp:</strong> {infoModal.timestamp}</p>
            </div>
            <button onClick={() => setInfoModal(null)} className="mt-6 w-full py-2 bg-slate-800 hover:bg-slate-700 rounded-lg">Close</button>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmModal.isOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-sm w-full p-6 shadow-2xl">
            <h3 className="text-lg font-bold mb-2 text-red-400">{confirmModal.title}</h3>
            <p className="text-sm text-slate-300 mb-6">{confirmModal.message}</p>
            <div className="flex space-x-3">
              <button onClick={() => setConfirmModal(prev => ({...prev, isOpen: false}))} className="flex-1 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg">Cancel</button>
              <button onClick={() => { confirmModal.onConfirm(); setConfirmModal(prev => ({...prev, isOpen: false})); }} className="flex-1 py-2 bg-red-600 hover:bg-red-500 rounded-lg">Confirm</button>
            </div>
          </div>
        </div>
      )}

      {/* Desktop Left Sidebar Navigation */}
      <aside
        style={{ width: sidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH : sidebarWidth }}
        className={`relative hidden md:flex flex-col h-full shrink-0 bg-slate-900/95 border-r border-slate-800 z-40 ${
          isResizingSidebar ? '' : 'transition-[width] duration-200'
        }`}
      >
        {/* Brand + Collapse Toggle */}
        <div
          className={`flex items-center border-b border-slate-800/80 h-[68px] px-3 ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <div className="flex items-center space-x-2.5 min-w-0">
            <img
              src="/assets/aistudio/file_0000000087948211bbeb8a80d1c68b65_380910fc.png"
              alt="AI Studio Logo"
              className="h-9 w-9 rounded-xl object-contain shrink-0 drop-shadow-[0_2px_10px_rgba(168,85,247,0.35)]"
            />
            {!sidebarCollapsed && (
              <h1 className="font-logo text-lg tracking-wider flex items-center gap-1 select-none leading-none truncate">
                <span className="font-black bg-gradient-to-r from-fuchsia-500 via-blue-400 to-cyan-400 bg-clip-text text-transparent">
                  AI
                </span>
                <span
                  className={`font-bold bg-gradient-to-b bg-clip-text text-transparent ${
                    isDarkMode
                      ? 'from-white via-slate-100 to-indigo-200'
                      : 'from-slate-900 via-slate-700 to-indigo-700'
                  }`}
                >
                  Studio
                </span>
              </h1>
            )}
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition shrink-0"
              title="Kecilkan sidebar"
              aria-label="Kecilkan sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {navItems.map((item, idx) => {
            const isActive = activeTab === item.id;
            return (
              <React.Fragment key={item.id}>
                {idx === 5 && <div className="my-2 border-t border-slate-800/80" />}
                <button
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  title={sidebarCollapsed ? (item.badge !== undefined ? `${item.label} (${item.badge})` : item.label) : undefined}
                  className={`w-full relative flex items-center rounded-xl border text-sm font-medium transition ${
                    sidebarCollapsed ? 'justify-center p-2.5' : 'px-3.5 py-2.5 space-x-3'
                  } ${
                    isActive
                      ? item.activeClass
                      : 'bg-transparent border-transparent text-slate-300 hover:bg-slate-800/80 hover:border-slate-700/80 hover:text-slate-100'
                  }`}
                >
                  <span className={isActive ? 'text-white' : item.iconClass}>{item.icon}</span>
                  {!sidebarCollapsed && <span className="flex-1 text-left truncate">{item.label}</span>}
                  {!sidebarCollapsed && item.badge !== undefined && (
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-md ${
                        isActive ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                  {sidebarCollapsed && item.badge !== undefined && item.badge > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-purple-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center border border-slate-900">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        {/* Sidebar Footer: Expand toggle (when collapsed) & Tokens */}
        <div className="p-3 border-t border-slate-800/80 space-y-2">
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              className="w-full flex items-center justify-center p-2.5 rounded-xl bg-slate-800/70 hover:bg-slate-800 text-slate-300 border border-slate-700/70 transition"
              title="Perluas sidebar"
              aria-label="Perluas sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            title={sidebarCollapsed ? 'Settings' : undefined}
            className={`w-full relative flex items-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-sm font-medium transition shadow-sm hover:border-purple-500/50 ${
              sidebarCollapsed ? 'justify-center p-2.5' : 'px-3.5 py-2.5 justify-between'
            }`}
          >
            <span className="flex items-center space-x-2.5 min-w-0">
              <Settings className="h-4 w-4 text-purple-400 shrink-0" />
              {!sidebarCollapsed && <span className="truncate">Settings</span>}
            </span>
            {!sidebarCollapsed && tokenStatuses.some(t => t.status === 'valid') && (
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
            )}
            {sidebarCollapsed && tokenStatuses.some(t => t.status === 'valid') && (
              <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-emerald-400" />
            )}
          </button>
        </div>

        {/* Drag-to-resize handle */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Ubah lebar sidebar"
          aria-valuemin={SIDEBAR_MIN_WIDTH}
          aria-valuemax={SIDEBAR_MAX_WIDTH}
          aria-valuenow={sidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH : Math.round(sidebarWidth)}
          title="Tarik untuk ubah lebar sidebar (klik ganda untuk reset)"
          onPointerDown={handleSidebarResizeStart}
          onDoubleClick={handleSidebarResizeReset}
          className="group absolute top-0 -right-1 bottom-0 w-2.5 cursor-col-resize z-50 flex items-center justify-center touch-none select-none"
        >
          <span
            className={`w-[2px] h-full transition-colors duration-150 ${
              isResizingSidebar
                ? 'bg-purple-500 shadow-[0_0_8px_rgba(168,85,247,0.8)]'
                : 'bg-transparent group-hover:bg-purple-500/70'
            }`}
          />
        </div>
      </aside>

      {/* Right Content Column */}
      <div className="flex-1 min-w-0 h-full min-h-0 flex flex-col overflow-hidden">
        {/* Top Header */}
        <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur relative z-30 px-4 sm:px-6 h-[68px] flex items-center justify-between shrink-0">
          {/* Mobile Brand */}
          <div className="flex md:hidden items-center space-x-2.5">
            <img
              src="/assets/aistudio/file_0000000087948211bbeb8a80d1c68b65_380910fc.png"
              alt="AI Studio Logo"
              className="h-9 w-9 rounded-xl object-contain shrink-0 drop-shadow-[0_2px_10px_rgba(168,85,247,0.35)]"
            />
            <h1 className="font-logo text-lg tracking-wider flex items-center gap-1 select-none leading-none">
              <span className="font-black bg-gradient-to-r from-fuchsia-500 via-blue-400 to-cyan-400 bg-clip-text text-transparent">
                AI
              </span>
              <span
                className={`font-bold bg-gradient-to-b bg-clip-text text-transparent ${
                  isDarkMode
                    ? 'from-white via-slate-100 to-indigo-200'
                    : 'from-slate-900 via-slate-700 to-indigo-700'
                }`}
              >
                Studio
              </span>
            </h1>
          </div>

          {/* Desktop Active Section Heading */}
          <div className="hidden md:flex items-center space-x-2.5">
            <h2 className="text-base font-bold text-slate-100 tracking-tight">{activeTabLabel}</h2>
          </div>

          <div className="flex items-center space-x-2 sm:space-x-3">
            <div className="hidden sm:block">
              <PWAInstallButton />
            </div>

            <button
              onClick={() => setIsSettingsOpen(true)}
              aria-label="Settings"
              className="md:hidden px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center space-x-1.5 text-xs font-medium transition shadow-sm hover:border-purple-500/50"
            >
              <Settings className="h-3.5 w-3.5 text-purple-400" />
              <span className="hidden xs:inline">Settings</span>
              {tokenStatuses.some(t => t.status === 'valid') && (
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping"></span>
              )}
            </button>
          </div>
        </header>

      {/* Scrollable Page Content Area (scrollbar starts below Header; on Gallery, below the sub-header) */}
      <div
        className={`flex-1 min-h-0 flex flex-col ${
          activeTab === 'gallery' ? 'overflow-hidden' : 'overflow-y-auto overscroll-y-contain'
        }`}
      >
      {/* Main Content Area */}
      <main
        className={
          activeTab === 'gallery'
            ? 'flex-1 min-h-0 flex flex-col overflow-hidden w-full'
            : 'max-w-7xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start pb-24 md:pb-6'
        }
      >
        <div className={activeTab === 'universal' ? 'contents' : 'hidden'}>
          <UniversalSpaceTab
            getTokens={getTokensArray}
            onSendToEdit={(dataUrl) => {
              setMainImage(dataUrl);
              setActiveTab('edit');
            }}
            onSendToVideo={(dataUrl) => {
              setVidImage(dataUrl);
              setActiveTab('video');
            }}
            onSendToUpscale={(dataUrl) => {
              setUpscaleInput(dataUrl);
              setActiveTab('upscale');
            }}
            onOpenFullscreen={(media) => setFullScreenMedia(media)}
            onDownloadMedia={downloadMedia}
            onSaveToGallery={async (entry) => {
              const historyItem: GenerationHistoryItem = {
                id: Math.random().toString(36).substring(2, 9),
                type: entry.type,
                imageUrl: entry.imageUrl,
                videoBlob: entry.videoBlob,
                videoUrl: entry.videoUrl,
                prompt: entry.prompt,
                seed: entry.seed,
                timestamp: new Date().toISOString(),
                usedTokenMasked: entry.usedTokenMasked,
              };
              const { addHistoryItem } = await import('./utils/db');
              await addHistoryItem(historyItem);
              setHistory((prev) => [historyItem, ...prev]);
            }}
          />
        </div>
        {activeTab === 'universal' ? null : activeTab === 'gallery' ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden w-full">
            <div className="shrink-0 z-20 bg-slate-950/95 backdrop-blur-md border-b border-slate-800">
              <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                <h2 className="text-2xl font-bold">Creation Gallery</h2>
                <p className="text-sm text-slate-400">View, download, or reuse past images and videos.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <button
                  onClick={() => setActiveTab('generate')}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-sm font-medium transition"
                >
                  Create New
                </button>
                {history.length > 0 && !isSelectMode && (
                  <>
                    <button
                      onClick={() => setIsSelectMode(true)}
                      className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-sm font-medium transition"
                    >
                      Select
                    </button>
                    <button
                      onClick={() => {
                        setConfirmModal({
                          isOpen: true,
                          title: 'Clear All History',
                          message: 'Are you sure you want to clear all history? This action cannot be undone.',
                          onConfirm: async () => {
                            const { clearHistory } = await import('./utils/db');
                            await clearHistory();
                            setHistory([]);
                            setSelectedIds([]);
                          }
                        });
                      }}
                      className="px-4 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 rounded-xl text-sm font-medium transition"
                    >
                      Clear History
                    </button>
                  </>
                )}
                {history.length > 0 && isSelectMode && (
                  <>
                    <button
                      onClick={() => {
                        if (selectedIds.length === history.length) {
                          setSelectedIds([]);
                        } else {
                          setSelectedIds(history.map(item => item.id));
                        }
                      }}
                      className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-sm font-medium transition"
                    >
                      {selectedIds.length === history.length ? 'Deselect All' : 'Select All'}
                    </button>
                    {selectedIds.length > 0 && (
                      <button
                        onClick={() => {
                          setConfirmModal({
                            isOpen: true,
                            title: `Delete Selected (${selectedIds.length})`,
                            message: `Are you sure you want to delete ${selectedIds.length} selected item(s)? This action cannot be undone.`,
                            onConfirm: async () => {
                              const { deleteHistoryItem } = await import('./utils/db');
                              for (const id of selectedIds) {
                                await deleteHistoryItem(id);
                              }
                              setHistory(prev => prev.filter(h => !selectedIds.includes(h.id)));
                              setSelectedIds([]);
                              setIsSelectMode(false);
                            }
                          });
                        }}
                        className="px-3.5 py-2 bg-red-600/20 hover:bg-red-600/40 text-red-400 border border-red-500/30 rounded-xl text-sm font-medium transition flex items-center space-x-1.5"
                      >
                        <Trash2 className="h-4 w-4" />
                        <span>Delete ({selectedIds.length})</span>
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setIsSelectMode(false);
                        setSelectedIds([]);
                      }}
                      className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-sm font-medium transition"
                    >
                      Done
                    </button>
                  </>
                )}
              </div>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
              <div className="max-w-7xl w-full mx-auto p-4 sm:p-6 pb-24 md:pb-6">
            {history.length === 0 ? (
              <div className="text-center py-20 bg-slate-900/40 border border-slate-800 rounded-2xl">
                <ImageIcon className="h-12 w-12 text-slate-600 mx-auto mb-3" />
                <h3 className="text-lg font-medium text-slate-300">No creations saved yet</h3>
                <p className="text-sm text-slate-500 max-w-sm mx-auto mt-1">Start generating images or videos in the studio to see them saved here.</p>
                <button
                  onClick={() => setActiveTab('generate')}
                  className="mt-6 px-5 py-2.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-sm font-medium transition inline-flex items-center space-x-2"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Start Generating</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-6">
                {history.map((item, index) => {
                  const isSelected = selectedIds.includes(item.id);
                  const toggleSelect = () => {
                    setSelectedIds(prev =>
                      prev.includes(item.id)
                        ? prev.filter(id => id !== item.id)
                        : [...prev, item.id]
                    );
                  };

                  return (
                  <div
                    key={item.id}
                    onClick={isSelectMode ? toggleSelect : undefined}
                    onKeyDown={isSelectMode ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleSelect();
                      }
                    } : undefined}
                    role={isSelectMode ? 'button' : undefined}
                    tabIndex={isSelectMode ? 0 : undefined}
                    aria-pressed={isSelectMode ? isSelected : undefined}
                    className={`bg-slate-900 border rounded-2xl overflow-hidden group transition shadow-xl flex flex-col ${
                      isSelectMode
                        ? isSelected
                          ? 'border-purple-500 ring-2 ring-purple-500/40 cursor-pointer select-none'
                          : 'border-slate-800 hover:border-purple-400/60 cursor-pointer select-none'
                        : 'border-slate-800 hover:border-purple-500/50'
                    }`}
                  >
                    <div className="relative aspect-square overflow-hidden bg-slate-950">
                      <div className={`w-full h-full ${isSelectMode ? 'pointer-events-none' : ''}`}>
                        {item.type === 'video' ? (
                          <GalleryVideoPreview
                            id={item.id}
                            videoBlob={item.videoBlob}
                            videoUrl={item.videoUrl}
                            thumbnailUrl={item.thumbnailUrl}
                            prompt={item.prompt}
                            onThumbnailGenerated={handleVideoThumbnailGenerated}
                            onVideoBlobRecovered={handleVideoBlobRecovered}
                          />
                        ) : (
                          <img
                            src={item.imageUrl}
                            alt={item.prompt}
                            className={`w-full h-full object-cover transition duration-300 ${!isSelectMode ? 'group-hover:scale-105' : ''}`}
                          />
                        )}
                      </div>
                      {isSelectMode && (
                        <>
                          {isSelected && (
                            <div className="absolute inset-0 bg-purple-600/20 pointer-events-none transition z-10" />
                          )}
                          <div
                            className={`dark-surface absolute top-2.5 left-2.5 z-10 h-6 w-6 rounded-lg border-2 flex items-center justify-center transition shadow-md ${
                              isSelected
                                ? 'bg-purple-600 border-purple-400 text-white'
                                : 'bg-slate-950/75 border-slate-300/80 text-transparent backdrop-blur-sm group-hover:border-purple-300'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5 stroke-[3]" />
                          </div>
                        </>
                      )}
                      {!isSelectMode && (
                        <>
                          <div className="dark-surface absolute top-2 right-2 flex flex-col gap-2 opacity-100 sm:opacity-0 group-hover:opacity-100 transition z-[11]">
                            <button
                              onClick={() => setInfoModal(item)}
                              className="p-2 bg-slate-950/80 hover:bg-slate-950 text-blue-400 rounded-lg backdrop-blur shadow"
                              title="Info"
                            >
                              <AlertCircle className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => {
                                setConfirmModal({
                                  isOpen: true,
                                  title: 'Delete Item',
                                  message: 'Are you sure you want to delete this item? This action cannot be undone.',
                                  onConfirm: async () => {
                                    const { deleteHistoryItem } = await import('./utils/db');
                                    await deleteHistoryItem(item.id);
                                    setHistory(prev => prev.filter(h => h.id !== item.id));
                                  }
                                });
                              }}
                              className="p-2 bg-slate-950/80 hover:bg-red-950 text-red-400 rounded-lg backdrop-blur shadow"
                              title="Hapus"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="dark-surface absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent opacity-100 sm:opacity-0 group-hover:opacity-100 transition flex items-end p-4 z-10 pointer-events-none">
                            <div className="flex space-x-2 w-full pointer-events-auto">
                              <button
                                onClick={() => downloadMedia(item.type === 'video' ? item.videoUrl : item.imageUrl, item.type === 'video' ? 'video' : 'image', index, item.videoBlob)}
                                className="flex-1 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center space-x-1 transition shadow"
                              >
                                <Download className="h-3.5 w-3.5" />
                                <span>Download</span>
                              </button>
                              <button
                                onClick={() => {
                                  if (item.imageUrl) {
                                    setMainImage(item.imageUrl);
                                    setActiveTab('edit');
                                  }
                                }}
                                className="p-2 bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-400 rounded-lg transition"
                                title="Edit"
                              >
                                <Layers className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  if (item.imageUrl) {
                                    setVidImage(item.imageUrl);
                                    setActiveTab('video');
                                  }
                                }}
                                className="p-2 bg-pink-600/20 hover:bg-pink-600/40 text-pink-400 rounded-lg transition"
                                title="Generate Video"
                              >
                                <Film className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  if (item.imageUrl) {
                                    setUpscaleInput(item.imageUrl);
                                    setActiveTab('upscale');
                                  }
                                }}
                                className="p-2 bg-cyan-600/20 hover:bg-cyan-600/40 text-cyan-400 rounded-lg transition"
                                title="Upscale"
                              >
                                <ZoomIn className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  setGalleryViewerIndex(index);
                                  setFullScreenMedia({
                                    url: item.type === 'video' ? item.videoUrl : item.imageUrl,
                                    blob: item.videoBlob,
                                    type: item.type === 'video' ? 'video' : 'image',
                                    label: item.type,
                                  });
                                }}
                                className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition"
                              >
                                <Maximize2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                      <span
                        className={`dark-surface absolute top-3 z-10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-slate-950/70 backdrop-blur rounded border ${
                          isSelectMode ? 'left-11' : 'left-3'
                        } ${
                          item.type === 'upscale'
                            ? 'text-cyan-300 border-cyan-500/30'
                            : item.type === 'video'
                              ? 'text-pink-300 border-pink-500/30'
                              : 'text-purple-300 border-purple-500/30'
                        }`}
                      >
                        {item.type}
                      </span>
                    </div>
                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <p className="text-sm text-slate-300 line-clamp-2" title={item.prompt}>
                        {item.prompt}
                      </p>
                      <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-800/80">
                        <span>Seed: {item.seed}</span>
                        <span>{item.timestamp}</span>
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Left Controls Column */}
            <div className="lg:col-span-5 space-y-6">
              {activeTab === 'generate' && (
                /* Generate Form */
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl">
                  <HFSpaceUrlInput
                    id="qwen-gen-space-url"
                    value={genSpaceUrl}
                    defaultUrl={DEFAULT_QWEN_GEN_SPACE_URL}
                    onChange={(val) => {
                      setGenSpaceUrl(val);
                      localStorage.setItem('qwen_gen_space_url', val);
                    }}
                    helperSuffix="semua parameter prompt, ukuran, steps, seed, dan LoRA tetap dikirim sama."
                    accent="purple"
                    historyKey="qwen_gen_space_url_history"
                  />

                  <div className="flex items-center justify-between">
                    <label className="text-sm font-semibold text-slate-200">Prompt Description</label>
                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => handleEnhancePrompt(false, false)}
                        disabled={isEnhancing || !prompt.trim()}
                        className="text-xs text-purple-400 hover:text-purple-300 flex items-center space-x-1 disabled:opacity-50"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>{isEnhancing ? 'Enhancing...' : 'AI Enhance Prompt'}</span>
                      </button>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(prompt);
                        }}
                        className="text-xs text-slate-400 hover:text-slate-100 flex items-center space-x-1"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={4}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Describe the image you want to generate in detail..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-purple-500 transition resize-none"
                  />

                  <div className="space-y-2">
                    <span className="text-xs font-medium text-slate-400">Quick Inspirations:</span>
                    <div className="flex flex-wrap gap-2">
                      {SAMPLE_PROMPTS.map((sp, idx) => (
                        <button
                          key={idx}
                          onClick={() => setPrompt(sp)}
                          className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-lg border border-slate-700 transition truncate max-w-full text-left"
                        >
                          {sp}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-slate-300 mb-1.5 block">Image Size / Ratio</label>
                      <select
                        value={size}
                        onChange={(e) => setSize(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-200 focus:outline-none focus:border-purple-500"
                      >
                        {SIZE_PRESETS.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-300 mb-1.5 block">Inference Steps ({steps})</label>
                      <input
                        type="range"
                        min={8}
                        max={50}
                        value={steps}
                        onChange={(e) => setSteps(Number(e.target.value))}
                        className="w-full accent-purple-500 cursor-pointer mt-2"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-slate-300 mb-1.5 block">Seed</label>
                      <input
                        type="number"
                        disabled={randomizeSeed}
                        value={seed}
                        onChange={(e) => setSeed(Number(e.target.value))}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-200 focus:outline-none focus:border-purple-500 disabled:opacity-50"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-300 mb-1.5 block">LoRA Scale ({loraScale})</label>
                      <input
                        type="range"
                        min={0.0}
                        max={1.5}
                        step={0.05}
                        value={loraScale}
                        onChange={(e) => setLoraScale(Number(e.target.value))}
                        className="w-full accent-purple-500 cursor-pointer mt-2"
                      />
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 pt-1">
                    <input
                      type="checkbox"
                      id="randSeed"
                      checked={randomizeSeed}
                      onChange={(e) => setRandomizeSeed(e.target.checked)}
                      className="rounded bg-slate-950 border-slate-700 text-purple-600 focus:ring-purple-500 h-4 w-4"
                    />
                    <label htmlFor="randSeed" className="text-xs text-slate-300 cursor-pointer select-none">
                      Randomize seed on each generation
                    </label>
                  </div>

                  <button
                    onClick={handleGenerate}
                    disabled={isLoading}
                    className="w-full py-4 rounded-xl bg-gradient-to-r from-purple-600 via-indigo-600 to-pink-600 hover:opacity-90 text-white font-bold text-base shadow-xl shadow-purple-600/30 transition flex items-center justify-center space-x-2 disabled:opacity-50"
                  >
                    {isLoading ? (
                      <>
                        <RefreshCw className="h-5 w-5 animate-spin" />
                        <span>Generating...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-5 w-5" />
                        <span>Generate Image</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {activeTab === 'edit' && (
                /* Edit Form */
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl">
                  <div>
                    <label className="text-xs font-semibold text-slate-300 mb-1.5 block">Select Edit Space</label>
                    <select
                      value={editSpace}
                      onChange={(e) => setEditSpace(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-200 focus:outline-none focus:border-purple-500"
                    >
                      <option value="rdata92/qwen-image-21-uncensored">Qwen-Image-2.1 Uncensored (Standard)</option>
                      <option value="bennie2390/Qwen-Image-Edit-Rapid-AIO-Loras-Experimental">Qwen-Image-Edit Rapid AIO & LoRAs (Experimental)</option>
                    </select>
                  </div>

                  <HFSpaceUrlInput
                    id="qwen-edit-space-url"
                    value={activeEditSpaceUrl}
                    defaultUrl={defaultEditSpaceUrl}
                    onChange={handleEditSpaceUrlChange}
                    helperSuffix={
                      editSpace === RAPID_AIO_SPACE_ID
                        ? 'semua parameter Rapid AIO (/infer), style, gambar, seed, dan pengaturan lanjutan tetap dikirim sama.'
                        : 'semua parameter edit (/edit), gambar referensi, steps, seed, dan LoRA tetap dikirim sama.'
                    }
                    accent="purple"
                    historyKey={
                      editSpace === RAPID_AIO_SPACE_ID
                        ? 'qwen_edit_rapid_space_url_history'
                        : 'qwen_edit_std_space_url_history'
                    }
                  />

                  <div>
                    <label className="text-sm font-semibold text-slate-200 mb-2 block">Main Reference Image</label>
                    {mainImage ? (
                      <div className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-800 group">
                        <img src={mainImage} alt="Main reference" className="w-full h-full object-cover" />
                        <button
                          onClick={() => setMainImage(null)}
                          className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-lg opacity-80 hover:opacity-100 transition"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <label 
                        onDragOver={handleDragOver}
                        onDrop={(e) => handleDrop(e, setMainImage)}
                        className="border-2 border-dashed border-slate-700 hover:border-purple-500 rounded-xl p-6 flex flex-col items-center justify-center cursor-pointer bg-slate-950/50 transition"
                      >
                        <ImageIcon className="h-8 w-8 text-slate-500 mb-2" />
                        <span className="text-sm text-slate-300 font-medium">Upload or Drop main image</span>
                        <span className="text-xs text-slate-500 mt-1">PNG, JPG up to 20MB</span>
                        <input type="file" accept="image/*" onChange={handleMainImageUpload} className="hidden" />
                      </label>
                    )}
                  </div>

                  <div>
                    <label className="text-sm font-semibold text-slate-200 mb-1.5 block">Extra Reference Images (Optional, up to 9)</label>
                    <div className="grid grid-cols-3 gap-2">
                      {extraImages.map((img, i) => (
                        <div key={i} className="relative aspect-square rounded-lg overflow-hidden bg-slate-950 border border-slate-800">
                          <img src={img} alt={`Extra ${i}`} className="w-full h-full object-cover" />
                          <button
                            onClick={() => setExtraImages(prev => prev.filter((_, idx) => idx !== i))}
                            className="absolute top-1 right-1 p-1 bg-red-600 text-white rounded transition"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                      {extraImages.length < 9 && (
                        <label 
                          onDragOver={handleDragOver}
                          onDrop={handleExtraDrop}
                          className="border border-dashed border-slate-700 hover:border-purple-500 rounded-lg aspect-square flex flex-col items-center justify-center cursor-pointer bg-slate-950/50 transition"
                        >
                          <Plus className="h-5 w-5 text-slate-500" />
                          <input type="file" accept="image/*" multiple onChange={handleExtraImagesUpload} className="hidden" />
                        </label>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <label className="text-sm font-semibold text-slate-200">Edit Instruction</label>
                    <button
                      onClick={() => handleEnhancePrompt(true, false)}
                      disabled={isEnhancing || !editPrompt.trim()}
                      className="text-xs text-purple-400 hover:text-purple-300 flex items-center space-x-1 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>{isEnhancing ? 'Enhancing...' : 'AI Enhance'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={editPrompt}
                    onChange={(e) => setEditPrompt(e.target.value)}
                    placeholder="e.g. Change the background to a sunset beach..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-purple-500 transition resize-none"
                  />

                  {editSpace === RAPID_AIO_SPACE_ID ? (
                    <RapidAioControls
                      settings={rapidAioSettings}
                      onChange={setRapidAioSettings}
                      editPrompt={editPrompt}
                      onPromptChange={setEditPrompt}
                      onUploadImage2={handleRapidImage2Upload}
                      onDropImage2={handleRapidImage2Drop}
                      onAddDerivedRef={handleAddDerivedRef}
                      isAddingDerived={isAddingDerived}
                    />
                  ) : (
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-semibold text-slate-300 mb-1.5 block">Steps ({editSteps})</label>
                        <input
                          type="range"
                          min={8}
                          max={50}
                          value={editSteps}
                          onChange={(e) => setEditSteps(Number(e.target.value))}
                          className="w-full accent-purple-500 cursor-pointer mt-2"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-slate-300 mb-1.5 block">LoRA Scale ({editLoraScale})</label>
                        <input
                          type="range"
                          min={0.0}
                          max={1.5}
                          step={0.05}
                          value={editLoraScale}
                          onChange={(e) => setEditLoraScale(Number(e.target.value))}
                          className="w-full accent-purple-500 cursor-pointer mt-2"
                        />
                      </div>
                    </div>
                  )}

                  <button
                    onClick={handleEdit}
                    disabled={isLoading}
                    className="w-full py-4 rounded-xl bg-gradient-to-r from-purple-600 via-indigo-600 to-pink-600 hover:opacity-90 text-white font-bold text-base shadow-xl shadow-purple-600/30 transition flex items-center justify-center space-x-2 disabled:opacity-50"
                  >
                    {isLoading ? (
                      <>
                        <RefreshCw className="h-5 w-5 animate-spin" />
                        <span>Editing Image...</span>
                      </>
                    ) : (
                      <>
                        <Layers className="h-5 w-5" />
                        <span>Edit Image</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {activeTab === 'video' && (
                /* Video Generator Form (LTX 2.3) */
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl">
                  <HFSpaceUrlInput
                    id="ltx-space-url"
                    value={vidSpaceUrl}
                    defaultUrl={DEFAULT_LTX_SPACE_URL}
                    onChange={(val) => {
                      setVidSpaceUrl(val);
                      localStorage.setItem('ltx_video_space_url', val);
                    }}
                    helperSuffix="semua parameter video, keyframe, dan audio tetap dikirim sama."
                    accent="pink"
                    historyKey="ltx_video_space_url_history"
                    displayLabelOverride={resolveLtxSpaceTargets(vidSpaceUrl).displayLabel}
                  />

                  <div>
                    <label className="text-sm font-semibold text-slate-200 mb-2 block">Starting Reference Image (I2V)</label>
                    {vidImage ? (
                      <div className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-800 group">
                        <img src={vidImage} alt="Video reference" className="w-full h-full object-cover" />
                        <button
                          onClick={() => setVidImage(null)}
                          className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-lg opacity-80 hover:opacity-100 transition"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <label 
                        onDragOver={handleDragOver}
                        onDrop={(e) => handleDrop(e, setVidImage)}
                        className="border-2 border-dashed border-slate-700 hover:border-pink-500 rounded-xl p-6 flex flex-col items-center justify-center cursor-pointer bg-slate-950/50 transition"
                      >
                        <Film className="h-8 w-8 text-pink-400 mb-2" />
                        <span className="text-sm text-slate-300 font-medium">Upload or Drop starting image</span>
                        <span className="text-xs text-slate-500 mt-1">Required for LTX 2.3 Video</span>
                        <input type="file" accept="image/*" onChange={handleVidImageUpload} className="hidden" />
                      </label>
                    )}
                  </div>

                  <div className="flex items-center justify-between">
                    <label className="text-sm font-semibold text-slate-200">Video Prompt</label>
                    <button
                      onClick={() => handleEnhancePrompt(false, true)}
                      disabled={isEnhancing || !vidPrompt.trim()}
                      className="text-xs text-pink-400 hover:text-pink-300 flex items-center space-x-1 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>{isEnhancing ? 'Enhancing...' : 'AI Enhance LTX Prompt'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={vidPrompt}
                    onChange={(e) => setVidPrompt(e.target.value)}
                    placeholder="Describe the motion and scene for the video..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-pink-500 transition resize-none"
                  />

                  <div>
                    <label className="text-xs font-semibold text-slate-300 mb-1.5 block">Negative Prompt</label>
                    <input
                      type="text"
                      value={vidNegative}
                      onChange={(e) => setVidNegative(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-300 focus:outline-none focus:border-pink-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-slate-300 mb-1.5 block">Preset</label>
                      <select
                        value={vidPreset}
                        onChange={(e) => setVidPreset(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-200 focus:outline-none focus:border-pink-500"
                      >
                        {LTX_PRESETS.map((p) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-300 mb-1.5 block">Duration ({vidSeconds}s)</label>
                      <input
                        type="range"
                        min={1.0}
                        max={15.0}
                        step={0.5}
                        value={vidSeconds}
                        onChange={(e) => setVidSeconds(Number(e.target.value))}
                        className="w-full accent-pink-500 cursor-pointer mt-2"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-slate-300 mb-1.5 block">Face Mode</label>
                      <select
                        value={vidMode}
                        onChange={(e) => setVidMode(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-200 focus:outline-none focus:border-pink-500"
                      >
                        <option value="anchor only">Anchor Only</option>
                        <option value="auto face">Auto Face</option>
                        <option value="manual bbox">Manual Bbox</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-300 mb-1.5 block">Seed (-1 = Random)</label>
                      <input
                        type="number"
                        value={vidSeed}
                        onChange={(e) => setVidSeed(Number(e.target.value))}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-200 focus:outline-none focus:border-pink-500"
                      />
                    </div>
                  </div>

                  {/* LTX 2.3 Keyframes & Motion Guidance Section */}
                  <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-200">Keyframes & Motion Guidance</span>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-300 mb-1.5 block">Last Frame (optional)</label>
                      {vidLastFrame ? (
                        <div className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-800 group">
                          <img src={vidLastFrame} alt="Last frame" className="w-full h-full object-cover" />
                          <button
                            onClick={() => setVidLastFrame(null)}
                            className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-lg opacity-80 hover:opacity-100 transition"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <label 
                          onDragOver={handleDragOver}
                          onDrop={(e) => handleDrop(e, setVidLastFrame)}
                          className="border-2 border-dashed border-slate-700 hover:border-pink-500 rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer bg-slate-950/50 transition"
                        >
                          <Film className="h-6 w-6 text-pink-400 mb-1" />
                          <span className="text-xs text-slate-300 font-medium">Drop Last Frame Image Here - or - Click to Upload</span>
                          <input type="file" accept="image/*" onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              const r = new FileReader();
                              r.onload = (ev) => setVidLastFrame(ev.target?.result as string);
                              r.readAsDataURL(f);
                            }
                          }} className="hidden" />
                        </label>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-300">Keyframe Strength ({vidKfStrength})</label>
                        <span className="text-[10px] text-slate-500">applies to last frame + all middle frames</span>
                      </div>
                      <input
                        type="range"
                        min={0.0}
                        max={1.0}
                        step={0.01}
                        value={vidKfStrength}
                        onChange={(e) => setVidKfStrength(Number(e.target.value))}
                        className="w-full accent-pink-500 cursor-pointer"
                      />
                    </div>

                    <div className="flex items-center space-x-2 pt-2">
                      <input
                        type="checkbox"
                        id="mid-kf-toggle"
                        checked={vidMidKfEnabled}
                        onChange={(e) => setVidMidKfEnabled(e.target.checked)}
                        className="rounded border-slate-700 text-pink-600 focus:ring-pink-500 bg-slate-950"
                      />
                      <label htmlFor="mid-kf-toggle" className="text-xs font-semibold text-slate-200 cursor-pointer">
                        Add Intermediate Keyframes
                      </label>
                    </div>

                    {vidMidKfEnabled && (
                      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                        <span className="text-xs font-bold text-pink-400 block">Keyframe 1</span>
                        {vidMidKf1Image ? (
                          <div className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-800 group">
                            <img src={vidMidKf1Image} alt="Keyframe 1" className="w-full h-full object-cover" />
                            <button
                              onClick={() => setVidMidKf1Image(null)}
                              className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-lg opacity-80 hover:opacity-100 transition"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <label 
                            className="border-2 border-dashed border-slate-700 hover:border-pink-500 rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer bg-slate-950/50 transition"
                          >
                            <span className="text-xs text-slate-300 font-medium">Drop Image Here - or - Click to Upload</span>
                            <input type="file" accept="image/*" onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                const r = new FileReader();
                                r.onload = (ev) => setVidMidKf1Image(ev.target?.result as string);
                                r.readAsDataURL(f);
                              }
                            }} className="hidden" />
                          </label>
                        )}
                        <div>
                          <label className="text-xs font-semibold text-slate-300 mb-1 block">Position (% of video) - {vidMidKf1Pos}%</label>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={1}
                            value={vidMidKf1Pos}
                            onChange={(e) => setVidMidKf1Pos(Number(e.target.value))}
                            className="w-full accent-pink-500 cursor-pointer"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <LtxAudioControls
                    settings={vidAudioSettings}
                    onChange={setVidAudioSettings}
                  />

                  <button
                    onClick={handleVideoGenerate}
                    disabled={isLoading}
                    className="w-full py-4 rounded-xl bg-gradient-to-r from-pink-600 via-purple-600 to-indigo-600 hover:opacity-90 text-white font-bold text-base shadow-xl shadow-pink-600/30 transition flex items-center justify-center space-x-2 disabled:opacity-50"
                  >
                    {isLoading ? (
                      <>
                        <RefreshCw className="h-5 w-5 animate-spin" />
                        <span>Generating LTX Video (ComfyUI)...</span>
                      </>
                    ) : (
                      <>
                        <Film className="h-5 w-5" />
                        <span>Generate Video (LTX 2.3)</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {activeTab === 'upscale' && (
                /* Upscale Form (Steppe 2.0) */
                <SteppeUpscaleControls
                  spaceUrl={upscaleSpaceUrl}
                  onSpaceUrlChange={(val) => {
                    setUpscaleSpaceUrl(val);
                    localStorage.setItem('steppe_upscale_space_url', val);
                  }}
                  imageSrc={resolvedUpscaleInputUrl || null}
                  onImageFileSelect={(file) => setUpscaleInput(file)}
                  onImageClear={() => setUpscaleInput(null)}
                  settings={upscaleSettings}
                  onSettingsChange={setUpscaleSettings}
                  onUpscale={handleUpscale}
                  isLoading={isLoading}
                />
              )}
            </div>

            {/* Right Preview Column */}
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl flex flex-col items-center justify-center min-h-[500px] relative">
                {isLoading ? (
                  <div className="text-center space-y-4 py-20">
                    <div className="relative w-20 h-20 mx-auto">
                      <div className="absolute inset-0 rounded-full border-4 border-purple-500/20 animate-pulse"></div>
                      <div className="absolute inset-0 rounded-full border-4 border-purple-500 border-t-transparent animate-spin"></div>
                      <Sparkles className="absolute inset-0 m-auto h-8 w-8 text-purple-400 animate-bounce" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-lg font-semibold text-slate-200">
                        {activeTab === 'video'
                          ? 'Generating LTX 2.3 Video'
                          : activeTab === 'upscale'
                            ? 'Upscaling with Steppe 2.0'
                            : 'Generating Masterpiece'}
                      </h3>
                      <p className="text-xs text-slate-400 max-w-xs mx-auto">{loadingMessage}</p>
                    </div>
                  </div>
                ) : activeTab === 'video' && currentVideoResult ? (
                  <div className="w-full space-y-4">
                    <div className="relative aspect-square sm:aspect-[4/3] rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 group shadow-2xl flex items-center justify-center">
                      <video
                        src={resolvedCurrentVideoUrl || currentVideoResult.videoUrl}
                        controls
                        autoPlay
                        loop
                        playsInline
                        className="w-full h-full object-contain"
                      />
                      <div className="absolute top-4 right-4 flex space-x-2 opacity-100 sm:opacity-0 group-hover:opacity-100 transition">
                        <button
                          onClick={() => setFullScreenMedia({
                            url: currentVideoResult.videoUrl,
                            blob: currentVideoResult.videoBlob,
                            type: 'video',
                          })}
                          className="p-2.5 bg-slate-900/80 hover:bg-slate-900 text-white rounded-xl backdrop-blur transition shadow-lg"
                        >
                          <Maximize2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {currentVideoResult.saveError && !currentVideoResult.videoBlob && (
                      <div className="bg-amber-950/60 border border-amber-500/40 rounded-xl p-3.5 text-xs text-amber-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="font-semibold text-amber-300 flex items-center space-x-1.5">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            <span>Video belum tersimpan offline ke Gallery</span>
                          </div>
                          <p className="text-amber-200/80">{currentVideoResult.saveError}</p>
                        </div>
                        <button
                          onClick={handleRetrySaveVideoOffline}
                          disabled={isRetryingVideoSave}
                          className="px-3.5 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold rounded-lg transition shrink-0 flex items-center justify-center space-x-1.5"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${isRetryingVideoSave ? 'animate-spin' : ''}`} />
                          <span>{isRetryingVideoSave ? 'Menyimpan...' : 'Simpan Permanen ke Gallery'}</span>
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between bg-slate-950 p-4 rounded-xl border border-slate-800/80 text-xs">
                      <div className="space-y-1">
                        <div className="text-slate-400">Used Seed: <span className="text-pink-300 font-mono font-semibold">{currentVideoResult.seed}</span></div>
                        <div className="text-slate-400">HF Token Used: <span className="text-slate-200 font-mono">{currentVideoResult.usedTokenMasked}</span></div>
                      </div>
                      <button
                        onClick={() => downloadMedia(currentVideoResult.videoUrl, 'video', undefined, currentVideoResult.videoBlob)}
                        className="px-4 py-2 bg-pink-600 hover:bg-pink-500 text-white font-semibold rounded-lg transition flex items-center space-x-1.5 shadow active:scale-95"
                      >
                        <Download className="h-4 w-4" />
                        <span>Download MP4</span>
                      </button>
                    </div>
                  </div>
                ) : activeTab === 'upscale' && currentUpscaleResult ? (
                  <div className="w-full space-y-4">
                    {resolvedUpscaleBaselineUrl && resolvedUpscaleResultUrl ? (
                      <ImageCompareSlider
                        beforeSrc={resolvedUpscaleBaselineUrl}
                        afterSrc={resolvedUpscaleResultUrl}
                        beforeLabel="Bicubic"
                        afterLabel="Steppe"
                      />
                    ) : (
                      <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 shadow-2xl">
                        <img
                          src={resolvedUpscaleResultUrl || currentUpscaleResult.savedDataUrl || currentUpscaleResult.fullResUrl}
                          alt="Upscaled result"
                          className="w-full h-full object-contain"
                        />
                      </div>
                    )}

                    {currentUpscaleResult.status && (
                      <div className="bg-slate-950/90 border border-cyan-500/30 rounded-xl px-4 py-2.5 text-xs text-slate-300">
                        {renderMarkdownBold(currentUpscaleResult.status)}
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-slate-950 p-4 rounded-xl border border-slate-800/80 text-xs">
                      <div className="space-y-1">
                        <div className="text-slate-400">
                          Used Seed:{' '}
                          <span className="text-cyan-300 font-mono font-semibold">{currentUpscaleResult.seed}</span>
                        </div>
                        <div className="text-slate-400">
                          HF Token Used:{' '}
                          <span className="text-slate-200 font-mono">{currentUpscaleResult.usedTokenMasked}</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={async () => {
                            const src = currentUpscaleResult.savedDataUrl || currentUpscaleResult.fullResUrl;
                            if (src) {
                              setMainImage(src);
                              setActiveTab('edit');
                            }
                          }}
                          className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 rounded-lg transition flex items-center space-x-1.5"
                          title="Send to Edit"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          onClick={() => {
                            const src = currentUpscaleResult.savedDataUrl || currentUpscaleResult.fullResUrl;
                            if (src) {
                              setVidImage(src);
                              setActiveTab('video');
                            }
                          }}
                          className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-pink-300 border border-slate-700 rounded-lg transition flex items-center space-x-1.5"
                          title="Send to Video"
                        >
                          <Film className="h-3.5 w-3.5" />
                          <span>Video</span>
                        </button>
                        <button
                          onClick={() =>
                            setFullScreenMedia({
                              url: currentUpscaleResult.savedDataUrl || currentUpscaleResult.fullResUrl,
                              blob: currentUpscaleResult.fullResBlob,
                              type: 'image',
                            })
                          }
                          className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg transition"
                          title="Fullscreen View"
                        >
                          <Maximize2 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() =>
                            downloadMedia(
                              currentUpscaleResult.savedDataUrl || currentUpscaleResult.fullResUrl,
                              'image',
                              undefined,
                              currentUpscaleResult.fullResBlob
                            )
                          }
                          className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold rounded-lg transition flex items-center space-x-1.5 shadow active:scale-95"
                        >
                          <Download className="h-4 w-4" />
                          <span>Full-Res PNG</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : activeTab !== 'video' && activeTab !== 'upscale' && currentResult ? (
                  <div className="w-full space-y-4">
                    <div className="relative aspect-square sm:aspect-[4/3] rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 group shadow-2xl">
                      <img
                        src={currentResult.imageUrl}
                        alt="Generated result"
                        className="w-full h-full object-contain"
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-100 sm:opacity-0 group-hover:opacity-100 transition flex items-center justify-center space-x-2 sm:space-x-4">
                        <button
                          onClick={() => {
                            setMainImage(currentResult.imageUrl);
                            setActiveTab('edit');
                          }}
                          className="p-3 bg-slate-900/80 hover:bg-slate-900 text-indigo-400 rounded-xl backdrop-blur transition shadow-lg transform hover:scale-105"
                          title="Edit"
                        >
                          <Layers className="h-5 w-5" />
                        </button>
                        <button
                          onClick={() => {
                            setVidImage(currentResult.imageUrl);
                            setActiveTab('video');
                          }}
                          className="p-3 bg-slate-900/80 hover:bg-slate-900 text-pink-400 rounded-xl backdrop-blur transition shadow-lg transform hover:scale-105"
                          title="Generate Video"
                        >
                          <Film className="h-5 w-5" />
                        </button>
                        <button
                          onClick={() => {
                            setUpscaleInput(currentResult.imageUrl);
                            setActiveTab('upscale');
                          }}
                          className="p-3 bg-slate-900/80 hover:bg-slate-900 text-cyan-400 rounded-xl backdrop-blur transition shadow-lg transform hover:scale-105"
                          title="Upscale"
                        >
                          <ZoomIn className="h-5 w-5" />
                        </button>
                        <button
                          onClick={() => setFullScreenMedia({ url: currentResult.imageUrl, type: 'image' })}
                          className="p-3 bg-slate-900/80 hover:bg-slate-900 text-white rounded-xl backdrop-blur transition shadow-lg transform hover:scale-105"
                          title="Fullscreen View"
                        >
                          <Maximize2 className="h-5 w-5" />
                        </button>
                        <button
                          onClick={() => downloadMedia(currentResult.imageUrl, 'image')}
                          className="px-5 py-3 bg-purple-600 hover:bg-purple-500 text-white font-semibold rounded-xl shadow-lg transition transform hover:scale-105 flex items-center space-x-2 active:scale-95"
                        >
                          <Download className="h-5 w-5" />
                          <span>Download Instant</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between bg-slate-950 p-4 rounded-xl border border-slate-800/80 text-xs">
                      <div className="space-y-1">
                        <div className="text-slate-400">Used Seed: <span className="text-purple-300 font-mono font-semibold">{currentResult.seed}</span></div>
                        <div className="text-slate-400">HF Token Used: <span className="text-slate-200 font-mono">{currentResult.usedTokenMasked}</span></div>
                      </div>
                      <button
                        onClick={() => downloadMedia(currentResult.imageUrl, 'image')}
                        className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white font-semibold rounded-lg transition flex items-center space-x-1.5 active:scale-95"
                      >
                        <Download className="h-4 w-4" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-24 space-y-3">
                    <div className="h-16 w-16 rounded-2xl bg-slate-800/50 border border-slate-700/50 flex items-center justify-center mx-auto text-slate-500">
                      {activeTab === 'video' ? (
                        <Film className="h-8 w-8 text-pink-400" />
                      ) : activeTab === 'upscale' ? (
                        <ZoomIn className="h-8 w-8 text-cyan-400" />
                      ) : (
                        <ImageIcon className="h-8 w-8" />
                      )}
                    </div>
                    <h3 className="text-lg font-medium text-slate-300">
                      {activeTab === 'video'
                        ? 'Your generated video will appear here'
                        : activeTab === 'upscale'
                          ? 'Bicubic ↔ Steppe comparison preview will appear here'
                          : 'Your artwork will appear here'}
                    </h3>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      {activeTab === 'video'
                        ? 'Upload a reference image, write a motion prompt, and click Generate Video (LTX 2.3).'
                        : activeTab === 'upscale'
                          ? 'Upload an RGB or transparent RGBA image, choose 2x or 4x and a Steppe-AyVAE-2D model, then click Upscale.'
                          : 'Configure your prompt on the left, choose your settings, and click Generate.'}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </main>
      </div>
      </div>

      {/* Settings Modal (HF Tokens Management) */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col p-4 sm:p-6 shadow-2xl animate-in fade-in zoom-in duration-200 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 sm:pb-4 shrink-0">
              <div className="flex items-center space-x-2">
                <Key className="h-5 w-5 text-purple-400" />
                <h2 className="text-base sm:text-lg font-bold">Hugging Face Tokens & Gemini API</h2>
              </div>
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="text-slate-400 hover:text-slate-100 p-1 rounded-lg"
              >
                ✕
              </button>
            </div>

            <div className="overflow-y-auto flex-1 py-4 space-y-5 pr-1">
              {/* Theme Toggle (Dark / Light Mode) */}
              <div className="flex items-center justify-between gap-4 bg-slate-950 border border-slate-800 rounded-xl p-4">
                <div className="flex items-center space-x-3 min-w-0">
                  <div className={`p-2 rounded-lg shrink-0 ${isDarkMode ? 'bg-purple-500/15 text-purple-400' : 'bg-amber-500/15 text-amber-400'}`}>
                    {isDarkMode ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-100">Dark Mode</div>
                    <p className="text-xs text-slate-400">
                      {isDarkMode
                        ? 'Tema gelap aktif. Matikan untuk beralih ke Light Mode.'
                        : 'Light Mode aktif. Nyalakan untuk kembali ke tema gelap.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isDarkMode}
                  aria-label="Toggle Dark Mode"
                  onClick={() => setIsDarkMode((prev) => !prev)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                    isDarkMode
                      ? 'bg-purple-600 border-purple-500'
                      : 'bg-slate-700 border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      isDarkMode ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div>
                <label className="text-sm font-medium text-slate-200 block mb-1">
                  Paste Hugging Face Tokens (One per line / Press Enter)
                </label>
                <p className="text-xs text-slate-400 mb-2">
                  Tokens are automatically rotated (cycled) if a quota or rate limit is reached, ensuring uninterrupted workflows across Qwen & LTX spaces.
                </p>
                <textarea
                  rows={4}
                  value={tokenInputText}
                  onChange={handleTokenTextChange}
                  placeholder="hf_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx&#10;hf_yyyyyyyyyyyyyyyyyyyyyyyyyyyyyy"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-sm font-mono text-slate-100 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition resize-none"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    Configured Tokens ({tokenStatuses.length})
                  </span>
                  <button
                    onClick={testAllTokens}
                    disabled={testingAll || tokenStatuses.length === 0}
                    className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${testingAll ? 'animate-spin' : ''}`} />
                    <span>Test All Validity</span>
                  </button>
                </div>

                <div className="max-h-40 sm:max-h-48 overflow-y-auto space-y-2 pr-1">
                  {tokenStatuses.length === 0 ? (
                    <div className="text-center py-6 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-500">
                      No tokens added yet. Paste tokens above (optional).
                    </div>
                  ) : (
                    tokenStatuses.map((item, idx) => {
                      const masked = item.token.length > 10 ? `${item.token.substring(0, 6)}...${item.token.slice(-4)}` : '••••••••';
                      return (
                        <div key={idx} className="flex items-center justify-between bg-slate-950 px-4 py-2.5 rounded-xl border border-slate-800 text-xs">
                          <div className="flex items-center space-x-3">
                            <span className="font-mono text-slate-300">#{idx + 1} {masked}</span>
                            {item.status === 'valid' && (
                              <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-400 rounded-full border border-emerald-500/30 flex items-center space-x-1 font-medium">
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Active & Valid</span>
                              </span>
                            )}
                            {item.status === 'invalid' && (
                              <span className="px-2 py-0.5 bg-red-500/20 text-red-400 rounded-full border border-red-500/30 flex items-center space-x-1 font-medium" title={item.error}>
                                <XCircle className="h-3 w-3" />
                                <span>Invalid / Error</span>
                              </span>
                            )}
                            {item.status === 'untested' && (
                              <span className="px-2 py-0.5 bg-slate-800 text-slate-400 rounded-full border border-slate-700">
                                Untested
                              </span>
                            )}
                          </div>
                          <button
                            onClick={() => testToken(idx)}
                            disabled={testingTokenIdx === idx}
                            className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg font-medium transition flex items-center space-x-1"
                          >
                            {testingTokenIdx === idx ? <RefreshCw className="h-3 w-3 animate-spin" /> : <span>Test</span>}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="border-t border-slate-800 pt-4 space-y-4">
                <div>
                  <label className="text-sm font-medium text-slate-200 block mb-1">
                    Gemini Model (Prompt Enhance)
                  </label>
                  <p className="text-xs text-slate-400 mb-2">
                    Select the Gemini model used for AI Prompt Enhancement across Generate, Edit, and Video tabs.
                  </p>
                  <select
                    value={isCustomGeminiModel ? '__custom__' : (GEMINI_MODEL_OPTIONS.some(opt => opt.id === geminiModel) ? geminiModel : '__custom__')}
                    onChange={handleGeminiModelSelectChange}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-purple-500 transition"
                  >
                    {GEMINI_MODEL_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label} ({opt.id})
                      </option>
                    ))}
                    <option value="__custom__">Custom Model ID (Ketik Manual)...</option>
                  </select>
                  {isCustomGeminiModel ? (
                    <input
                      type="text"
                      value={geminiModel}
                      onChange={handleCustomGeminiModelChange}
                      placeholder="Contoh: gemini-3.5-flash-lite"
                      className="mt-2 w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm font-mono text-slate-100 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition"
                    />
                  ) : (
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      {GEMINI_MODEL_OPTIONS.find(opt => opt.id === geminiModel)?.description || `Active model: ${geminiModel}`}
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-sm font-medium text-slate-200 block">
                      Gemini API Keys (One per line / Press Enter)
                    </label>
                    <button
                      type="button"
                      onClick={testGeminiKeys}
                      disabled={testingGemini}
                      className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition shrink-0"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${testingGemini ? 'animate-spin' : ''}`} />
                      <span>{testingGemini ? 'Testing...' : 'Test Gemini Keys'}</span>
                    </button>
                  </div>
                  <p className="text-xs text-slate-400 mb-2">
                    Used for AI Prompt Enhancement. Keys are automatically rotated (cycled) if rate limits or quota errors occur.
                  </p>
                  <textarea
                    rows={3}
                    value={geminiKeyInputText}
                    onChange={handleGeminiKeyTextChange}
                    placeholder="AIzaSy...&#10;AIzaSy..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-sm font-mono text-slate-100 placeholder-slate-600 focus:outline-none focus:border-purple-500 transition resize-none"
                  />
                  {geminiTestResult && (
                    <div
                      className={`mt-2 px-3 py-2 rounded-xl border text-xs flex items-start space-x-2 ${
                        geminiTestResult.valid
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                          : 'bg-red-500/10 border-red-500/30 text-red-300'
                      }`}
                    >
                      {geminiTestResult.valid ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      )}
                      <span className="break-words">{geminiTestResult.message}</span>
                    </div>
                  )}
                </div>
              </div>

              <DatabaseBackupSection
                historyCount={history.length}
                onRestoreComplete={handleRestoreComplete}
                onResetComplete={handleResetComplete}
              />
            </div>

            <div className="flex justify-end pt-3 sm:pt-4 border-t border-slate-800 shrink-0">
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="px-5 py-2.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-sm font-semibold transition w-full sm:w-auto"
              >
                Save & Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Screen Media Modal with Pan & Zoom (Mouse Wheel, Pinch, Drag) */}
      <ImageViewerModal
        media={fullScreenMedia}
        items={galleryViewerIndex !== null ? galleryViewerItems : undefined}
        currentIndex={galleryViewerIndex ?? undefined}
        onNavigate={(nextIdx) => setGalleryViewerIndex(nextIdx)}
        onClose={() => {
          setFullScreenMedia(null);
          setGalleryViewerIndex(null);
        }}
        onDownload={downloadMedia}
      />

      {/* Mobile Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-slate-900/95 backdrop-blur-lg border-t border-slate-800 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] flex items-center justify-around shadow-2xl transform translate-z-0">
        <button
          onClick={() => setActiveTab('generate')}
          className={`flex flex-col items-center space-y-1 py-1 px-3 rounded-xl transition ${
            activeTab === 'generate' ? 'text-purple-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sparkles className="h-5 w-5" />
          <span className="text-[10px]">Generate</span>
        </button>
        <button
          onClick={() => setActiveTab('edit')}
          className={`flex flex-col items-center space-y-1 py-1 px-3 rounded-xl transition ${
            activeTab === 'edit' ? 'text-purple-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Layers className="h-5 w-5" />
          <span className="text-[10px]">Edit</span>
        </button>
        <button
          onClick={() => setActiveTab('video')}
          className={`flex flex-col items-center space-y-1 py-1 px-2.5 rounded-xl transition ${
            activeTab === 'video' ? 'text-pink-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Film className="h-5 w-5" />
          <span className="text-[10px]">Video</span>
        </button>
        <button
          onClick={() => setActiveTab('upscale')}
          className={`flex flex-col items-center space-y-1 py-1 px-2 rounded-xl transition ${
            activeTab === 'upscale' ? 'text-cyan-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <ZoomIn className="h-5 w-5" />
          <span className="text-[10px]">Upscale</span>
        </button>
        <button
          onClick={() => setActiveTab('universal')}
          className={`flex flex-col items-center space-y-1 py-1 px-2 rounded-xl transition ${
            activeTab === 'universal' ? 'text-amber-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Compass className="h-5 w-5" />
          <span className="text-[10px]">Space</span>
        </button>
        <button
          onClick={() => setActiveTab('gallery')}
          className={`flex flex-col items-center space-y-1 py-1 px-3 rounded-xl transition relative ${
            activeTab === 'gallery' ? 'text-purple-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <History className="h-5 w-5" />
          <span className="text-[10px]">Gallery</span>
          {history.length > 0 && (
            <span className="absolute top-0 right-2 px-1.5 py-0.5 bg-purple-600 text-white text-[9px] font-bold rounded-full">
              {history.length}
            </span>
          )}
        </button>
      </nav>
    </div>
  );
}
