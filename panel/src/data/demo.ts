// Demoläget: designens data (12 december) med fungerande knappar, utan Home Assistant.
// Värmeplanerna är framräknade av heatplan/ (Python) för designens elpriser,
// så demon visar samma resultat som den riktiga styrningen skulle ge.

import type { Actions, AlarmMode, HeatPlan, HomeState, Room, Usage } from './model';
import { Backend, emptyConversation } from './store';

export const DEMO_PRICES = [42, 38, 35, 34, 36, 52, 118, 186, 174, 132, 108, 96, 90, 88, 94, 120, 210, 318, 342, 296, 184, 122, 86, 64];

const PLANS: Record<string, Pick<HeatPlan, 'codes' | 'text' | 'low' | 'cost' | 'aria'> & { rule: string }> = {
  komfort: {
    codes: 'nnvvvnnnnnnnnnppnnnnnnnn',
    text: 'Jag håller 21° hela dagen, värmer lite extra i eftermiddag före de dyraste timmarna och flyttar varmvattnet till natten, då elen är billigast. Det sparar ungefär 11 kr i dag.',
    low: '21,0°',
    cost: 44,
    aria: 'Värmeplan: 0–2 vanlig drift, 2–5 varmvatten, 5–14 vanlig drift, 14–16 förvärmer, 16–24 vanlig drift',
    rule: 'Mål 21°',
  },
  balans: {
    codes: 'nvvvpppsnnnnnnppnsssnnnn',
    text: 'Elen kostar över 3 kr/kWh i kväll 17–20. Jag värmer upp huset i eftermiddag och låter det svalna till 20° under toppen. Barnens rum hålls på 20° hela tiden.',
    low: '20,0° kl 19',
    cost: 35,
    aria: 'Värmeplan: 0–1 vanlig drift, 1–4 varmvatten, 4–7 förvärmer, 7–8 sparar, 8–14 vanlig drift, 14–16 förvärmer, 16–17 vanlig drift, 17–20 sparar, 20–24 vanlig drift',
    rule: 'Mål 21°, lägst 20°',
  },
  sparsam: {
    codes: 'nvvvpppsnnnnnpppssssnnnn',
    text: 'Elen kostar över 3 kr/kWh i kväll 16–20. Jag värmer upp huset i eftermiddag och låter det svalna till 19,5° under toppen. Barnens rum hålls på 20° hela tiden.',
    low: '19,5° kl 20',
    cost: 30,
    aria: 'Värmeplan: 0–1 vanlig drift, 1–4 varmvatten, 4–7 förvärmer, 7–8 sparar, 8–13 vanlig drift, 13–16 förvärmer, 16–20 sparar, 20–24 vanlig drift',
    rule: 'Mål 21°, lägst 19°',
  },
};

const MODES = [
  { key: 'komfort', label: 'Komfort', hint: 'Aldrig svalare än inställt' },
  { key: 'balans', label: 'Balans', hint: 'Högst 1° svalare, högst 3 timmar' },
  { key: 'sparsam', label: 'Sparsam', hint: 'Högst 2° svalare, högst 4 timmar' },
];

