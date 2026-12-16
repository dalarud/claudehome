import { LitElement } from 'lit';
import { MotionDetector, toGray, type Sensitivity } from '../data/motion';

/**
 * Kameravakten: iPadens framkamera tittar efter rörelse när det är larmat.
 * Ingen film spelas in och inget skickas förrän rörelse setts; då tas en enda bild.
 * Kameran är bara igång när `active` är sant (larmat och påslaget i inställningarna).
 */
export class ChVakt extends LitElement {
  static properties = { active: { type: Boolean }, sensitivity: {} };
  active = false;
  sensitivity: Sensitivity = 'normal';

  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private timer?: number;
  private detector = new MotionDetector();
  private lastShot = 0;
  private starting = false;

  protected createRenderRoot() {
    return this; // inget att rita
  }

  protected updated(): void {
    if (this.active && !this.stream && !this.starting) void this.start();
    if (!this.active && (this.stream || this.starting)) this.stop();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop();
  }

  private status(text: string, ok: boolean) {
    this.dispatchEvent(new CustomEvent('vakt-status', { detail: { text, ok }, bubbles: true, composed: true }));
  }

  private async start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.status('Den här webbläsaren ger inte panelen tillgång till kameran.', false);
      return;
    }
    this.starting = true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    } catch (err) {
      this.starting = false;
      const name = (err as DOMException).name;
      this.status(name === 'NotAllowedError' ? 'Kameran är inte tillåten. Tillåt kameran för panelen i iPadens inställningar.' : 'Kameran kunde inte startas.', false);
      return;
    }
    this.starting = false;
    if (!this.active) {
      this.stop();
      return;
    }
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:0;top:0';
    v.srcObject = this.stream;
    document.body.appendChild(v);
    await v.play().catch(() => undefined);
    this.video = v;
    this.detector = new MotionDetector(this.sensitivity);
    const small = document.createElement('canvas');
    small.width = 64;
    small.height = 48;
    const ctx = small.getContext('2d', { willReadFrequently: true })!;
    this.status('Kameran vakar', true);
    this.timer = window.setInterval(() => {
      if (!this.video || this.video.readyState < 2) return;
      ctx.drawImage(this.video, 0, 0, 64, 48);
      const moved = this.detector.feed(toGray(ctx.getImageData(0, 0, 64, 48).data));
      if (moved && Date.now() - this.lastShot > 60_000) {
        this.lastShot = Date.now();
        this.dispatchEvent(new CustomEvent('motion', { detail: this.snapshot(), bubbles: true, composed: true }));
      }
    }, 400);
  }

  private snapshot(): string {
    const v = this.video!;
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = Math.round((640 * (v.videoHeight || 480)) / (v.videoWidth || 640));
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  }

  private stop() {
    window.clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video?.remove();
    this.video = null;
    this.status('Kameran är av', false);
  }
}
customElements.define('ch-vakt', ChVakt);
