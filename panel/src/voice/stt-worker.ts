// Taligenkänningen i en egen tråd, så att panelen inte hackar medan den lyssnar.
// KB:s svenska Whisper-modell (KBLab/kb-whisper) körs här i iPaden; ljudet lämnar aldrig den.

import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

env.allowLocalModels = false;

type In = { typ: 'ladda'; modell: string } | { typ: 'tolka'; id: number; ljud: Float32Array };

let asr: AutomaticSpeechRecognitionPipeline | null = null;
let laddar: Promise<void> | null = null;

/** Grafikkretsen (WebGPU) om den finns: många gånger snabbare än processorn i en webbsida utan trådar. */
async function harGpu(): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return !!(gpu && (await gpu.requestAdapter()));
  } catch {
    return false;
  }
}

let enhet: 'webgpu' | 'wasm' = 'wasm';

async function ladda(modell: string): Promise<void> {
  const filer = new Map<string, { laddat: number; total: number }>();
  const progress_callback = (p: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status !== 'progress' || !p.file) return;
    filer.set(p.file, { laddat: p.loaded ?? 0, total: p.total ?? 0 });
    const t = [...filer.values()].reduce((a, f) => a + f.total, 0);
    const l = [...filer.values()].reduce((a, f) => a + f.laddat, 0);
    postMessage({ typ: 'laddar', andel: t ? l / t : 0, mb: Math.round(t / 1e6) });
  };
  if (await harGpu()) {
    try {
      asr = (await pipeline('automatic-speech-recognition', modell, {
        dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
        device: 'webgpu',
        progress_callback,
      })) as AutomaticSpeechRecognitionPipeline;
      enhet = 'webgpu';
    } catch {
      asr = null;
      filer.clear();
    }
  }
  asr ??= (await pipeline('automatic-speech-recognition', modell, {
    dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' },
    device: 'wasm',
    progress_callback,
  })) as AutomaticSpeechRecognitionPipeline;
  // Värm upp, så att första riktiga frågan går fort.
  await asr(new Float32Array(16000), { language: 'sv', task: 'transcribe' });
}

self.onmessage = async (e: MessageEvent<In>) => {
  const m = e.data;
  try {
    if (m.typ === 'ladda') {
      laddar ??= ladda(m.modell);
      await laddar;
      postMessage({ typ: 'klar', enhet });
    } else if (m.typ === 'tolka') {
      if (!asr) await laddar;
      const t = performance.now();
      const r = (await asr!(m.ljud, { language: 'sv', task: 'transcribe' })) as { text: string };
      postMessage({ typ: 'text', id: m.id, text: r.text.trim(), ms: Math.round(performance.now() - t) });
    }
  } catch (err) {
    laddar = null;
    postMessage({ typ: 'fel', id: (m as { id?: number }).id, fel: err instanceof Error ? err.message : String(err) });
  }
};
