import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Trash2,
  RefreshCw,
  Sliders,
  ZoomIn,
  RotateCcw,
} from 'lucide-react';
import { HFSpaceUrlInput } from './HFSpaceUrlInput';
import {
  DEFAULT_STEPPE_SPACE_URL,
  DEFAULT_STEPPE_SETTINGS,
  STEPPE_SCALES,
  STEPPE_MODELS,
  STEPPE_DECODERS,
  STEPPE_MAX_SEED,
  SteppeUpscaleSettings,
  SteppeModel,
} from '../services/steppeUpscaleClientService';

interface SteppeUpscaleControlsProps {
  spaceUrl: string;
  onSpaceUrlChange: (url: string) => void;
  imageSrc: string | null;
  onImageFileSelect: (file: File) => void;
  onImageClear: () => void;
  settings: SteppeUpscaleSettings;
  onSettingsChange: React.Dispatch<React.SetStateAction<SteppeUpscaleSettings>>;
  onUpscale: () => void;
  isLoading: boolean;
}

export const SteppeUpscaleControls: React.FC<SteppeUpscaleControlsProps> = ({
  spaceUrl,
  onSpaceUrlChange,
  imageSrc,
  onImageFileSelect,
  onImageClear,
  settings,
  onSettingsChange,
  onUpscale,
  isLoading,
}) => {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    if (!imageSrc) {
      setDimensions(null);
      return;
    }
    const img = new Image();
    img.onload = () => setDimensions({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => setDimensions(null);
    img.src = imageSrc;
  }, [imageSrc]);

  const update = <K extends keyof SteppeUpscaleSettings>(
    key: K,
    value: SteppeUpscaleSettings[K]
  ) => {
    onSettingsChange((prev) => ({ ...prev, [key]: value }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImageFileSelect(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      onImageFileSelect(file);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl">
      {/* Backup / Replacement HF Space Link */}
      <HFSpaceUrlInput
        id="steppe-upscale-space-url"
        value={spaceUrl}
        defaultUrl={DEFAULT_STEPPE_SPACE_URL}
        onChange={onSpaceUrlChange}
        helperSuffix="semua parameter upscale, model, decoder, HFF, guidance, noise, dan seed tetap dikirim sama."
        accent="cyan"
        historyKey="steppe_upscale_space_url_history"
      />

      {/* Input · RGB or RGBA */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-sm font-semibold text-slate-200">Input · RGB or RGBA</label>
          {dimensions && (
            <span className="text-[11px] font-mono text-cyan-300 bg-slate-950 border border-slate-800 px-2 py-0.5 rounded-md">
              {dimensions.width} × {dimensions.height} px
            </span>
          )}
        </div>
        {imageSrc ? (
          <div
            className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-800 group"
            style={{
              backgroundImage:
                'linear-gradient(45deg, rgba(56,56,64,0.4) 25%, transparent 25%), linear-gradient(-45deg, rgba(56,56,64,0.4) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(56,56,64,0.4) 75%), linear-gradient(-45deg, transparent 75%, rgba(56,56,64,0.4) 75%)',
              backgroundSize: '20px 20px',
              backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0',
            }}
          >
            <img
              src={imageSrc}
              alt="Upscale input"
              className="w-full h-full object-contain"
            />
            <button
              type="button"
              onClick={onImageClear}
              className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-lg opacity-80 hover:opacity-100 transition"
              title="Hapus gambar"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center cursor-pointer transition ${
              isDragging
                ? 'border-cyan-400 bg-cyan-500/10'
                : 'border-slate-700 hover:border-cyan-500 bg-slate-950/50'
            }`}
          >
            <ZoomIn className="h-8 w-8 text-cyan-400 mb-2" />
            <span className="text-sm text-slate-300 font-medium">Upload or Drop image</span>
            <span className="text-xs text-slate-500 mt-1">
              Supports RGB photos, illustrations & transparent RGBA PNG
            </span>
            <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
          </label>
        )}
      </div>

      {/* Upscale Factor Radio */}
      <div>
        <label className="text-xs font-semibold text-slate-300 mb-2 block">Upscale</label>
        <div className="grid grid-cols-2 gap-2.5">
          {STEPPE_SCALES.map((factor) => {
            const active = settings.scale === factor;
            return (
              <button
                key={factor}
                type="button"
                onClick={() => update('scale', factor)}
                className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition flex items-center justify-center space-x-2 ${
                  active
                    ? 'bg-cyan-600/20 border-cyan-500 text-cyan-200 shadow-sm shadow-cyan-500/20'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full border ${
                    active ? 'border-cyan-300 bg-cyan-400' : 'border-slate-600'
                  }`}
                />
                <span>{factor}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Steppe-AyVAE-2D Model Dropdown */}
      <div>
        <label htmlFor="steppe-model-select" className="text-xs font-semibold text-slate-300 mb-1.5 block">
          Steppe-AyVAE-2D
        </label>
        <select
          id="steppe-model-select"
          value={settings.model}
          onChange={(e) => update('model', e.target.value as SteppeModel)}
          className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-200 focus:outline-none focus:border-cyan-500 transition"
        >
          {STEPPE_MODELS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {/* Collapsible Settings Accordion */}
      <div className="bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setIsSettingsOpen((prev) => !prev)}
          className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition"
        >
          <div className="flex items-center space-x-2">
            <Sliders className="h-4 w-4 text-cyan-400" />
            <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">Settings</span>
          </div>
          {isSettingsOpen ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {isSettingsOpen && (
          <div className="px-4 pb-4 pt-3 space-y-4 border-t border-slate-800/80">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => onSettingsChange({ ...DEFAULT_STEPPE_SETTINGS, scale: settings.scale, model: settings.model })}
                className="text-[11px] text-slate-400 hover:text-cyan-300 flex items-center space-x-1 transition"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset Settings</span>
              </button>
            </div>

            {/* AyVAE decoder Radio */}
            <div>
              <label className="text-xs font-semibold text-slate-300 mb-2 block">AyVAE decoder</label>
              <div className="grid grid-cols-3 gap-2">
                {STEPPE_DECODERS.map((dec) => {
                  const active = settings.decoder === dec;
                  return (
                    <button
                      key={dec}
                      type="button"
                      onClick={() => update('decoder', dec)}
                      className={`py-2 px-2.5 rounded-lg border text-xs font-semibold transition ${
                        active
                          ? 'bg-cyan-600/20 border-cyan-500 text-cyan-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      {dec}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Detail · HFF */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-300">Detail · HFF</label>
                <span className="text-xs font-mono text-cyan-300">{settings.hff.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.01}
                value={settings.hff}
                onChange={(e) => update('hff', Number(e.target.value))}
                className="w-full accent-cyan-500 cursor-pointer"
              />
              <p className="text-[11px] text-slate-500 mt-0.5">Below zero lets the model decide.</p>
            </div>

            {/* Second pass HFF · 4× only */}
            <div className={settings.scale === '2x' ? 'opacity-60' : ''}>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-300">Second pass HFF · 4× only</label>
                <span className="text-xs font-mono text-cyan-300">{settings.secondHff.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.01}
                value={settings.secondHff}
                onChange={(e) => update('secondHff', Number(e.target.value))}
                className="w-full accent-cyan-500 cursor-pointer"
              />
            </div>

            {/* Guidance */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-300">Guidance</label>
                <span className="text-xs font-mono text-cyan-300">{settings.guidance.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={1}
                max={3}
                step={0.1}
                value={settings.guidance}
                onChange={(e) => update('guidance', Number(e.target.value))}
                className="w-full accent-cyan-500 cursor-pointer"
              />
              <p className="text-[11px] text-slate-500 mt-0.5">Higher values emphasize the requested detail.</p>
            </div>

            {/* Noise scale */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-300">Noise scale</label>
                <span className="text-xs font-mono text-cyan-300">{settings.noiseScale.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={settings.noiseScale}
                onChange={(e) => update('noiseScale', Number(e.target.value))}
                className="w-full accent-cyan-500 cursor-pointer"
              />
            </div>

            {/* Seed & Randomize Seed */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label htmlFor="steppe-seed-input" className="text-xs font-semibold text-slate-300 mb-1.5 block">
                  Seed
                </label>
                <input
                  id="steppe-seed-input"
                  type="number"
                  min={0}
                  max={STEPPE_MAX_SEED}
                  step={1}
                  disabled={settings.randomizeSeed}
                  value={settings.seed}
                  onChange={(e) => {
                    const num = Math.round(Number(e.target.value));
                    update('seed', Number.isFinite(num) ? Math.min(STEPPE_MAX_SEED, Math.max(0, num)) : 200);
                  }}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-sm text-slate-200 focus:outline-none focus:border-cyan-500 disabled:opacity-50"
                />
              </div>

              <label className="flex items-center space-x-2.5 cursor-pointer select-none sm:pt-6">
                <input
                  type="checkbox"
                  checked={settings.randomizeSeed}
                  onChange={(e) => update('randomizeSeed', e.target.checked)}
                  className="rounded border-slate-700 text-cyan-600 focus:ring-cyan-500 bg-slate-950 h-4 w-4"
                />
                <span className="text-xs font-medium text-slate-300">Randomize seed</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Primary Action */}
      <button
        type="button"
        onClick={onUpscale}
        disabled={isLoading}
        className="w-full py-4 rounded-xl bg-gradient-to-r from-cyan-600 via-teal-600 to-emerald-600 hover:opacity-90 text-white font-bold text-base shadow-xl shadow-cyan-600/25 transition flex items-center justify-center space-x-2 disabled:opacity-50"
      >
        {isLoading ? (
          <>
            <RefreshCw className="h-5 w-5 animate-spin" />
            <span>Upscaling (Steppe 2.0)...</span>
          </>
        ) : (
          <>
            <ZoomIn className="h-5 w-5" />
            <span>Upscale</span>
          </>
        )}
      </button>

      <p className="text-[11px] text-slate-500 text-center">
        Larger inputs are resized to fit 1.5 MP and 2,560 px per side.
      </p>
    </div>
  );
};
