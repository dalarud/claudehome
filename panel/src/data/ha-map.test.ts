import { describe, expect, it } from 'vitest';
import { deg, mmss, parseDuration } from './format';
import { mapAlarm, mapAll, mapHeat, mapHealth, mapSecurity, mapUsage, nearestLevel, nowItem, type Ents } from './ha-map';
import { splitReply } from './ha';
import type { PanelConfig } from './config';

const e = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id, state, attributes });

const cfg: PanelConfig = {
  outdoor: 'sensor.ute',
  alarm: 'alarm_control_panel.hemmet',
  plan: 'sensor.claude_home_varmeplan',
  journal: 'sensor.claude_home_dagbok',
  brief: 'sensor.claude_home_morgonbesked',
  heatMode: 'input_select.claude_home_varmelage',
  sceneSelect: 'input_select.claude_home_hemlage',
  home: { heatRooms: ['vardagsrum', 'sovrum'], lights: ['light.kok'] },
  rooms: [
    { key: 'vardagsrum', name: 'Vardagsrum', temperature: 'sensor.vr', lights: ['light.kok'] },
    { key: 'sovrum', name: 'Sovrum', temperature: 'sensor.sov', warmBelow: 19 },
  ],
  security: {
    locks: [{ entity: 'lock.altan', name: 'Altandörren' }],
    windows: ['binary_sensor.sovrum_fonster'],
    leak: ['binary_sensor.lacka'],
  },
};

const ents: Ents = Object.fromEntries(
  [
    e('sensor.ute', '-2.4'),
    e('alarm_control_panel.hemmet', 'armed_home'),
    e('sensor.vr', '21.04'),
    e('sensor.sov', '16.2'),
    e('light.kok', 'on', { friendly_name: 'Kök', brightness: 178 }),
    e('lock.altan', 'unlocked'),
    e('binary_sensor.sovrum_fonster', 'on', { friendly_name: 'Sovrumsfönster' }),
    e('binary_sensor.lacka', 'off'),
    e('input_select.claude_home_varmelage', 'Balans', { options: ['Komfort', 'Balans', 'Sparsam'] }),
    e('input_select.claude_home_hemlage', 'Ingen', { options: ['Ingen', 'God morgon', 'Film'] }),
    e('sensor.claude_home_morgonbesked', '2026-12-16T06:30', { text: 'God morgon.', forslag: 'Höja kurvan till 39?' }),
    e('sensor.claude_home_varmeplan', '-1.0', {
      start_hour: 17, codes: 'sssnnnn', day_codes: 'nvvvpppsnnnnnnppnsssnnnn', day_prices: Array.from({ length: 24 }, (_, i) => i * 10),
      text: 'Elen kostar över 3 kr/kWh i kväll.', status: 'aktiv', writes_to_pump: false, cost_kr: 35, baseline_kr: 55, month_saved_kr: 120,
      rooms: [{ key: 'sovrum', name: 'Sovrum', rule: 'Mål 19° på natten' }],
    }),
    e('sensor.claude_home_dagbok', '1', { entries: [{ id: 'x', t: '17:00', text: 'Skuggläge: värmen sänktes 1,0°.', who: 'Claude Home', canUndo: true }] }),
    e('sensor.vp_batteri', '12', { device_class: 'battery', unit_of_measurement: '%', friendly_name: 'Rökdetektor hall batteri' }),
  ].map((x) => [x.entity_id, x]),
);

const now = new Date('2026-12-16T17:20:00');
const extras = { calendarToday: [], calendarTomorrow: [], shopping: [], answered: {} };

describe('format', () => {
  it('svenska grader och tider', () => {
    expect(deg(20.5)).toBe('20,5°');
    expect(deg(-2)).toBe('−2°');
    expect(deg(null)).toBe('–');
    expect(mmss(760)).toBe('12:40');
    expect(parseDuration('0:12:40')).toBe(760);
  });
});

