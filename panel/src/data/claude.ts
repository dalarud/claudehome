// Claude direkt från panelen i det fristående läget.
//
// Nyckeln matas in i panelens inställningar och sparas bara i den här
// webbläsaren. Anropen går direkt till Anthropic (SDK:t med
// dangerouslyAllowBrowser), utan egen server. Det är rimligt för en panel som
// bara familjen använder, men gör aldrig sidan publik med en nyckel inlagd.
//
// Claude fattar inga beslut om värmen och kan inte röra larm eller lås. Allt
// Claude vill göra visas som steg som familjen säger ja eller nej till.

import Anthropic from '@anthropic-ai/sdk';
import type { BetaContentBlock, BetaMessageParam, BetaToolUnion, BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

const SYSTEM = `Du är Claude, rösten i familjens hemmapanel "Claude Home" i en villa i Norrahammar (elområde SE3).
Svara alltid på svenska, kort och vardagligt: en till tre meningar om inget annat behövs. Inga rubriker eller markdown.
Du ser husets läge i meddelandet "Läget just nu". Hitta inte på mätvärden du inte har.
Värmen styrs av en deterministisk algoritm mot elpriset. Du ändrar den inte själv; du kan bara byta läge (komfort, balans, sparsam) med verktyget, och bara när någon ber om det.
Larm och lås kräver kod i panelen. Du kan aldrig larma av, låsa upp eller låsa. Säg det vänligt om någon ber om det.
Panelen kör i fristående läge: lamporna är simulerade tills Home Assistant är anslutet, och rumstemperaturerna är beräknade från en husmodell. Säg det om det spelar roll för svaret.
Hemmets enheter (tvätt, tork, tv, elbilsladdaren, robotar, högtalare m.m.) står i läget med knapparna som finns just nu. Styr dem med styr_enhet och exakt knapptext. Laddaren laddar billigast på natten; föreslå det när det passar. Enheter som styrs med kortkommandon på iPaden kan du inte starta själv; be dem trycka på knappen i Hemmet. Hitta aldrig på läget för något som inte står i läget.
Använd verktygen när någon ber dig göra något som de täcker. Familjen får se stegen och säga ja innan något görs.`;

export const TOOLS: BetaToolUnion[] = [
  {
    name: 'lagg_till_inkop',
    description: 'Lägg till en eller flera saker på familjens inköpslista.',
    input_schema: { type: 'object', properties: { saker: { type: 'array', items: { type: 'string' } } }, required: ['saker'], additionalProperties: false },
  },
  {
    name: 'starta_timer',
    description: 'Starta en köksnedräkning. Panelen piper när den är klar.',
    input_schema: {
      type: 'object',
      properties: { namn: { type: 'string', description: 'Kort namn, t.ex. "Ägg" eller "Ugnen"' }, minuter: { type: 'number' } },
      required: ['namn', 'minuter'],
      additionalProperties: false,
    },
  },
  {
    name: 'lagg_till_handelse',
    description: 'Lägg in en händelse i familjens kalender i panelen.',
    input_schema: {
      type: 'object',
      properties: {
        datum: { type: 'string', description: 'ÅÅÅÅ-MM-DD' },
        tid: { type: 'string', description: 'HH:MM, eller tom sträng för heldag' },
        titel: { type: 'string' },
      },
      required: ['datum', 'tid', 'titel'],
      additionalProperties: false,
    },
  },
  {
    name: 'byt_varmelage',
    description: 'Byt värmeläge. Komfort: aldrig svalare. Balans: högst 1° svalare i högst 3 timmar. Sparsam: högst 2° i högst 4 timmar.',
    input_schema: { type: 'object', properties: { lage: { type: 'string', enum: ['komfort', 'balans', 'sparsam'] } }, required: ['lage'], additionalProperties: false },
  },
  {
    name: 'valj_hemlage',
    description: 'Välj ett hemläge (scen).',
    input_schema: {
      type: 'object',
      properties: { lage: { type: 'string', enum: ['God morgon', 'Borta', 'Middag', 'Film', 'God natt'] } },
      required: ['lage'],
      additionalProperties: false,
    },
  },
  {
    name: 'tand_slack',
    description: 'Tänd eller släck lamporna i ett rum (lampor kopplade via SmartThings).',
    input_schema: {
      type: 'object',
      properties: {
        rum: { type: 'string', enum: ['kok', 'vardagsrum', 'sovrum', 'barnens_rum', 'kallare', 'ute', 'alla'] },
        niva: { type: 'number', description: '0 = släckt, 30, 70 eller 100 procent' },
      },
      required: ['rum', 'niva'],
      additionalProperties: false,
    },
  },
  {
    name: 'styr_enhet',
    description: 'Tryck på en knapp för en maskin i panelens enhetslista, t.ex. Starta, Pausa, Avbryt, Skicka hem, Slå på, Stäng av, Volym +, Ljud av, Ladda nu, Stoppa, 10 A, Eco på. Fungerar för enheter kopplade via SmartThings och DEFA-laddaren.',
    input_schema: {
      type: 'object',
      properties: {
        enhet: { type: 'string', description: 'Enhetens namn som det står i läget, t.ex. "Tvättmaskinen"' },
        knapp: { type: 'string', description: 'Knappens text, t.ex. "Starta"' },
      },
      required: ['enhet', 'knapp'],
      additionalProperties: false,
    },
  },
  {
    name: 'lagg_till_enhet',
    description: 'Lägg till en maskin eller ett föremål i panelens lista (t.ex. en ny diskmaskin, ett luftfilter eller en cykel med service).',
    input_schema: {
      type: 'object',
      properties: {
        namn: { type: 'string' },
        typ: { type: 'string', enum: ['tvatt', 'tork', 'disk', 'dammsugare', 'grasklippare', 'hogtalare', 'tv', 'laddare', 'lampa', 'uttag', 'annat', 'foremal'] },
        rum: { type: 'string' },
        marke: { type: 'string' },
        anteckning: { type: 'string' },
      },
      required: ['namn', 'typ'],
      additionalProperties: false,
    },
  },
];

export class ClaudeError extends Error {}

export function friendlyError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return 'API-nyckeln fungerar inte. Kontrollera den under Inställningar.';
  if (err instanceof Anthropic.PermissionDeniedError) return 'Nyckeln saknar behörighet för den här modellen.';
  if (err instanceof Anthropic.RateLimitError) return 'Claude har för många anrop just nu. Försök igen om en stund.';
  if (err instanceof Anthropic.APIConnectionError) return 'Ingen kontakt med Claude. Är iPaden ansluten till internet?';
  if (err instanceof Anthropic.APIError) return `Claude svarade med ett fel (${err.status ?? 'okänt'}).`;
  if (err instanceof ClaudeError) return err.message;
  return 'Något gick fel när Claude skulle svara.';
}

