// Home Assistant-läget: websocket via home-assistant-js-websocket.
//
// Inloggning: panelen använder HA:s vanliga inloggning (OAuth) första gången och
// sparar sina token i webbläsaren. Ingen token ligger i filerna, eftersom allt
// under /local kan läsas utan inloggning. Logga in som en egen panelanvändare
// som inte är administratör.

import {
  callService,
  createConnection,
  createLongLivedTokenAuth,
  getAuth,
  subscribeEntities,
  type Auth,
  type AuthData,
  type Connection,
  type HassEntities,
} from 'home-assistant-js-websocket';
import { loadConfig, type PanelConfig } from './config';
import { eventTime, mapAll, type Ents, type Extras } from './ha-map';
import type { Actions, AlarmMode, HomeState } from './model';
import { demoState } from './demo';
import { Backend, emptyConversation } from './store';

const TOKENS_KEY = 'claude-home-hass-tokens';
const LLT_KEY = 'claude-home-token'; // valfritt: långlivad token inmatad på plats

/** Plockar ut punktlistor ur Claudes svar som steg ("- Golvlampan tänds…"). */
export function splitReply(text: string): { intro: string; steps: string[]; asks: boolean } {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const steps = lines.filter((l) => /^([-•*·]|\d+[.)])\s+/.test(l)).map((l) => l.replace(/^([-•*·]|\d+[.)])\s+/, ''));
  const intro = lines.filter((l) => !/^([-•*·]|\d+[.)])\s+/.test(l)).join(' ');
  const asks = /\?\s*$/.test(text.trim()) || /ska jag|vill du att jag/i.test(text);
  return { intro, steps, asks };
}

export class HaBackend extends Backend {
  state: HomeState;
  private conn?: Connection;
  private cfg: PanelConfig = {};
  private ents: Ents = {};
  private extras: Extras = { calendarToday: [], calendarTomorrow: [], shopping: [], answered: {} };
  private conversationId: string | null = null;
  private clockTimer?: number;
  private pollTimer?: number;

  constructor() {
    super();
    const base = demoState();
    this.state = {
      ...base,
      demo: false,
      connected: false,
      brief: { text: 'Ansluter till huset …', proposal: '', answered: '' },
      homeLights: [],
      nowItems: [],
      rooms: [],
      machines: [],
      journal: [],
      lesson: null,
      permissions: [],
      timers: [],
      shopping: [],
      calendar: { today: [], tomorrow: [], note: '' },
      conversation: emptyConversation('Panelen'),
    };
  }

  async start(): Promise<void> {
    this.cfg = await loadConfig();
    const hassUrl = this.cfg.hassUrl || location.origin;
    let auth: Auth;
    const llt = localStorage.getItem(LLT_KEY);
    if (llt) {
      auth = createLongLivedTokenAuth(hassUrl, llt);
    } else {
      auth = await getAuth({
        hassUrl,
        saveTokens: (d: AuthData | null) => localStorage.setItem(TOKENS_KEY, JSON.stringify(d)),
        loadTokens: async () => {
          const raw = localStorage.getItem(TOKENS_KEY);
          return raw ? (JSON.parse(raw) as AuthData) : undefined;
        },
      });
      if (location.search.includes('auth_callback=1')) history.replaceState(null, '', location.pathname + location.hash);
    }
    this.conn = await createConnection({ auth });
    this.conn.addEventListener('ready', () => this.update({ connected: true, error: null }));
    this.conn.addEventListener('disconnected', () => this.update({ connected: false }));
    this.update({ connected: true });

    subscribeEntities(this.conn, (ents: HassEntities) => {
      this.ents = ents as unknown as Ents;
      this.refresh();
    });
    this.clockTimer = window.setInterval(() => this.refresh(), 1000);
    await this.poll();
    this.pollTimer = window.setInterval(() => void this.poll(), 5 * 60 * 1000);
  }

  stop(): void {
    window.clearInterval(this.clockTimer);
    window.clearInterval(this.pollTimer);
    this.conn?.close();
  }