describe('ha-map', () => {
  it('larmlägen', () => {
    expect(mapAlarm('armed_home')).toBe('armed_night');
    expect(mapAlarm('triggered')).toBe('triggered');
    expect(mapAlarm(undefined)).toBe('unknown');
  });

  it('ljusnivå avrundas till panelens steg', () => {
    expect(nearestLevel(0)).toBe(0);
    expect(nearestLevel(48)).toBe(30);
    expect(nearestLevel(62)).toBe(70);
    expect(nearestLevel(95)).toBe(100);
  });

  it('pågår nu hoppar över det som är av', () => {
    expect(nowItem(e('media_player.kok', 'off'), 'Musik', undefined, now)).toBeNull();
    expect(nowItem(e('sensor.tvatt', '42', { unit_of_measurement: 'min' }), 'Tvätten', 'x', now)?.value).toBe('42 min');
  });

  it('hela tillståndet', () => {
    const s = mapAll(ents, cfg, extras, now);
    expect(s.outdoor).toBe(-2.4);
    expect(s.alarm).toBe('armed_night');
    expect(s.homeHeat?.main).toBe('21°');
    expect(s.homeHeat?.rows[0]).toEqual({ name: 'Sovrum', value: '16°', warm: true });
    expect(s.homeLights?.[0]).toMatchObject({ id: 'light.kok', on: true, level: 70 });
    expect(s.brief?.proposal).toBe('Höja kurvan till 39?');
    expect(s.scenes).toEqual(['God morgon', 'Film']);
    expect(s.scene).toBeNull();
    expect(s.journal?.[0].canUndo).toBe(true);
    expect(s.rooms?.[0].level).toBe(70);
  });

  it('värmeplanen visar hela dygnet och skuggläget', () => {
    const h = mapHeat(ents['sensor.claude_home_varmeplan'], ents['input_select.claude_home_varmelage'], ents, cfg, now);
    expect(h.codes).toHaveLength(24);
    expect(h.codes.slice(17, 20)).toBe('sss');
    expect(h.prices[23]).toBe(230);
    expect(h.mode).toBe('balans');
    expect(h.shadow).toBe(true);
    expect(h.approved).toBe(true);
    expect(h.savedMonth).toBe(120);
    expect(h.rooms[0]).toMatchObject({ name: 'Sovrum', now: '16°' });
  });

  it('värmeplanen saknas → förklaring i stället för krasch', () => {
    const h = mapHeat(undefined, undefined, {}, cfg, now);
    expect(h.text).toMatch(/saknas/);
    expect(h.prices.every((p) => p === null)).toBe(true);
  });

  it('trygghet: olåst och öppet syns', () => {
    const sec = mapSecurity(ents, cfg);
    expect(sec.checks.filter((c) => !c.ok).map((c) => c.action)).toEqual(['Lås', 'Påminn mig']);
    expect(sec.groups.find((g) => g.label === 'Vattenläckage')?.value).toBe('Torrt');
  });

  it('husets hälsa hittar lågt batteri', () => {
    const h = mapHealth(ents, []);
    expect(h.issues[0].text).toBe('Rökdetektor hall har lite batteri');
    expect(h.title).toBe('En sak behöver dig. Resten fungerar.');
  });
});

describe('samtal', () => {
  it('punktlistor blir steg och frågor kräver ja', () => {
    const r = splitReply('Så här gör jag:\n- Golvlampan tänds på 30 %.\n- Tv:n lämnar konstläget.\nSka jag göra det?');
    expect(r.steps).toEqual(['Golvlampan tänds på 30 %.', 'Tv:n lämnar konstläget.']);
    expect(r.asks).toBe(true);
    expect(splitReply('Det är 21° i vardagsrummet.').asks).toBe(false);
  });
});

describe('mapUsage', () => {
  it('läser förslag och veckosumma från sensor.claude_home_forslag', () => {
    const u = mapUsage({
      entity_id: 'sensor.claude_home_forslag',
      state: '2',
      attributes: {
        learning: false,
        days: 14,
        text: 'Senaste veckan …',
        summary: { week: { el_heat: { kwh: 150, kr: 250 }, el_hw: { kwh: 32, kr: 64 } }, trend_pct: -4, hw_profile: [0, 1] },
        suggestions: [
          { id: 'rum-sank-1,0', kind: 'sanka', title: 'Sänk värmen 1°', text: 'x', kwh_year: 410, kr_year: 650, where: 'pumpen' },
          { id: 'trasig' },
        ],
        done: [{ id: 'a', title: 'A', at: '2026-12-02', effect: { pct: -6 } }],
      },
    } as never)!;
    expect(u.learning).toBe(false);
    expect(u.weekKwh).toBe(182);
    expect(u.weekKr).toBe(314);
    expect(u.suggestions).toHaveLength(1);
    expect(u.suggestions[0]).toMatchObject({ krYear: 650, where: 'pumpen', kind: 'sanka' });
    expect(u.done[0].pct).toBe(-6);
    expect(mapUsage(undefined)).toBeUndefined();
  });
});