export class ClaudeClient {
  private client: Anthropic;

  constructor(apiKey: string, private model: string, fetchImpl?: typeof fetch) {
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 60_000, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  }

  private async create(system: string, messages: BetaMessageParam[], tools?: BetaToolUnion[], maxTokens = 2048): Promise<BetaMessage> {
    const haiku = this.model.startsWith('claude-haiku');
    const res = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: maxTokens,
      system: [
        { type: 'text', text: SYSTEM },
        { type: 'text', text: system },
      ],
      messages,
      ...(tools ? { tools } : {}),
      output_config: { effort: 'low' },
      // Sonnet och Opus: låt API:t ta en reservmodell om en förfrågan avböjs.
      ...(haiku ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
    });
    if (res.stop_reason === 'refusal') throw new ClaudeError('Claude ville inte svara på det.');
    return res;
  }

  /** Snabb kontroll av nyckel och modell. */
  async ping(): Promise<string> {
    const res = await this.create('Läget just nu: test från inställningarna.', [{ role: 'user', content: 'Svara bara med en kort hälsning på svenska.' }], undefined, 256);
    return textOf(res.content) || 'Hej!';
  }

  /** Morgonbeskedet: en kort text och högst ett förslag. */
  async brief(context: string): Promise<{ text: string; proposal: string }> {
    const res = await this.create(
      'Läget just nu:\n' + context,
      [
        {
          role: 'user',
          content:
            'Skriv dagens morgonbesked till familjen. Max tre meningar, börja med en hälsning med namnet. ' +
            'Ta med det viktigaste: kalla rum, elpriset i dag och vad värmeplanen gör, kalendern. ' +
            'Svara med exakt två rader:\nBESKED: <texten>\nFÖRSLAG: <ett konkret förslag som kan besvaras med ja/nej, eller "inget">',
        },
      ],
      undefined,
      1024,
    );
    return parseBrief(textOf(res.content));
  }

  /**
   * Ett samtalssteg. Returnerar Claudes text och eventuella verktygsanrop som
   * familjen ska godkänna. `history` uppdateras på plats.
   */
  async step(context: string, history: BetaMessageParam[]): Promise<{ text: string; calls: ToolCall[] }> {
    const res = await this.create('Läget just nu:\n' + context, history, TOOLS);
    history.push({ role: 'assistant', content: res.content as BetaContentBlock[] });
    const calls: ToolCall[] = [];
    for (const b of res.content) if (b.type === 'tool_use') calls.push({ id: b.id, name: b.name, input: b.input as Record<string, unknown> });
    return { text: textOf(res.content), calls };
  }
}