const DEMO_USAGE: Usage = {
  learning: false,
  days: 21,
  text: 'Senaste veckan drog pumpen 182 kWh, ca 314 kr. Väderkorrigerat är det 4 % mindre än veckan innan. Mest varmvatten går åt kring 06, 07, 21.',
  suggestions: [
    { id: 'rum-sank-1,0', kind: 'sanka', title: 'Sänk värmen 1°', text: 'Alla rum är varmare än era mål (i snitt kök och vardagsrum 22,1°, sovrum 21,4°, barnens rum 21,3°). Rumstemperaturinställningen på pumpen kan sänkas 1° utan att något rum går under sitt mål. Varje grad sparar ungefär 5 % av värmen.', kwhYear: 410, krYear: 650, where: 'pumpen' },
    { id: 'vv-sparr-17-20', kind: 'flytta', title: 'Ladda inte varmvatten 17–20', text: 'Pumpen laddar i snitt 1,6 kWh varmvatten 17–20, när elen brukar vara dyr. Ni tappar lite då, och tanken räcker med god marginal över 40°. Ladda i stället timmarna före.', kwhYear: 0, krYear: 420, where: 'pumpen' },
    { id: 'vv-temp', kind: 'sanka', title: 'Sänk varmvattnet 3°', text: 'Varmvattnet går nästan aldrig under 49°. Det är mer än ni behöver. 3° lägre stopptemperatur ger pumpen bättre verkningsgrad och mindre förluster.', kwhYear: 120, krYear: 190, where: 'pumpen' },
    { id: 'mat-huset', kind: 'mata', title: 'Mät hela husets el', text: 'Hubben ser bara pumpen. En HAN-läsare på elmätaren visar resten: standby, frysar, tvätt, bil.', kwhYear: null, krYear: null, where: 'familjen' },
  ],
  weekKwh: 182,
  weekKr: 314,
  trendPct: -4,
  hwProfile: [0, 0, 0, 0, 0, 0.2, 1.4, 1.1, 0.4, 0.1, 0.1, 0.1, 0.2, 0.1, 0.1, 0.1, 0.2, 0.4, 0.6, 0.5, 0.4, 0.9, 0.3, 0],
  done: [{ id: 'flakt', title: 'Fläkten i källaren av när det är dyrt', at: '2026-12-02', pct: -6 }],
};

function heatFor(mode: string, approved: boolean): HeatPlan {
  const p = PLANS[mode];
  return {
    mode,
    modes: MODES,
    codes: p.codes,
    prices: DEMO_PRICES,
    nowHour: 11,
    text: p.text,
    aria: p.aria,
    low: p.low,
    cost: p.cost,
    baseline: 55,
    savedMonth: 186,
    status: approved ? 'aktiv' : 'väntar',
    approved,
    shadow: false,
    rooms: [
      { name: 'Kök och vardagsrum', rule: p.rule, now: '21°', warm: false },
      { name: 'Sovrum', rule: 'Mål 19° på natten', now: '18°', warm: true },
      { name: 'Barnens rum', rule: 'Aldrig under 20°', now: '20°', warm: false },
      { name: 'Källare', rule: 'Fläkten för hand, påminnelse vid billig el', now: '17°', warm: true },
    ],
    note: 'I morgon 08–12 är hantverkaren här. Då håller jag vardagsrummet på 21° oavsett pris.',
    usage: DEMO_USAGE,
  };
}

const LEVELS = [0, 30, 70, 100];

function demoRooms(): Room[] {
  const r = (x: Partial<Room> & Pick<Room, 'key' | 'name'>): Room => ({
    temp: null, target: null, warm: false, lamps: '', lightIds: [], level: 0, media: '', playing: false,
    hasMedia: true, climate: '', status: '', summary: '', ...x,
  });
  return [
    r({ key: 'kok', name: 'Kök', temp: 21, target: 21, lamps: 'Tak, bänk, matbord', lightIds: ['kok'], level: 70, media: 'P2 · låg volym', playing: true, climate: 'Element', status: 'Någon är här', summary: '21° · tänt' }),
    r({ key: 'vardagsrum', name: 'Vardagsrum', temp: 21, target: 21, lamps: 'Taklampa, golvlampa', lightIds: ['vardagsrum'], level: 0, media: 'Frame-tv · konstläge', climate: 'Element', status: 'Tomt', summary: '21°' }),
    r({ key: 'sovrum', name: 'Sovrum', temp: 16, target: 19, warm: true, lamps: 'Taklampa, sänglampor', media: 'Inget spelas', climate: 'Element · övervåningen', status: 'Väckning 06:15', summary: '16°', hint: 'Kallast på morgonen. Lufta elementet här först, luft samlas högst upp.' }),
    r({ key: 'barnens_rum', name: 'Barnens rum', temp: 20, target: 20, lamps: 'Taklampa, nattlampa', media: 'Sagor kan startas härifrån', climate: 'Element', status: 'Tomt', summary: '20°' }),
    r({ key: 'kallare', name: 'Källare', temp: 16, target: 18, warm: true, lamps: 'Taklampa', hasMedia: false, media: 'Ingen högtalare', climate: 'Element och elelement · fukt 58 %', status: 'Tomt', summary: '16°', hint: 'Elementet räcker inte här. Ska elelementet hålla 18° när någon är i källaren?' }),
    r({ key: 'ute', name: 'Ute', temp: -2, lamps: 'Entré och uppfart', level: 30, hasMedia: false, media: 'Dörrklocka · ingen rörelse', climate: 'Värmepumpens utegivare', status: 'Mörkt till 08:30', summary: '−2°' }),
    r({ key: 'maskiner', name: 'Maskiner', isMachines: true, status: 'Går när elen är billig', summary: 'Tvätt 42 min', hint: 'Disken startar 02:00, då är elen billigast i natt.' }),
  ];
}

