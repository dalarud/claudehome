// Taligenkänningen i en egen tråd, så att panelen inte hackar medan den lyssnar.
// KB:s svenska Whisper-modell (KBLab/kb-whisper) körs här i iPaden; ljudet lämnar aldrig den.

import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

env.allowLocalModels = false;
// Hämta modellen och onnxruntime via panelens egen server (se cloudflare/modell.ts): vissa nät och
// iPad-filter stoppar huggingface.co och jsDelivr. I fristående läge utan server: direkt som förut.
const egen = /^https?:/.test(self.location.origin) && !/localhost:5173/.test(self.location.origin);
if (egen) {
  env.remoteHost = `${self.location.origin}/hf/`;
  const w = env.backends.onnx.wasm as { wasmPaths?: unknown } | undefined;
  if (w && w.wasmPaths && typeof w.wasmPaths === 'object') {
    const p = w.wasmPaths as Record<string, string>;
    for (const k of Object.keys(p)) p[k] = p[k].replace('https://cdn.jsdelivr.net/npm/', `${self.location.origin}/ort/`);
  }
}

const logg = (text: string) => postMessage({ typ: 'logg', text });

// Nätfel på iPaden ("Load failed") säger inte vilken fil det gällde: logga adressen och försök igen.
const egenFetch = self.fetch.bind(self);
self.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  for (let forsok = 1; ; forsok++) {
    try {
      const r = await egenFetch(input, init);
      if (!r.ok) logg(`HTTP ${r.status} ${url}`);
      return r;
    } catch (e) {
      logg(`hämtning ${forsok} misslyckades: ${e instanceof Error ? e.message : e} · ${url}`);
      if (forsok >= 3) throw new Error(`${e instanceof Error ? e.message : e} (${url.replace(/^https?:\/\//, '').slice(0, 90)})`);
      await new Promise((r) => setTimeout(r, 1500 * forsok));
    }
  }
};

type In = { typ: 'ladda'; modell: string; gpu?: boolean } | { typ: 'tolka'; id: number; ljud: Float32Array };

// Biblioteket frågar först efter filstorleken med "Range: bytes=0-0". I Safari före iPadOS 17 kräver
// det en förfrågan i förväg (CORS), och då vägrar Safari följa Hugging Face-omdirigeringen ("Load failed").
// Utan Range blir det en vanlig hämtning som Safari följer; biblioteket avbryter den direkt efter rubrikerna.
env.fetch = async (input: string | URL, init?: RequestInit) => {
  const h = new Headers(init?.headers);
  if (!h.has('Range')) return self.fetch(input, init);
  try {
    return await egenFetch(input, init);
  } catch (e) {
    h.delete('Range');
    logg(`utan Range: ${String(input).replace(/^https?:\/\//, '').slice(0, 80)} (${e instanceof Error ? e.message : e})`);
    return self.fetch(input, { ...init, headers: h });
  }
};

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

async function ladda(modell: string, gpu = true): Promise<void> {
  const filer = new Map<string, { laddat: number; total: number }>();
  const progress_callback = (p: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status !== 'progress' || !p.file) return;
    filer.set(p.file, { laddat: p.loaded ?? 0, total: p.total ?? 0 });
    const t = [...filer.values()].reduce((a, f) => a + f.total, 0);
    const l = [...filer.values()].reduce((a, f) => a + f.laddat, 0);
    postMessage({ typ: 'laddar', andel: t ? l / t : 0, mb: Math.round(t / 1e6) });
  };
  if (gpu && (await harGpu())) {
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
  logg(`laddar ${modell} på ${asr ? 'grafikkretsen' : 'processorn'}`);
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
      laddar ??= ladda(m.modell, m.gpu !== false);
      await laddar;
      postMessage({ typ: 'klar', enhet });
    } else if (m.typ === 'tolka') {
      if (!asr) await laddar;
      if (!asr) throw new Error('Taligenkänningen är inte laddad.');
      const t = performance.now();
      const r = (await asr!(m.ljud, { language: 'sv', task: 'transcribe' })) as { text: string };
      postMessage({ typ: 'text', id: m.id, text: r.text.trim(), ms: Math.round(performance.now() - t) });
    }
  } catch (err) {
    laddar = null;
    if (err instanceof Error && err.stack) logg(`stack: ${err.stack.split('\n').slice(0, 3).join(' | ').slice(0, 250)}`);
    postMessage({ typ: 'fel', id: (m as { id?: number }).id, fel: err instanceof Error ? err.message : String(err) });
  }
};