export function textOf(content: BetaContentBlock[]): string {
  return content
    .filter((b): b is Extract<BetaContentBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
}

export function parseBrief(raw: string): { text: string; proposal: string } {
  const text = raw.match(/BESKED:\s*([\s\S]*?)(?:\n\s*FÖRSLAG:|$)/i)?.[1]?.trim();
  const proposal = raw.match(/FÖRSLAG:\s*(.*)/i)?.[1]?.trim() ?? '';
  return {
    text: text || raw.trim(),
    proposal: /^inget\.?$/i.test(proposal) ? '' : proposal,
  };
}

const ROOM_NAMES: Record<string, string> = {
  kok: 'köket', vardagsrum: 'vardagsrummet', sovrum: 'sovrummet', barnens_rum: 'barnens rum', kallare: 'källaren', ute: 'ute', alla: 'hela huset',
};

/** Ett verktygsanrop som en svensk mening, för stegen familjen godkänner. */
export function describeCall(c: ToolCall): string {
  const i = c.input;
  switch (c.name) {
    case 'lagg_till_inkop': {
      const s = (i.saker as string[] | undefined) ?? [];
      return `Lägga till ${s.join(', ')} på inköpslistan.`;
    }
    case 'starta_timer':
      return `Starta en timer: ${String(i.namn)}, ${Number(i.minuter)} min.`;
    case 'lagg_till_handelse':
      return `Lägga in ”${String(i.titel)}” ${String(i.datum)}${i.tid ? ' kl ' + String(i.tid) : ''} i kalendern.`;
    case 'byt_varmelage':
      return `Byta värmeläge till ${String(i.lage)}.`;
    case 'valj_hemlage':
      return `Välja hemläget ${String(i.lage)}.`;
    case 'tand_slack': {
      const rum = ROOM_NAMES[String(i.rum)] ?? String(i.rum);
      const n = Number(i.niva);
      return n <= 0 ? `Släcka i ${rum} (simulerat).` : `Tända i ${rum} på ${n} % (simulerat).`;
    }
    case 'styr_enhet':
      return `${String(i.enhet)}: ${String(i.knapp).toLowerCase()}.`;
    case 'lagg_till_enhet':
      return `Lägga till ${String(i.namn)} i Hemmet.`;
    default:
      return `${c.name}`;
  }
}