export function demoState(now = new Date()): HomeState {
  return {
    demo: true,
    connected: true,
    error: null,
    name: 'Erik',
    now,
    outdoor: -2,
    alarm: 'disarmed',
    alarmEvent: null,
    brief: {
      text: 'God morgon, Erik. Sovrummet och källaren höll bara 16° i natt. Ska jag höja värmekurvan till 39 och följa upp i tre dygn?',
      proposal: 'Höja värmekurvan till 39 och följa upp i tre dygn',
      answered: '',
    },
    scenes: ['God morgon', 'Borta', 'Middag', 'Film', 'God natt'],
    scene: null,
    homeLights: [
      { id: 'kok', name: 'Kök', on: true, level: 70 },
      { id: 'hall', name: 'Hall', on: true, level: 30 },
      { id: 'vardagsrum', name: 'Vardagsrum', on: false, level: 70 },
    ],
    homeHeat: {
      main: '21°',
      mainLabel: 'Kök och vardagsrum',
      rows: [
        { name: 'Sovrum', value: '16°', warm: true },
        { name: 'Källare', value: '16°', warm: true },
      ],
    },
    nowItems: [
      { name: 'Tvätten', value: '42 min', note: 'Torktumlaren tar vid sedan' },
      { name: 'Ugnen', value: '12:40', note: 'Timer i köket' },
      { name: 'Musik i köket', value: 'P2', note: 'Låg volym' },
      { name: 'Disken', value: '02:00', note: 'Billigaste timmen i natt' },
    ],
    rooms: demoRooms(),
    machines: [
      { name: 'Tvättmaskinen', state: '42 minuter kvar', note: 'Säger till i rummet där ni är' },
      { name: 'Torktumlaren', state: 'Väntar på tvätten', note: 'Startar när tvätten är klar' },
      { name: 'Diskmaskinen', state: 'Fylld', note: 'Startar 02:00, billigast i natt' },
      { name: 'Bergvärmen', state: 'Går som den ska', note: 'Kurva 37 · varmvatten 56°' },
    ],
    security: {
      checks: [
        { id: 'w', text: 'Sovrumsfönstret står på glänt', ok: false, action: 'Påminn mig' },
        { id: 'd', text: 'Altandörren är olåst', ok: false, action: 'Lås' },
        { id: 'o', text: 'Spisen och ugnen är av', ok: true },
      ],
      groups: [
        { label: 'Ytterdörr', value: 'Låst · av Erik 07:02', warn: false },
        { label: 'Altandörr', value: 'Stängd, olåst', warn: true },
        { label: 'Fönster', value: '10 stängda · sovrum på glänt', warn: true },
        { label: 'Rörelse', value: 'Köket just nu', warn: false },
        { label: 'Rök och kolmonoxid', value: 'Alla fungerar · ett batteri lågt', warn: false },
        { label: 'Vattenläckage', value: 'Torrt', warn: false },
        { label: 'Dörrklocka', value: 'Ingen vid dörren', warn: false },
      ],
      summaryRows: [
        { name: 'Ytterdörren', value: 'Låst', warn: false },
        { name: 'Altandörren', value: 'Olåst', warn: true },
        { name: 'Sovrumsfönster', value: 'På glänt', warn: true },
      ],
      calm: 'Rök och vatten: allt lugnt',
      guestCode: { title: 'Hantverkaren · i morgon 08–12', note: 'Skapad med rösten från kalenderhändelsen' },
    },
    heat: heatFor('balans', false),
    calendar: {
      today: [
        { time: '10:00', title: 'Simskola' },
        { time: '16:00', title: 'Middag hos farmor' },
      ],
      tomorrow: [{ time: '08:30', title: 'Hantverkaren kommer' }],
      note: 'Hantverkaren får en dörrkod som bara gäller i morgon 08–12.',
    },
    timers: [
      { id: 'ugnen', name: 'Ugnen', remaining: 760, paused: false },
      { id: 'agg', name: 'Ägg', remaining: 185, paused: false },
    ],
    shopping: ['Mjölk', 'Kaffe', 'AAA-batterier', 'Havregryn', 'Diskmedel'].map((name, i) => ({ id: String(i), name, done: i === 4 })),
    journal: [
      { id: 'a', t: '02:00', text: 'Diskmaskinen startade.', who: 'Claude · billigaste timmen', canUndo: false },
      { id: 'b', t: '06:15', text: 'Gryningsljuset tändes i sovrummet.', who: 'Väckningen', canUndo: false },
      { id: 'c', t: '06:50', text: 'Värmekurvan sänktes från 39 till 37.', who: 'Erik, på värmepumpen', canUndo: true },
      { id: 'd', t: '07:02', text: 'Ytterdörren låstes upp och låstes igen.', who: 'Erik, med telefonen', canUndo: false },
      { id: 'e', t: '07:16', text: 'Sovrummet och källaren mätte 16°. Förslag: kurva 39 i tre dygn.', who: 'Claude · väntar på svar', canUndo: false },
    ],
    lesson: { text: 'Tvätten blir ofta liggande i maskinen. Ska jag säga till i rummet där ni är när den är klar?', yes: 'Ja, säg till' },
    permissions: [
      { id: 'p0', name: 'Köra maskiner när elen är billig', on: true },
      { id: 'p1', name: 'Ladda varmvatten nattetid', on: true },
      { id: 'p2', name: 'Ändra värmen', on: false },
      { id: 'p3', name: 'Påminn om källarfläkten när elen är billig', on: false },
    ],
    health: {
      title: 'Två saker behöver dig. Resten fungerar.',
      issues: [
        { id: 'h1', text: 'Rökdetektorn i hallen har lite batteri', action: 'Lägg på listan' },
        { id: 'h2', text: 'Fönstersensorn i källaren svarar inte', action: 'Visa hur' },
      ],
    },
    categories: [
      ['Ljus', '14 lampor'], ['Lås', '2 dörrar'], ['Dörrar och fönster', '13 sensorer'],
      ['Larm', 'Siren och knappsats'], ['Rörelse', '5 sensorer'], ['Rök och kolmonoxid', '4 larm'],
      ['Vattenläckage', '2 sensorer'], ['Klimat', 'Bergvärme, 6 givare'], ['Musik och tv', '3 högtalare, 1 tv'],
      ['Vitvaror', 'Tvätt, tork, disk'], ['Energi', 'Elmätare, spotpris'], ['Dörrklocka', 'Entrén'],
    ].map(([name, state]) => ({ name, state })),
    conversation: emptyConversation('Vardagsrummet'),
  };
}