  private refresh() {
    const patch = mapAll(this.ents, this.cfg, this.extras, new Date());
    this.update(patch);
  }

  private async call(domain: string, service: string, data: Record<string, unknown> = {}, target?: Record<string, unknown>, returnResponse = false) {
    if (!this.conn) throw new Error('inte ansluten');
    return callService(this.conn, domain, service, data, target as never, returnResponse);
  }

  private async safe(domain: string, service: string, data: Record<string, unknown> = {}, target?: Record<string, unknown>) {
    try {
      await this.call(domain, service, data, target);
      return true;
    } catch (err) {
      console.error(`${domain}.${service}`, err);
      this.update({ error: `Det gick inte: ${domain}.${service}` });
      return false;
    }
  }

  /** Kalender och inköpslista hämtas med åtgärder som svarar med data. */
  private async poll() {
    const cal = this.cfg.calendar;
    if (cal && this.ents[cal]) {
      try {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        const end = new Date(start.getTime() + 2 * 86400000);
        const r: any = await this.call('calendar', 'get_events', { start_date_time: start.toISOString(), end_date_time: end.toISOString() }, { entity_id: cal }, true);
        const events: { start: string; summary: string }[] = r?.response?.[cal]?.events ?? [];
        const day = (d: string) => new Date(d.length === 10 ? d + 'T00:00' : d).getDate();
        const today = start.getDate();
        const ev = events.map((e) => ({ time: eventTime(e.start), title: e.summary, d: day(e.start) }));
        this.extras.calendarToday = ev.filter((e) => e.d === today).map(({ time, title }) => ({ time, title }));
        this.extras.calendarTomorrow = ev.filter((e) => e.d !== today).map(({ time, title }) => ({ time, title }));
      } catch (err) {
        console.warn('Kalendern', err);
      }
    }
    const todo = this.cfg.shopping;
    if (todo && this.ents[todo]) {
      try {
        const r: any = await this.call('todo', 'get_items', {}, { entity_id: todo }, true);
        const items: { uid: string; summary: string; status: string }[] = r?.response?.[todo]?.items ?? [];
        this.extras.shopping = items.slice(0, 8).map((i) => ({ id: i.uid, name: i.summary, done: i.status === 'completed' }));
      } catch (err) {
        console.warn('Inköpslistan', err);
      }
    }
    this.refresh();
  }

  private async converse(text: string) {
    if (!this.conn) return;
    this.update({ conversation: { ...this.state.conversation, status: 'thinking', question: text, reply: '', steps: [] } });
    try {
      const r: any = await this.conn.sendMessagePromise({
        type: 'conversation/process',
        text,
        language: this.cfg.language ?? 'sv',
        conversation_id: this.conversationId,
        ...(this.cfg.conversationAgent ? { agent_id: this.cfg.conversationAgent } : {}),
      });
      this.conversationId = r?.conversation_id ?? null;
      const speech: string = r?.response?.speech?.plain?.speech ?? '';
      const { intro, steps, asks } = splitReply(speech);
      this.update({
        conversation: {
          ...this.state.conversation,
          status: asks && steps.length ? 'asking' : 'done',
          question: text,
          reply: steps.length ? intro : speech,
          steps,
        },
      });
    } catch (err) {
      console.error('Samtal', err);
      this.update({ conversation: { ...this.state.conversation, status: 'error', reply: 'Jag nådde inte Claude just nu. Huset fungerar som vanligt.' } });
    }
  }

  private allLightIds(): string[] {
    return [...new Set([...(this.cfg.home?.lights ?? []), ...(this.cfg.rooms ?? []).flatMap((r) => r.lights ?? [])])];
  }

