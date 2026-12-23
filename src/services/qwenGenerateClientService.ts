import { Client } from '@gradio/client';
import { resolveHFSpaceTargets, resolveGradioFileUrl } from '../utils/hfSpaceUrl';

export const DEFAULT_QWEN_GEN_SPACE_URL = 'https://huggingface.co/spaces/rdata92/qwen-image-21-uncensored';

export interface QwenGenerateParams {
  prompt: string;
  size?: string;
  steps?: number;
  seed?: number;
  randomize_seed?: boolean;
  lora_scale?: number;
  spaceUrl?: string;
  tokens: string[];
  lastWorkingIndex?: number;
  onStatusUpdate?: (status: string) => void;
}

export async function generateQwenImageClientSide(params: QwenGenerateParams): Promise<{ imageUrl: string; usedIndex: number }> {
  const {
    prompt,
    size = "1024x1024 (1:1)",
    steps = 28,
    seed = 0,
    randomize_seed = true,
    lora_scale = 1.0,
    spaceUrl = DEFAULT_QWEN_GEN_SPACE_URL,
    tokens = [''],
    lastWorkingIndex = 0,
    onStatusUpdate
  } = params;

  const tokenList = Array.isArray(tokens) && tokens.length > 0 ? tokens : [''];
  const startIndex = (Number(lastWorkingIndex) || 0) % tokenList.length;

  let lastError: any = null;

  for (let attempt = 0; attempt < tokenList.length; attempt++) {
    const i = (startIndex + attempt) % tokenList.length;
    const token = tokenList[i];
    
    try {
      const resolvedTarget = resolveHFSpaceTargets(spaceUrl, DEFAULT_QWEN_GEN_SPACE_URL);
      onStatusUpdate?.(`Menghubungkan ke Space ${resolvedTarget.displayLabel} (Token #${i + 1})...`);
      
      const clientOptions: any = {
        timeout: 300000,
      };
      if (token && token.trim()) {
        clientOptions.hf_token = token.trim();
      }

      const client = await Client.connect(resolvedTarget.connectTarget, clientOptions);
      onStatusUpdate?.(`Terhubung ke ${resolvedTarget.displayLabel}! Mengirim tugas generate gambar...`);

      const response = await client.predict('/generate', {
        prompt,
        size,
        steps: steps,
        seed,
        randomize_seed,
        lora_scale
      });

      const outputData = response.data as any[];
      if (!outputData || outputData.length === 0) {
        throw new Error("Space tidak mengembalikan data gambar.");
      }

      let imageUrl = outputData[0]?.url || outputData[0]?.path;
      if (!imageUrl) {
        throw new Error("URL gambar tidak ditemukan dalam respons Space.");
      }

      imageUrl = resolveGradioFileUrl(imageUrl, client, resolvedTarget.spaceHost);

      onStatusUpdate?.("Gambar berhasil dirender!");
      return { imageUrl, usedIndex: i };

    } catch (e: any) {
      console.warn(`Token Qwen Generate #${i + 1} gagal:`, e.message || e);
      lastError = e;
      continue;
    }
  }

  throw new Error(lastError?.message || "Semua token Hugging Face gagal digunakan untuk Qwen Generate.");
}