const LESSONS = [
  { text: 'Tvätten blir ofta liggande i maskinen. Ska jag säga till i rummet där ni är när den är klar?', yes: 'Ja, säg till' },
  { text: 'Ni släcker i vardagsrummet runt 23 nästan varje kväll. Ska jag göra det om ingen är kvar där?', yes: 'Ja, gör det' },
  { text: 'Inget nytt just nu. Jag säger till när jag ser ett mönster.', yes: 'Okej' },
];

export const DEMO_CODE = '1234';

export class DemoBackend extends Backend {
  state: HomeState;
  private lessonIndex = 0;
  private tick?: number;
  private alarmTimer?: number;

  constructor() {
    super();
    this.state = demoState();
  }

  async start(): Promise<void> {
    this.tick = window.setInterval(() => {
      this.update((s) => ({
        now: new Date(),
        timers: s.timers.map((t) => (t.paused || t.remaining <= 0 ? t : { ...t, remaining: t.remaining - 1 })),
        alarmEvent: s.alarmEvent && s.alarmEvent.countdown !== null
          ? { ...s.alarmEvent, countdown: Math.max(0, s.alarmEvent.countdown - 1) }
          : s.alarmEvent,
      }));
    }, 1000);
  }

  stop(): void {
    window.clearInterval(this.tick);
    window.clearTimeout(this.alarmTimer);
  }

