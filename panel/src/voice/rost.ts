// "Hej Claude" på väggpanelen. Mikrofonen lyssnar hela tiden, men bara efter tal:
// röstdetektorn (tal.ts) skickar yttranden till KB:s svenska Whisper-modell som körs
// i iPaden (stt-worker.ts). Inget ljud lämnar iPaden. Först när väckningsordet hörs
// skickas texten efter det till Claude, och allt som ändrar något kräver ett ja.

import { RATE, Tal, till16k } from './tal';
import { jaNej, vackning } from './ord';
import { isIOS, vakna } from '../data/wake';
import { LJUD_EVENT, LJUD_TYST_EVENT } from '../data/radio';
import { diag } from '../data/diag';

export type RostLage = 'av' | 'laddar' | 'lyssnar' | 'hor' | 'tolkar' | 'vantar' | 'pratar' | 'fel';

export const MODELLER = {
  snabb: { id: 'KBLab/kb-whisper-tiny', namn: 'Snabb', mb: 120, not: 'Svarar fortast, hör sämre i långa meningar.' },
  noggrann: { id: 'KBLab/kb-whisper-base', namn: 'Noggrann', mb: 200, not: 'Hör bättre, tar någon sekund längre.' },
} as const;
export type RostModell = keyof typeof MODELLER;

export interface RostHandlare {
  /** Ett kommando efter "Hej Claude". */
  kommando(text: string): void;
  /** Ja eller nej när Claude väntar på svar. */
  svar(s: 'ja' | 'nej'): void;
  /** Väntar Claude på ja eller nej just nu? */
  fragar(): boolean;
}

export interface RostStatus {
  lage: RostLage;
  /** Senast hörda text (efter väckningen), för rutan. */
  hort: string;
  info: string;
  /** Andel nedladdad modell 0–1 när lage = laddar. */
  laddat: number;
  /** Det senaste som hördes, ordagrant (för felsökning). */
  senast?: string;
  /** Var taligenkänningen körs: grafikkretsen (WebGPU) eller processorn. */
  enhet?: string;
}

/** Hur länge panelen väntar på kommandot efter ett ensamt "Hej Claude". */
const VANTA_MS = 8000;
/** Hur länge ett ja eller nej utan väckningsord gäller efter en fråga. */
const SVAR_MS = 45_000;

const LADDAR = 'ch-rost-laddar';

type Igenkanning = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onspeechstart: (() => void) | null;
};
type IgenkanningKlass = new () => Igenkanning;

/** Är en textruta i fokus, även inne i vyernas shadow DOM? */
function skriver(): boolean {
  let el: Element | null = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return !!el && (/^(INPUT|TEXTAREA)$/.test(el.tagName) || (el as HTMLElement).isContentEditable);
}