  actions: Actions = {
    pickScene: (name) => void this.safe('script', 'claude_home_hemlage', { lage: this.state.scene === name ? 'Ingen' : name }),
    toggleLight: (id) => void this.safe('light', 'toggle', {}, { entity_id: id }),
    allLightsOff: () => void this.safe('light', 'turn_off', {}, { entity_id: this.allLightIds() }),
    setRoomLevel: (key, level) => {
      const ids = this.cfg.rooms?.find((r) => r.key === key)?.lights ?? [];
      if (!ids.length) return;
      void (level === 0 ? this.safe('light', 'turn_off', {}, { entity_id: ids }) : this.safe('light', 'turn_on', { brightness_pct: level }, { entity_id: ids }));
    },
    setRoomTarget: (key, target) => {
      const helper = this.cfg.rooms?.find((r) => r.key === key)?.targetHelper;
      if (helper) void this.safe('input_number', 'set_value', { value: target }, { entity_id: helper });
    },
    toggleMedia: (key) => {
      const m = this.cfg.rooms?.find((r) => r.key === key)?.media;
      if (m) void this.safe('media_player', 'media_play_pause', {}, { entity_id: m });
    },
    answerBrief: (yes) => {
      const p = this.state.brief.proposal;
      if (!p) return;
      this.extras.answered[p] = yes ? 'ja' : 'nej';
      void this.safe('script', 'claude_home_forslag_svar', { svar: yes ? 'ja' : 'nej', forslag: p });
      this.refresh();
    },
    setHeatMode: (key) => {
      const label = this.state.heat.modes.find((m) => m.key === key)?.label ?? key;
      void this.safe('input_select', 'select_option', { option: label }, { entity_id: this.cfg.heatMode });
    },
    approvePlan: () => void this.safe('script', 'claude_home_godkann_plan'),
    answerInsight: (id, svar, titel) => void this.safe('script', 'claude_home_insikt_svar', { id, svar, titel }),
    undo: (id) => void this.safe('script', 'claude_home_angra', { id }),
    togglePermission: (id) => void this.safe('input_boolean', 'toggle', {}, { entity_id: id }),
    answerLesson: () => this.update({ lesson: null }),
    toggleShop: (id) => {
      const item = this.extras.shopping.find((i) => i.id === id);
      if (!item || !this.cfg.shopping) return;
      item.done = !item.done;
      this.refresh();
      void this.safe('todo', 'update_item', { item: item.id, status: item.done ? 'completed' : 'needs_action' }, { entity_id: this.cfg.shopping });
    },
    toggleTimer: (id) => {
      const paused = this.ents[id]?.state === 'paused';
      void this.safe('timer', paused ? 'start' : 'pause', {}, { entity_id: id });
    },
    setAlarm: async (mode: AlarmMode, code: string) => {
      if (!this.cfg.alarm) return false;
      const svc = { disarmed: 'alarm_disarm', armed_night: 'alarm_arm_night', armed_away: 'alarm_arm_away' }[mode];
      try {
        await this.call('alarm_control_panel', svc, { code }, { entity_id: this.cfg.alarm });
        return true;
      } catch {
        return false; // fel kod eller inte tillåtet
      }
    },
    alarmAction: (kind) => {
      if (kind === 'siren' && this.cfg.alarm) void this.safe('alarm_control_panel', 'alarm_trigger', {}, { entity_id: this.cfg.alarm });
      // Väck de vuxna: ett eget skript i HA (t.ex. notiser med ljud till de vuxnas telefoner).
      if (kind === 'adults') void this.safe('script', 'claude_home_vack_vuxna');
    },
    fixCheck: (id) => {
      const domain = id.split('.')[0];
      if (domain === 'lock') void this.safe('lock', 'lock', {}, { entity_id: id });
      else {
        const name = (this.ents[id]?.attributes?.friendly_name as string) ?? id;
        void this.safe('script', 'claude_home_dagbok', { text: `Påminnelse: ${name} är öppet.`, who: 'Trygghet' });
        void this.safe('todo', 'add_item', { item: `Stäng ${name.toLowerCase()}` }, { entity_id: 'todo.claude_home' });
      }
    },
    ask: (text) => void this.converse(text),
    confirmConversation: (yes) => void this.converse(yes ? 'Ja, gör det.' : 'Nej, vänta. Jag vill ändra.'),
    undoConversation: () => void this.converse('Ångra det du just gjorde.'),
    resetConversation: () => {
      this.conversationId = null;
      this.update({ conversation: emptyConversation('Panelen') });
    },
  };
}