  private log(text: string, who: string, canUndo = false): void {
    const d = new Date();
    const t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    this.update((s) => ({ journal: [...s.journal, { id: Math.random().toString(36).slice(2), t, text, who, canUndo }] }));
  }

  /** Demo: visa larmvyn (anropas från inställningsmenyn / ?larm). */
  triggerDemoAlarm(): void {
    this.update({
      alarm: 'pending',
      alarmEvent: {
        title: 'Altandörren öppnades 02:14.',
        explanation:
          'Ingen har låst upp med kod eller telefon. Dörren var olåst när ni gick och la er, och rörelsesensorn i vardagsrummet har inte reagerat. Jag kan inte avgöra om det är någon i familjen. Därför har jag inte startat sirenen än.',
        facts: [
          { t: '22:41', text: 'Nattläge på. Altandörren stängd men olåst.', warn: false },
          { t: '02:14', text: 'Altandörren öppnades inifrån eller utifrån.', warn: true },
          { t: '02:14', text: 'Dörrklockan och entrén: ingen rörelse.', warn: false },
          { t: '02:15', text: 'Vardagsrummet: ingen rörelse än.', warn: false },
        ],
        countdown: 45,
      },
    });
  }

  actions: Actions = {
    pickScene: (name) => {
      const next = this.state.scene === name ? null : name;
      this.update({ scene: next });
      if (next) this.log(`Hemläget blev ${next}.`, 'I panelen');
    },
    toggleLight: (id) =>
      this.update((s) => ({ homeLights: s.homeLights.map((l) => (l.id === id ? { ...l, on: !l.on } : l)) })),
    allLightsOff: () =>
      this.update((s) => ({
        homeLights: s.homeLights.map((l) => ({ ...l, on: false })),
        rooms: s.rooms.map((r) => ({ ...r, level: 0 })),
      })),
    setRoomLevel: (key, level) =>
      this.update((s) => ({ rooms: s.rooms.map((r) => (r.key === key ? { ...r, level } : r)) })),
    setRoomTarget: (key, target) =>
      this.update((s) => ({ rooms: s.rooms.map((r) => (r.key === key ? { ...r, target } : r)) })),
    toggleMedia: (key) =>
      this.update((s) => ({ rooms: s.rooms.map((r) => (r.key === key ? { ...r, playing: !r.playing } : r)) })),
    answerBrief: (yes) => {
      this.update((s) => ({
        brief: yes
          ? { text: 'Klart, kurvan är nu 39. Jag mäter sovrummet och källaren och säger till på tisdag om det hjälpte.', proposal: '', answered: 'ja' }
          : { text: 'Okej, jag låter kurvan vara. Säg till om det blir för kallt.', proposal: '', answered: 'nej' },
        journal: s.journal.map((e) => (e.id === 'e' ? { ...e, who: yes ? 'Claude · Erik sa ja' : 'Claude · Erik sa nej' } : e)),
      }));
      if (yes) this.log('Värmekurvan höjdes från 37 till 39 i tre dygn.', 'Claude · efter Eriks ja', true);
    },
    setHeatMode: (key) => this.update({ heat: heatFor(key, false) }),
    answerInsight: (id, svar, title) => {
      this.update((s) => ({
        heat: { ...s.heat, usage: s.heat.usage && { ...s.heat.usage, suggestions: s.heat.usage.suggestions.filter((x) => x.id !== id) } },
      }));
      if (svar === 'gjort') this.log(`Gjort: ${title}. Hubben jämför förbrukningen före och efter.`, 'Familjen, i panelen');
    },
    approvePlan: () => {
      this.update((s) => ({ heat: { ...s.heat, approved: true, status: 'aktiv' } }));
      this.log('Dagens värmeplan godkändes i panelen.', 'Familjen, i panelen');
    },
    undo: (id) => {
      const e = this.state.journal.find((x) => x.id === id);
      if (!e) return;
      this.update((s) => ({ journal: s.journal.map((x) => (x.id === id ? { ...x, canUndo: false, who: x.who + ' · ångrat' } : x)) }));
      this.log(`Ångrat: ${e.text.replace(/\.$/, '')}.`, 'Familjen, i panelen');
    },
    togglePermission: (id) =>
      this.update((s) => ({ permissions: s.permissions.map((p) => (p.id === id ? { ...p, on: !p.on } : p)) })),
    answerLesson: () => {
      this.lessonIndex = Math.min(this.lessonIndex + 1, LESSONS.length - 1);
      this.update({ lesson: LESSONS[this.lessonIndex] });
    },
    toggleShop: (id) =>
      this.update((s) => ({ shopping: s.shopping.map((i) => (i.id === id ? { ...i, done: !i.done } : i)) })),
    toggleTimer: (id) =>
      this.update((s) => ({ timers: s.timers.map((t) => (t.id === id ? { ...t, paused: !t.paused } : t)) })),
    setAlarm: async (mode: AlarmMode, code: string) => {
      if (mode === 'disarmed' && code !== DEMO_CODE) return false;
      this.update({ alarm: mode, alarmEvent: null });
      const label = { disarmed: 'Larmet stängdes av', armed_night: 'Nattlarmet slogs på', armed_away: 'Bortalarmet slogs på' }[mode];
      this.log(`${label}.`, 'Med kod i panelen');
      return true;
    },
    alarmAction: (kind) => {
      this.log(kind === 'siren' ? 'Sirenen startades från panelen.' : 'De vuxnas telefoner ringde.', 'I panelen');
      if (kind === 'siren') this.update((s) => ({ alarm: 'triggered', alarmEvent: s.alarmEvent ? { ...s.alarmEvent, countdown: 0 } : null }));
    },
    fixCheck: (id) => {
      this.update((s) => {
        const checks = s.security.checks.map((c) =>
          c.id === id ? { ...c, ok: true, text: id === 'w' ? 'Sovrumsfönstret är stängt' : id === 'd' ? 'Altandörren är låst' : c.text } : c,
        );
        const groups = s.security.groups.map((g) => {
          if (id === 'd' && g.label === 'Altandörr') return { ...g, value: 'Låst', warn: false };
          if (id === 'w' && g.label === 'Fönster') return { ...g, value: 'Alla 11 stängda', warn: false };
          return g;
        });
        const summaryRows = s.security.summaryRows.map((r) => {
          if (id === 'd' && r.name === 'Altandörren') return { ...r, value: 'Låst', warn: false };
          if (id === 'w' && r.name === 'Sovrumsfönster') return { ...r, value: 'Stängt', warn: false };
          return r;
        });
        return { security: { ...s.security, checks, groups, summaryRows } };
      });
    },
    ask: (text) => {
      this.update({ conversation: { status: 'thinking', question: text, reply: '', steps: [], where: 'Vardagsrummet · Erik pratar' } });
      window.setTimeout(() => {
        const film = /film|mysig/i.test(text);
        this.update({
          conversation: film
            ? {
                status: 'asking', question: text, reply: '', where: 'Vardagsrummet · Erik pratar',
                steps: ['Golvlampan tänds på 30 %, taklampan släcks.', 'Frame-tv:n lämnar konstläget.', 'Diskmaskinen väntar tills filmen är slut.'],
              }
            : {
                status: 'done', question: text, steps: [], where: 'Vardagsrummet · Erik pratar',
                reply: 'I demoläget kan jag bara visa ett exempel. Prova: ”Vi ska se film här nu, gör det mysigt.”',
              },
        });
      }, 700);
    },
    confirmConversation: (yes) => {
      if (!yes) return this.actions.resetConversation();
      this.update((s) => ({ conversation: { ...s.conversation, status: 'done', reply: 'Klart. Säg ”ångra” om något blev fel.' }, scene: 'Film' }));
      this.log('Filmläge i vardagsrummet: golvlampan 30 %, tv:n på, disken väntar.', 'Claude · efter Eriks ja', true);
    },
    undoConversation: () => {
      this.update((s) => ({ conversation: { ...s.conversation, status: 'asking', reply: '' }, scene: null }));
      this.log('Filmläget ångrades.', 'Erik, i panelen');
    },
    resetConversation: () => this.update({ conversation: emptyConversation('Vardagsrummet') }),
  };
}

export { LEVELS };