/** iPadens egen taligenkänning (samma som diktering). Whisper i Safari kraschar iPaden (för lite minne). */
function appleTal(): IgenkanningKlass | null {
  if (typeof window === 'undefined' || !isIOS()) return null;
  const w = window as unknown as { SpeechRecognition?: IgenkanningKlass; webkitSpeechRecognition?: IgenkanningKlass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export class Rost {
  status: RostStatus = { lage: 'av', hort: '', info: '', laddat: 0 };
  private worker: Worker | null = null;
  private ctx: AudioContext | null = null;
  private strom: MediaStream | null = null;
  private nod: ScriptProcessorNode | null = null;
  private tal: Tal;
  private nastaId = 1;
  private upptagen = false;
  private kö: Float32Array | null = null;
  private vantarTill = 0;
  private fragadAt = 0;
  private pratarTill = 0;
  private sr: Igenkanning | null = null;
  private srText = '';
  private srTimer = 0;
  private srOmstart = 0;
  /** Någon skriver i en textruta: iPadens mikrofon lämnas till tangentbordet (annars krockar de). */
  private skrivPaus = false;
  /** Radion spelar: iPadens taligenkänning tar annars ljudet från den (och hör radion). */
  private ljudPaus = false;
  private lyssnare = new Set<(s: RostStatus) => void>();

  private modell: RostModell | null = null;
  private krascher = 0;
  private omforsok = 0;

  constructor(private h: RostHandlare) {
    this.tal = new Tal((ljud) => this.yttrande(ljud));
  }

  onStatus(fn: (s: RostStatus) => void): () => void {
    this.lyssnare.add(fn);
    fn(this.status);
    return () => this.lyssnare.delete(fn);
  }

  /** Starta (måste ske i ett tryck: mikrofonen och ljudet låses upp då). nyStart: användaren bad uttryckligen om ett nytt försök. */
  async start(modell: RostModell, nyStart = false): Promise<void> {
    if (this.ctx) return;
    const Apple = appleTal();
    if (Apple) return this.startaApple(Apple);
    // Krascher medan modellen laddas (för lite minne) syns som en markering som aldrig togs bort.
    let krascher = 0;
    try {
      krascher = nyStart ? 0 : Number(JSON.parse(localStorage.getItem(LADDAR) || 'null')?.n ?? -1) + 1;
    } catch {
      krascher = 0;
    }
    if (nyStart) localStorage.removeItem(LADDAR);
    if (krascher >= 2) {
      diag('röst avstängd', 'appen kraschade två gånger under laddningen');
      this.satt({ lage: 'fel', info: 'Taligenkänningen fick appen att krascha när den laddades, så den är pausad. Tryck på mikrofonen för att försöka igen.' });
      return;
    }
    if (krascher === 1) {
      diag('röst krasch', 'förra laddningen kraschade appen: provar den snabba modellen');
      modell = 'snabb';
    }
    this.krascher = krascher;
    diag('röst start', modell);
    this.modell = modell;
    this.omforsok = 0;
    this.satt({ lage: 'laddar', info: 'Startar mikrofonen …', laddat: 0 });
    try {
      // Låser upp talsyntesen på iPad (den kräver ett första tal i ett tryck).
      if ('speechSynthesis' in window) speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(' '), { volume: 0 }));
      this.strom = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
      await this.ctx.resume();
      // Mikrofonen byter iPadens ljudläge och kan pausa videon som håller skärmen tänd.
      window.setTimeout(vakna, 500);
      const src = this.ctx.createMediaStreamSource(this.strom);
      this.nod = this.ctx.createScriptProcessor(4096, 1, 1);
      const rate = this.ctx.sampleRate;
      this.nod.onaudioprocess = (e) => {
        const ut = e.outputBuffer.getChannelData(0);
        ut.fill(0);
        if (Date.now() < this.pratarTill) return; // lyssna inte på panelens egen röst
        this.tal.mata(till16k(e.inputBuffer.getChannelData(0), rate));
        const l = this.status.lage;
        if (this.tal.talar && (l === 'lyssnar' || l === 'vantar')) this.satt({ lage: 'hor' });
        else if (!this.tal.talar && l === 'hor') this.satt({ lage: this.vantarTill > Date.now() ? 'vantar' : 'lyssnar' });
      };
      src.connect(this.nod);
      this.nod.connect(this.ctx.destination);
    } catch (e) {
      diag('röst fel', String(e).slice(0, 120));
      this.stop();
      this.satt({ lage: 'fel', info: e instanceof Error && /denied|not allowed/i.test(e.message) ? 'Mikrofonen nekades. Tillåt mikrofonen för panelen i iPadens inställningar.' : `Mikrofonen gick inte att starta (${e instanceof Error ? e.message : e}).` });
      return;
    }
    this.worker = new Worker(new URL('./stt-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this.fran(e.data);
    this.satt({ info: `Laddar taligenkänningen (${MODELLER[modell].mb} MB första gången) …` });
    try {
      localStorage.setItem(LADDAR, JSON.stringify({ n: this.krascher, t: Date.now() }));
    } catch {
      /* fullt */
    }
    // Grafikkretsen på iPad kraschade appen (för lite grafikminne): där används processorn.
    this.worker.postMessage({ typ: 'ladda', modell: MODELLER[modell].id, gpu: !isIOS() });
  }

  private startaApple(Apple: IgenkanningKlass): void {
    diag('röst start', 'iPadens taligenkänning');
    localStorage.removeItem(LADDAR);
    try {
      if ('speechSynthesis' in window) speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(' '), { volume: 0 }));
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx(); // för pipen
      void this.ctx.resume();
    } catch {
      /* utan pip */
    }
    const sr = new Apple();
    sr.lang = 'sv-SE';
    sr.continuous = true;
    sr.interimResults = true;
    this.sr = sr;
    this.srText = '';
    sr.onspeechstart = () => {
      const l = this.status.lage;
      if (Date.now() >= this.pratarTill && (l === 'lyssnar' || l === 'vantar')) this.satt({ lage: 'hor' });
    };
    sr.onresult = (e) => {
      let t = '';
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      this.srText = t;
      clearTimeout(this.srTimer);
      if (Date.now() >= this.pratarTill) {
        // Pratar man efter ett tryck på mikrofonen: vänta tills meningen är klar, även efter 8 s.
        if (this.vantarTill > Date.now()) this.vantarTill = Date.now() + 4000;
        const l = this.status.lage;
        if (l === 'lyssnar' || l === 'vantar') this.satt({ lage: 'hor', hort: t.trim() });
      }
      // Safari säger sällan "klart": när texten stått still en stund räknas den som en mening.
      this.srTimer = window.setTimeout(() => this.appleKlar(), 1100);
    };
    sr.onerror = (e) => {
      if (e.error === 'aborted') return; // vår egen omstart efter en mening
      if (this.skrivPaus || this.ljudPaus || skriver()) return; // tangentbordet eller radion
      diag('röst fel', `iPadens taligenkänning: ${e.error}`);
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.sr = null;
        this.satt({ lage: 'fel', info: 'Taligenkänningen nekades. Tillåt Mikrofon och Taligenkänning för panelen i iPadens inställningar, och slå på Diktering under Allmänt → Tangentbord.' });
      }
    };
    sr.onend = () => {
      if (this.sr !== sr || this.skrivPaus || this.ljudPaus) return;
      // Den slutar av sig själv efter en stund: starta om direkt.
      this.srOmstart++;
      if (this.srOmstart % 100 === 0) diag('röst', `iPadens taligenkänning har startats om ${this.srOmstart} gånger`);
      window.setTimeout(() => {
        if (this.sr !== sr) return;
        try {
          sr.start();
        } catch (err) {
          diag('röst fel', `omstart: ${String(err).slice(0, 100)}`);
          this.satt({ lage: 'fel', info: 'Mikrofonen stängdes. Tryck på mikrofonen för att starta den igen.' });
        }
      }, 250);
    };
    try {
      sr.start();
    } catch (err) {
      diag('röst fel', String(err).slice(0, 120));
      this.sr = null;
      this.satt({ lage: 'fel', info: `Taligenkänningen gick inte att starta (${err instanceof Error ? err.message : err}).` });
      return;
    }
    // Tangentbordet och taligenkänningen delar mikrofonen. Medan någon skriver pausas lyssnandet,
    // så att inget hörs, ingen ruta kommer upp och tangentbordet inte fälls ned mitt i.
    window.addEventListener('focusin', () => {
      if (this.sr !== sr || this.skrivPaus || !skriver()) return;
      this.skrivPaus = true;
      clearTimeout(this.srTimer);
      this.srText = '';
      if (this.status.lage === 'hor' || this.status.lage === 'vantar') this.satt({ lage: 'lyssnar', hort: '' });
      try {
        sr.abort();
      } catch {
        /* redan stoppad */
      }
    });
    window.addEventListener(LJUD_EVENT, (e) => {
      if (this.sr !== sr) return;
      const pa = !!(e as CustomEvent<boolean>).detail;
      if (pa === this.ljudPaus) return;
      this.ljudPaus = pa;
      diag('röst', pa ? 'pausad medan radion spelar' : 'lyssnar igen efter radion');
      if (pa) {
        clearTimeout(this.srTimer);
        this.srText = '';
        this.satt({ lage: 'lyssnar', hort: '', info: 'Lyssnar inte medan radion spelar. Tryck på mikrofonen för att prata.' });
        try {
          sr.abort();
        } catch {
          /* redan stoppad */
        }
      } else {
        this.satt({ info: 'Säg ”Hej Claude” och sedan vad du vill.' });
        window.setTimeout(() => {
          if (this.sr !== sr || this.ljudPaus || this.skrivPaus) return;
          try {
            sr.start();
          } catch {
            /* startar redan */
          }
        }, 600);
      }
    });
    window.addEventListener('focusout', () => {
      window.setTimeout(() => {
        if (this.sr !== sr || !this.skrivPaus || skriver()) return;
        this.skrivPaus = false;
        try {
          sr.start();
        } catch {
          /* startar redan */
        }
      }, 400);
    });
    window.setTimeout(vakna, 500);
    this.satt({ lage: 'lyssnar', info: 'Säg ”Hej Claude” och sedan vad du vill.', laddat: 1, enhet: 'iPadens taligenkänning' });
    diag('röst klar', 'iPadens taligenkänning');
  }

  private appleKlar(): void {
    const t = this.srText.trim();
    this.srText = '';
    // Börja om, så att nästa mening inte hänger ihop med den här.
    try {
      this.sr?.abort();
    } catch {
      /* startas om i onend */
    }
    if (this.status.lage === 'hor') this.satt({ lage: this.vantarTill > Date.now() ? 'vantar' : 'lyssnar' });
    diag('hört', `${t.slice(0, 80)}${Date.now() < this.pratarTill ? ' (under uppläsning)' : ''} · ${this.status.lage}`);
    if (!t || Date.now() < this.pratarTill) return;
    this.satt({ senast: t });
    this.hantera(t);
  }

  stop(): void {
    if (this.sr) {
      const sr = this.sr;
      this.sr = null;
      clearTimeout(this.srTimer);
      try {
        sr.abort();
      } catch {
        /* redan stoppad */
      }
    }
    if (this.ctx) diag('röst stopp');
    this.nod?.disconnect();
    this.strom?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => undefined);
    this.worker?.terminate();
    this.nod = null;
    this.strom = null;
    this.ctx = null;
    this.worker = null;
    this.upptagen = false;
    this.tal.nollstall();
    this.satt({ lage: 'av', info: '', hort: '' });
  }

  /** Lyssna efter kommandot direkt, utan "Hej Claude" (tryck på mikrofonen). */
  lyssnaNu(): void {
    if ((!this.worker && !this.sr) || this.status.lage === 'laddar' || this.status.lage === 'fel') return;
    // Radion spelar: tysta den, så att paddan kan höra (lyssnandet startar igen när den tystnat).
    if (this.ljudPaus) window.dispatchEvent(new CustomEvent(LJUD_TYST_EVENT));
    this.vanta();
  }

  /** Claude har frågat något: ett ja eller nej räcker en stund, utan väckningsord. */
  fragaStalld(): void {
    this.fragadAt = Date.now();
  }

  /** Läs upp en text. Mikrofonen döms under tiden, så att panelen inte hör sig själv. */
  prata(text: string): void {
    if (!('speechSynthesis' in window) || !text.trim()) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[*_#]/g, '').replace(/\bkr\b/g, 'kronor'));
    u.lang = 'sv-SE';
    const rost = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').toLowerCase().startsWith('sv'));
    if (rost) u.voice = rost;
    u.rate = 1.02;
    // Ungefärlig längd; onend sätter den rätt.
    this.pratarTill = Date.now() + 1500 + text.length * 75;
    this.tal.nollstall();
    const fore = this.status.lage;
    diag('tal', text.slice(0, 40));
    u.onend = u.onerror = () => {
      window.setTimeout(vakna, 300);
      this.pratarTill = Date.now() + 400;
      if (this.status.lage === 'pratar') this.satt({ lage: fore === 'pratar' ? 'lyssnar' : this.ctx ? 'lyssnar' : 'av' });
    };
    if (this.ctx) this.satt({ lage: 'pratar' });
    speechSynthesis.speak(u);
  }

  tyst(): void {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    this.pratarTill = 0;
    if (this.status.lage === 'pratar') this.satt({ lage: 'lyssnar' });
  }

  // ---- inuti -------------------------------------------------------------------

  private yttrande(ljud: Float32Array): void {
    if (!this.worker || this.status.lage === 'laddar') return;
    if (this.upptagen) {
      // Bara det senaste väntar; äldre prat släpps.
      this.kö = ljud;
      return;
    }
    this.tolka(ljud);
  }

  private tolka(ljud: Float32Array): void {
    this.upptagen = true;
    if (this.vantarTill > Date.now() || this.fragar()) this.satt({ lage: 'tolkar' });
    this.worker!.postMessage({ typ: 'tolka', id: this.nastaId++, ljud }, [ljud.buffer]);
  }

  private fragar(): boolean {
    return this.h.fragar() && Date.now() - this.fragadAt < SVAR_MS;
  }

  private fran(m: { typ: string; text?: string; fel?: string; andel?: number; mb?: number; ms?: number; enhet?: string }): void {
    if (m.typ === 'logg') {
      diag('röst', m.text ?? '');
      return;
    }
    if (m.typ === 'laddar') {
      this.satt({ laddat: m.andel ?? 0, info: `Laddar taligenkänningen: ${Math.round((m.andel ?? 0) * 100)} % av ${m.mb} MB` });
      return;
    }
    if (m.typ === 'klar') {
      diag('röst klar', m.enhet ?? '');
      localStorage.removeItem(LADDAR);
      this.omforsok = 0;
      this.satt({ lage: 'lyssnar', info: 'Säg ”Hej Claude” och sedan vad du vill.', laddat: 1, enhet: m.enhet === 'webgpu' ? 'grafikkretsen' : 'processorn' });
      return;
    }
    if (m.typ === 'fel') {
      diag('röst fel', String(m.fel).slice(0, 120));
      localStorage.removeItem(LADDAR);
      this.upptagen = false;
      if (this.status.lage === 'laddar') {
        this.satt({ lage: 'fel', info: `Taligenkänningen gick inte att ladda: ${m.fel}. Tryck på mikrofonen för att försöka igen.` });
        // Ett tillfälligt nätfel: försök igen av sig själv några gånger.
        if (this.omforsok < 3 && this.worker && this.modell) {
          this.omforsok++;
          const w = this.worker;
          window.setTimeout(() => {
            if (this.worker !== w || this.status.lage !== 'fel') return;
            this.satt({ lage: 'laddar', info: 'Försöker ladda taligenkänningen igen …' });
            w.postMessage({ typ: 'ladda', modell: MODELLER[this.modell!].id, gpu: !isIOS() });
          }, 20_000 * this.omforsok);
        }
      }
      else this.nasta();
      return;
    }
    if (m.typ !== 'text') return;
    this.upptagen = false;
    this.satt({ senast: `${m.text ?? ''} (${m.ms} ms)` });
    this.hantera(m.text ?? '');
    this.nasta();
  }

  private nasta(): void {
    const k = this.kö;
    this.kö = null;
    if (k) this.tolka(k);
    else if (this.status.lage === 'tolkar' || this.status.lage === 'hor') this.satt({ lage: this.vantarTill > Date.now() ? 'vantar' : 'lyssnar' });
  }

  /** Vad ska göras med det som hördes? */
  hantera(text: string): void {
    const nu = Date.now();
    if (!text || /^\[.*\]$|^(tack för att du (tittade|lyssnade)|musik|textning)/i.test(text.trim())) return;
    const v = vackning(text);
    if (this.fragar()) {
      const s = jaNej(v.vaken ? v.resten : text);
      if (s) {
        this.satt({ hort: text.trim() });
        pip(this.ctx, false);
        this.h.svar(s);
        return;
      }
      if (!v.vaken) return;
    }
    if (this.vantarTill > nu && !v.vaken) {
      this.vantarTill = 0;
      this.skicka(text);
      return;
    }
    if (!v.vaken) return;
    if (v.resten.replace(/[^a-zåäö0-9]/gi, '').length >= 3) {
      this.vantarTill = 0;
      this.skicka(v.resten);
    } else {
      this.vanta();
    }
  }

  private vantTimer = 0;
  private vanta(): void {
    this.vantarTill = Date.now() + VANTA_MS;
    this.satt({ lage: 'vantar', hort: '' });
    pip(this.ctx, true);
    clearTimeout(this.vantTimer);
    this.vantTimer = window.setTimeout(() => {
      if (this.status.lage === 'vantar') this.satt({ lage: 'lyssnar' });
    }, VANTA_MS + 200);
  }

  private skicka(text: string): void {
    diag('kommando', text.slice(0, 80));
    const t = text.trim().replace(/^./, (c) => c.toUpperCase());
    this.satt({ lage: 'lyssnar', hort: t });
    pip(this.ctx, false);
    this.h.kommando(t);
  }

  private satt(p: Partial<RostStatus>): void {
    this.status = { ...this.status, ...p };
    for (const fn of this.lyssnare) fn(this.status);
  }
}

/** Ett kort pip: uppåt när panelen lyssnar, nedåt när den tagit emot. */
function pip(ctx: AudioContext | null, upp: boolean): void {
  if (!ctx) return;
  try {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const t = ctx.currentTime;
    o.frequency.setValueAtTime(upp ? 660 : 880, t);
    o.frequency.linearRampToValueAtTime(upp ? 880 : 660, t + 0.12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.15, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.2);
  } catch {
    /* inget ljud */
  }
}

export { RATE };
