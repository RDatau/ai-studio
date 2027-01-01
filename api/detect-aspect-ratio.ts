import type { VercelRequest, VercelResponse } from '@vercel/node';
import { detectAspectRatioIntent } from '../src/services/geminiClientService.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');
  try {
    const { prompt, keys, model, lastWorkingIndex, currentWidth, currentHeight } = req.body;
    const result = await detectAspectRatioIntent(
      prompt,
      keys,
      model,
      lastWorkingIndex,
      currentWidth,
      currentHeight
    );
    return res.json(result);
  } catch (err: any) {
    console.error('Aspect ratio intent detection error details:', err.message, err.stack);
    return res.status(500).json({
      success: false,
      shouldChange: false,
      ratioWidth: null,
      ratioHeight: null,
      ratioLabel: null,
      reason: err.message || 'Aspect ratio intent detection failed',
      error: err.message || 'Aspect ratio intent detection failed',
    });
  }
}
