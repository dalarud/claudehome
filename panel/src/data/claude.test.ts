import { describe, expect, it } from 'vitest';
import { ClaudeClient, friendlyError } from './claude';

interface Seen { url: string; headers: Record<string, string>; body: Record<string, unknown> }

function fake(reply: unknown, status = 200) {
  const seen: Seen[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    seen.push({ url: String(input), headers, body: JSON.parse(String(init?.body ?? '{}')) });
    return new Response(JSON.stringify(reply), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { f, seen };
}

const msg = (content: unknown[], stop = 'end_turn') => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content, stop_reason: stop, stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 },
});

describe('Claude från webbläsaren', () => {
  it('skickar rätt headers och modell, och tolkar verktygsanrop', async () => {
    const { f, seen } = fake(msg([{ type: 'text', text: 'Jag lägger till det.' }, { type: 'tool_use', id: 'tu_1', name: 'lagg_till_inkop', input: { saker: ['mjölk'] } }], 'tool_use'));
    const c = new ClaudeClient('sk-ant-test', 'claude-haiku-5-5', f);
    const history = [{ role: 'user' as const, content: 'Köp mjölk' }];
    const r = await c.step('Tid: nu', history);
    expect(r.calls).toEqual([{ id: 'tu_1', name: 'lagg_till_inkop', input: { saker: ['mjölk'] } }]);
    expect(r.text).toBe('Jag lägger till det.');
    expect(history).toHaveLength(2);
    const s = seen[0];
    expect(s.url).toMatch(/\/v1\/messages/);
    // SDK 1.x skickar nyckeln som Bearer-token.
    expect(s.headers.authorization).toBe('Bearer sk-ant-test');
    expect(s.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(s.body.model).toBe('claude-haiku-5-5');
    expect(s.body.output_config).toEqual({ effort: 'medium' });
    expect(s.body.fallbacks).toBeUndefined();
    expect((s.body.tools as unknown[]).length).toBe(17);
  });

  it('Sonnet och Opus får reservmodell vid avböjda svar', async () => {
    const { f, seen } = fake(msg([{ type: 'text', text: 'BESKED: God morgon.\nFÖRSLAG: inget' }]));
    const b = await new ClaudeClient('k', 'claude-opus-5-5', f).brief('x');
    expect(b).toEqual({ text: 'God morgon.', proposal: '' });
    expect(seen[0].body.fallbacks).toBe('default');
    expect(seen[0].headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
  });

  it('fel nyckel ger ett begripligt svenskt fel', async () => {
    const { f } = fake({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401);
    const err = await new ClaudeClient('fel', 'claude-haiku-5-5', f).ping().catch((e) => e);
    expect(friendlyError(err)).toMatch(/API-nyckeln fungerar inte/);
  });

  it('avböjt svar blir ett fel', async () => {
    const { f } = fake(msg([], 'refusal'));
    const err = await new ClaudeClient('k', 'claude-haiku-5-5', f).ping().catch((e) => e);
    expect(friendlyError(err)).toBe('Claude ville inte svara på det.');
  });
});

describe('Claude gör recept enklare', () => {
  it('läser svaret som JSON och tål text runt omkring', async () => {
    const { tolkaKureratRecept } = await import('./claude');
    const r = tolkaKureratRecept('Här är receptet:\n{"namn":"Saffransbullar","portioner":16,"ingredienser":["# Degen","2,5 dl mjölk"],"steg":[{"rubrik":"Degen","text":"Smält smöret."},"Låt jäsa 40 minuter."],"tips":"Degen jäser två gånger."}');
    expect(r).toMatchObject({ namn: 'Saffransbullar', portioner: 16, ingredienser: ['# Degen', '2,5 dl mjölk'], steg: [{ rubrik: 'Degen', text: 'Smält smöret.' }, { text: 'Låt jäsa 40 minuter.' }] });
    expect(tolkaKureratRecept('{"namn":"x","ingredienser":[],"steg":[]}')).toBeNull();
    expect(tolkaKureratRecept('inget json')).toBeNull();
  });
});

describe('Claude läser det som delats', () => {
  it('kalender: riktiga datum, tider som HH:MM, felaktiga poster bort', async () => {
    const { tolkaTolkning } = await import('./claude');
    const t = tolkaTolkning('{"typ":"kalender","sammanfattning":"Lucia i skolan.","handelser":[{"titel":"Luciafirande","datum":"2026-12-13","tid":"8:15","vem":"Klass 2B"},{"titel":"Utan datum","datum":"tisdag"},{"titel":"Julavslutning","datum":"2026-12-19"}]}');
    expect(t).toEqual({ typ: 'kalender', sammanfattning: 'Lucia i skolan.', handelser: [{ titel: 'Luciafirande', datum: '2026-12-13', tid: '08:15', vem: 'Klass 2B' }, { titel: 'Julavslutning', datum: '2026-12-19' }] });
    expect(tolkaTolkning('{"typ":"kalender","handelser":[]}')).toEqual({ typ: 'lapp' });
  });
  it('instruktion, plats och lapp', async () => {
    const { tolkaTolkning, tolkaUppgift } = await import('./claude');
    expect(tolkaTolkning('{"typ":"instruktion","namn":"Avkalka kaffebryggaren","minuter":30,"behover":["1 dl ättika"],"steg":["Häll i ättikan.",{"text":"Låt stå i 15 minuter."}],"tips":"Följ manualen."}')).toMatchObject({
      typ: 'instruktion', namn: 'Avkalka kaffebryggaren', minuter: 30, behover: ['1 dl ättika'], steg: [{ text: 'Häll i ättikan.' }, { text: 'Låt stå i 15 minuter.' }],
    });
    expect(tolkaTolkning('{"typ":"plats","namn":"Elmia","adress":"Elmiavägen, Jönköping","nar":"2026-12-21T10:00"}')).toEqual({ typ: 'plats', namn: 'Elmia', adress: 'Elmiavägen, Jönköping', nar: '2026-12-21T10:00' });
    expect(tolkaTolkning('{"typ":"lapp"}')).toEqual({ typ: 'lapp' });
    expect(tolkaTolkning('nej')).toBeNull();
    expect(tolkaUppgift(new Date(2026, 11, 20), 'kalender')).toMatch(/2026-12-20.*letar efter datum/s);
  });
});
