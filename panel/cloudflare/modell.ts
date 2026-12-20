// Taligenkänningens filer via panelens egen server. Vissa nät och iPad-filter släpper inte fram
// huggingface.co eller cdn.jsdelivr.net, så iPaden hämtar i stället härifrån (samma adress som panelen).
// Bara KB:s Whisper-modeller och onnxruntime-web, bara läsning.
//
//   /hf/KBLab/kb-whisper-{tiny,base}/resolve/main/<fil>  → huggingface.co
//   /ort/onnxruntime-web@<version>/dist/<fil>           → cdn.jsdelivr.net/npm

const HF = /^\/hf\/(KBLab\/kb-whisper-(?:tiny|base)\/resolve\/[\w.-]+\/[\w./-]+)$/;
const ORT = /^\/ort\/(onnxruntime-web@[\w.-]+\/dist\/ort-[\w.-]+\.(?:mjs|wasm))$/;
const BEHALL = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];

export async function modell(req: Request, path: string): Promise<Response | null> {
  const hf = HF.exec(path);
  const ort = hf ? null : ORT.exec(path);
  if (!hf && !ort) return null;
  if (path.includes('..')) return new Response('Finns inte.', { status: 404 });
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Bara läsning.', { status: 405 });
  const url = hf ? `https://huggingface.co/${hf[1]}` : `https://cdn.jsdelivr.net/npm/${ort![1]}`;
  const h = new Headers();
  const range = req.headers.get('range');
  if (range) h.set('range', range);
  const up = await fetch(url, { method: req.method, headers: h, redirect: 'follow' });
  const ut = new Headers({ 'cache-control': 'public, max-age=86400' });
  for (const k of BEHALL) {
    const v = up.headers.get(k);
    if (v) ut.set(k, v);
  }
  return new Response(up.body, { status: up.status, headers: ut });
}
