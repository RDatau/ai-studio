import { Client, handle_file } from '@gradio/client';
import { resolveHFSpaceTargets, resolveGradioFileUrl } from '../utils/hfSpaceUrl';
import { fetchUrlToBlob } from './huggingFaceService';

export const DEFAULT_STEPPE_SPACE_URL = 'https://huggingface.co/spaces/TensorForger/Steppe';
export const STEPPE_MAX_SEED = 2147483647; // 2^31 - 1

export const STEPPE_SCALES = ['2x', '4x (2x → 2x)'] as const;
export type SteppeScale = (typeof STEPPE_SCALES)[number];

export const STEPPE_MODELS = [
  '500M · One step',
  '500M · Six steps',
  '100M · One step',
  '20M · One step',
] as const;
export type SteppeModel = (typeof STEPPE_MODELS)[number];

export const STEPPE_DECODERS = ['High', 'Medium', 'Low'] as const;
export type SteppeDecoder = (typeof STEPPE_DECODERS)[number];

export interface SteppeUpscaleSettings {
  scale: SteppeScale;
  model: SteppeModel;
  decoder: SteppeDecoder;
  hff: number;
  secondHff: number;
  guidance: number;
  noiseScale: number;
  seed: number;
  randomizeSeed: boolean;
}

export const DEFAULT_STEPPE_SETTINGS: SteppeUpscaleSettings = {
  scale: '2x',
  model: '500M · One step',
  decoder: 'High',
  hff: 0.8,
  secondHff: 0.62,
  guidance: 1.0,
  noiseScale: 1.0,
  seed: 200,
  randomizeSeed: true,
};

export interface SteppeUpscaleParams {
  image: string | File | Blob;
  settings: SteppeUpscaleSettings;
  spaceUrl?: string;
  tokens: string[];
  lastWorkingIndex?: number;
  onStatusUpdate?: (status: string) => void;
}

export interface SteppeUpscaleResult {
  baselinePreviewUrl?: string;
  baselinePreviewBlob?: Blob;
  resultPreviewUrl?: string;
  resultPreviewBlob?: Blob;
  fullResUrl: string;
  fullResBlob?: Blob;
  seed: number;
  status: string;
  usedIndex: number;
  usedToken?: string;
}

export async function upscaleImageClientSide(
  params: SteppeUpscaleParams
): Promise<SteppeUpscaleResult> {
  const {
    image,
    settings,
    spaceUrl = DEFAULT_STEPPE_SPACE_URL,
    tokens = [''],
    lastWorkingIndex = 0,
    onStatusUpdate,
  } = params;

  if (!image) {
    throw new Error('Silakan unggah gambar terlebih dahulu untuk melakukan upscale.');
  }

  const tokenList = Array.isArray(tokens) && tokens.length > 0 ? tokens : [''];
  const startIndex = (Number(lastWorkingIndex) || 0) % tokenList.length;

  onStatusUpdate?.('Mempersiapkan gambar input (RGB / RGBA)...');
  const imageBlob: Blob = image instanceof Blob ? image : await fetch(image).then((r) => r.blob());

  const clampedSeed = Math.min(
    STEPPE_MAX_SEED,
    Math.max(0, Math.round(Number(settings.seed) || 0))
  );

  let lastError: any = null;

  for (let attempt = 0; attempt < tokenList.length; attempt++) {
    const i = (startIndex + attempt) % tokenList.length;
    const token = tokenList[i];

    try {
      const resolvedTarget = resolveHFSpaceTargets(spaceUrl, DEFAULT_STEPPE_SPACE_URL);
      onStatusUpdate?.(`Menghubungkan ke Space ${resolvedTarget.displayLabel} (Token #${i + 1})...`);

      const clientOptions: any = {
        timeout: 300000,
      };
      if (token && token.trim()) {
        clientOptions.hf_token = token.trim();
      }

      const client = await Client.connect(resolvedTarget.connectTarget, clientOptions);
      onStatusUpdate?.(
        `Terhubung ke ${resolvedTarget.displayLabel}! Menjalankan Steppe 2.0 (${settings.scale} · ${settings.model})...`
      );

      const response = await client.predict('/upscale', {
        image: handle_file(imageBlob),
        scale: settings.scale,
        hff: Number(settings.hff),
        guidance: Number(settings.guidance),
        seed: clampedSeed,
        randomize_seed: Boolean(settings.randomizeSeed),
        noise_scale: Number(settings.noiseScale),
        model: settings.model,
        decoder: settings.decoder,
        second_hff: Number(settings.secondHff),
      });

      const outputData = response.data as any[];
      if (!outputData || outputData.length === 0) {
        throw new Error('Space tidak mengembalikan hasil upscale.');
      }

      const comparisonTuple = Array.isArray(outputData[0]) ? outputData[0] : [];
      const rawBaselineUrl = comparisonTuple[0]?.url || comparisonTuple[0]?.path;
      const rawResultPreviewUrl = comparisonTuple[1]?.url || comparisonTuple[1]?.path;

      const fileObj = outputData[1];
      const rawFullResUrl = fileObj?.url || fileObj?.path || rawResultPreviewUrl;
      if (!rawFullResUrl) {
        throw new Error('URL file PNG hasil upscale tidak ditemukan dalam respons Space.');
      }

      const fullResUrl = resolveGradioFileUrl(rawFullResUrl, client, resolvedTarget.spaceHost);
      const baselinePreviewUrl = rawBaselineUrl
        ? resolveGradioFileUrl(rawBaselineUrl, client, resolvedTarget.spaceHost)
        : undefined;
      const resultPreviewUrl = rawResultPreviewUrl
        ? resolveGradioFileUrl(rawResultPreviewUrl, client, resolvedTarget.spaceHost)
        : undefined;

      const usedSeed =
        typeof outputData[2] === 'number' && Number.isFinite(outputData[2])
          ? outputData[2]
          : clampedSeed;
      const status = typeof outputData[3] === 'string' ? outputData[3] : '';

      onStatusUpdate?.('Mengunduh PNG resolusi penuh...');
      let fullResBlob: Blob | undefined;
      try {
        fullResBlob = await fetchUrlToBlob(fullResUrl, token);
      } catch (err) {
        console.warn('Gagal mengunduh blob PNG penuh, menggunakan URL:', err);
      }

      let baselinePreviewBlob: Blob | undefined;
      let resultPreviewBlob: Blob | undefined;
      await Promise.all([
        baselinePreviewUrl
          ? fetchUrlToBlob(baselinePreviewUrl, token)
              .then((b) => {
                baselinePreviewBlob = b;
              })
              .catch(() => {})
          : Promise.resolve(),
        resultPreviewUrl
          ? fetchUrlToBlob(resultPreviewUrl, token)
              .then((b) => {
                resultPreviewBlob = b;
              })
              .catch(() => {})
          : Promise.resolve(),
      ]);

      onStatusUpdate?.('Upscale selesai!');
      return {
        baselinePreviewUrl,
        baselinePreviewBlob,
        resultPreviewUrl,
        resultPreviewBlob,
        fullResUrl,
        fullResBlob,
        seed: usedSeed,
        status,
        usedIndex: i,
        usedToken: token,
      };
    } catch (e: any) {
      console.warn(`Token Steppe Upscale #${i + 1} gagal:`, e?.message || e);
      lastError = e;
      continue;
    }
  }

  throw new Error(
    lastError?.message || 'Semua token Hugging Face gagal digunakan untuk Steppe Upscale.'
  );
}
