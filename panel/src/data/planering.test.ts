import { describe, expect, it } from 'vitest';
import { block, byggDagar, heldagsband, dagNamn, enkelPlan, helgdagar, utanUtlandskaHelgdagar, krockar, medKopplingar, namnITitel, komIhag, komIhagText, namnKandidater, medHandelser, planFakta, planNyckel, punktensHandelser, rubrikFor, timmar, tolkaNy, tolkaPlan, tolkaSvar, type PlanEvent } from './planering';

const nu = new Date(2026, 11, 21, 9, 0); // måndag 21/12
const ev = (date: string, time: string, title: string, vem: string[] = [], extra: Partial<PlanEvent> = {}): PlanEvent => ({ date, time, title, vem, fran: 'panel', ...extra });

describe('planeringen', () => {
  it('bygger fjorton dagar från i dag, heldagar först', () => {
    const d = byggDagar([ev('2026-12-22', '18:00', 'Träning'), ev('2026-12-22', '', 'Lov')], nu);
    expect(d).toHaveLength(14);
    expect(d[0].date).toBe('2026-12-21');
    expect(d[1].events.map((e) => e.title)).toEqual(['Lov', 'Träning']);
  });

  it('namnger dagarna', () => {
    expect(dagNamn('2026-12-21', nu)).toBe('i dag');
    expect(dagNamn('2026-12-22', nu, true)).toBe('I morgon');
    expect(dagNamn('2026-12-24', nu)).toBe('torsdag 24/12');
  });

  it('hittar krockar för samma person men inte för olika', () => {
    const [d] = byggDagar(
      [
        ev('2026-12-21', '17:00', 'Fotboll', ['Alma'], { end: '18:30' }),
        ev('2026-12-21', '18:00', 'Pianolektion', ['Alma']),
        ev('2026-12-21', '17:30', 'Simning', ['Sara']),
      ],
      nu,
      1,
    );
    const k = krockar(d);
    expect(k).toHaveLength(1);
    expect(k[0].vem).toEqual(['Alma']);
  });

  it('räknar inte två saker utan namn, eller samma sak från två kalendrar, som krock', () => {
    const [d] = byggDagar(
      [ev('2026-12-21', '08:15', 'Luciafirande i aulan'), ev('2026-12-21', '08:30', 'Lucia för Alma'), ev('2026-12-21', '10:00', 'Julavslutning', ['Erik']), ev('2026-12-21', '10:00', 'Julavslutning · Kyrkan')],
      nu,
      1,
    );
    expect(krockar(d)).toEqual([]);
  });

  it('räknar hela familjen som alla', () => {
    const [d] = byggDagar([ev('2026-12-21', '17:00', 'Julmiddag'), ev('2026-12-21', '17:30', 'Simning', ['Sara'])], nu, 1);
    expect(krockar(d)[0].vem).toEqual(['Sara']);
  });

  it('ger överblick, krockar och förberedelser utan Claude', () => {
    const dagar = byggDagar(
      [ev('2026-12-22', '17:00', 'Fotboll', ['Alma']), ev('2026-12-22', '17:30', 'Kalas', ['Alma']), ev('2026-12-23', '10:00', 'Lucia', ['Sara'], { notering: 'ta med lussebulle' })],
      nu,
    );
    const p = enkelPlan(dagar, nu);
    expect(p.overblick).toContain('3 saker');
    expect(p.punkter.map((x) => x.typ)).toEqual(['krock', 'forbered']);
    expect(p.punkter[1].text).toContain('lussebulle');
  });

  it('skriver fakta med vem, plats och kom ihåg', () => {
    const f = planFakta(byggDagar([ev('2026-12-21', '17:00', 'Fotboll', ['Alma'], { plats: 'Råslätt', notering: 'benskydd' })], nu, 2), nu, ['Alma', 'Erik']);
    expect(f).toContain('17:00 Fotboll [Alma] @ Råslätt (kom ihåg: benskydd)');
    expect(f).toContain('Familjen: Alma, Erik.');
    expect(f).toContain('inget inbokat');
  });

  it('tolkar Claudes plan och slänger det ogiltiga', () => {
    const p = tolkaPlan(
      'Här: {"overblick":"Lugn vecka.","punkter":[{"dag":"2026-12-22","typ":"handla","text":"Köp saffran.","handling":{"typ":"handla","saker":["saffran",""]}},{"typ":"konstig","text":"Ta det lugnt."},{"text":""},{"typ":"forbered","text":"Påminn Alma.","handling":{"typ":"handelse","datum":"2026-12-22","tid":"9:00","titel":"Packa väskan","vem":["Alma"]}}]}',
    );
    expect(p?.overblick).toBe('Lugn vecka.');
    expect(p?.punkter).toHaveLength(3);
    expect(p?.punkter[0].handling).toEqual({ typ: 'handla', saker: ['saffran'] });
    expect(p?.punkter[1].typ).toBe('tips');
    expect(p?.punkter[2].handling).toEqual({ typ: 'handelse', datum: '2026-12-22', tid: '09:00', titel: 'Packa väskan', vem: ['Alma'] });
    expect(tolkaPlan('inget json')).toBeNull();
  });

  it('ger samma nyckel för samma kalender', () => {
    const a = byggDagar([ev('2026-12-22', '17:00', 'Fotboll')], nu);
    const b = byggDagar([ev('2026-12-22', '17:00', 'Fotboll')], nu);
    const c = byggDagar([ev('2026-12-22', '17:30', 'Fotboll')], nu);
    expect(planNyckel(a)).toBe(planNyckel(b));
    expect(planNyckel(a)).not.toBe(planNyckel(c));
  });
});

describe('tidslinjen', () => {
  it('lägger överlappande block sida vid sida', () => {
    const b = block([ev('2026-12-21', '17:00', 'A', [], { end: '18:30' }), ev('2026-12-21', '18:00', 'B'), ev('2026-12-21', '20:00', 'C')]);
    expect(b.map((x) => [x.e.title, x.kol, x.antal])).toEqual([['A', 0, 2], ['B', 1, 2], ['C', 0, 1]]);
  });

  it('visar helgdagar en gång, svenska först', () => {
    const [d] = byggDagar(
      [ev('2026-12-25', '', 'Christmas Day', [], { kalender: 'Holidays in Italy', fran: 'telefon' }), ev('2026-12-25', '', 'Juldagen', [], { kalender: 'Svenska helgdagar', fran: 'telefon' }), ev('2026-12-25', '', 'juldagen', [], { kalender: 'Helgdagar i Sverige', fran: 'telefon' }), ev('2026-12-25', '', 'Semester')],
      new Date(2026, 11, 25),
      1,
    );
    expect(helgdagar(d)).toEqual(['Juldagen', 'Christmas Day']);
    expect(planFakta([d], new Date(2026, 11, 25), [])).toContain('[helgdag: Juldagen, Christmas Day]');
  });

  it('visar 7–21 och mer om något ligger utanför', () => {
    expect(timmar(byggDagar([ev('2026-12-21', '06:30', 'Flyg', [], { end: '22:15' })], nu, 1))).toEqual({ fran: 6, till: 23 });
    expect(timmar(byggDagar([], nu, 1))).toEqual({ fran: 7, till: 21 });
  });

  it('tar bort andra länders helgdagar när det finns en svensk', () => {
    const h = (t: string, k: string) => ev('2026-12-25', '', t, [], { kalender: k, fran: 'telefon' });
    expect(utanUtlandskaHelgdagar([h('Juldagen', 'Svenska helgdagar'), h('Natale', 'Helgdagar i Italien'), ev('2026-12-25', '', 'Semester')]).map((e) => e.title)).toEqual(['Juldagen', 'Semester']);
    expect(utanUtlandskaHelgdagar([h('Natale', 'Helgdagar i Italien')])).toHaveLength(1);
  });

  it('läser svar med kodstaket, text efteråt och avslutande kommatecken', () => {
    const p = tolkaPlan('```json\n{"overblick":"Lugnt.","punkter":[{"typ":"tips","text":"Baka {gärna} i kväll.",},],}\n```\nHoppas det hjälper! {inte json}');
    expect(p?.overblick).toBe('Lugnt.');
    expect(p?.punkter[0].text).toBe('Baka {gärna} i kväll.');
  });

  it('läser Claudes lediga tid och slänger det som inte går ihop', () => {
    const p = tolkaPlan('{"overblick":"x","punkter":[],"ledigt":[{"dag":"2026-12-25","fran":"15:00","till":"20:00","vem":[],"text":"Juldagen, inget efter julbordet"},{"dag":"2026-12-26","fran":"18:00","till":"17:00"},{"dag":"x","fran":"10:00","till":"11:00"}]}');
    expect(p?.ledigt).toEqual([{ dag: '2026-12-25', s: 900, slut: 1200, vem: [], text: 'Juldagen, inget efter julbordet' }]);
  });
});

describe('heldagar som band', () => {
  it('slår ihop samma heldag över flera dagar och packar raderna', () => {
    const d = byggDagar(
      [
        ...['2026-12-21', '2026-12-22', '2026-12-23'].map((x) => ev(x, '', 'Semester', ['Erik'])),
        ev('2026-12-22', '', 'Sopor'),
        ev('2026-12-23', '', 'Lov', ['Alma']),
        ev('2026-12-23', '', 'Hämta granen'),
        ev('2026-12-23', '', 'Pyssel'),
      ],
      nu,
      7,
    );
    const { band, dolda, rader } = heldagsband(d, () => true, 3);
    expect(band.map((b) => [b.e.title, b.start, b.langd, b.rad])).toEqual([
      ['Semester', 0, 3, 0],
      ['Sopor', 1, 1, 1],
      ['Hämta granen', 2, 1, 1],
      ['Lov', 2, 1, 2],
    ]);
    expect(dolda[2].map((e) => e.title)).toEqual(['Pyssel']);
    expect(rader).toBe(4);
  });
});

describe('vem gäller det', () => {
  it('hittar namn som egna ord, med genitiv', () => {
    const f = ['Alma', 'Sara', 'Erik'];
    expect(namnITitel('Fotboll Alma', f)).toEqual(['Alma']);
    expect(namnITitel('Almas pianolektion', f)).toEqual(['Alma']);
    expect(namnITitel('alma: tandläkare', f)).toEqual(['Alma']);
    expect(namnITitel('Erik och Sara på bio', f)).toEqual(['Sara', 'Erik']);
    expect(namnITitel('Palmaresa', f)).toEqual([]);
    expect(namnITitel('Almasson kommer', f)).toEqual([]);
    expect(namnITitel('Saras födelsedag', f)).toEqual(['Sara']);
  });
  it('lägger på Claudes kopplingar bara där ingen person finns', () => {
    const folk = [{ namn: 'Alma', id: 'a', farg: '#0f0' }];
    const d = [{ date: '2026-12-21', events: [ev('2026-12-21', '17:00', 'Fotboll'), ev('2026-12-21', '18:00', 'Fotboll', ['Sara'], { vemKalla: 'vald' })] }];
    const ut = medKopplingar(d, [{ titel: 'fotboll', vem: ['Alma'] }], folk);
    expect(ut[0].events[0].vem).toEqual(['Alma']);
    expect(ut[0].events[0].vemKalla).toBe('claude');
    expect(ut[0].events[1].vem).toEqual(['Sara']);
  });
  it('tolkar koppla och hittar punktens händelser', () => {
    const p = tolkaPlan('{"overblick":"x","punkter":[],"koppla":[{"titel":"Fotboll","vem":["Alma"]},{"titel":"","vem":["x"]}]}');
    expect(p?.koppla).toEqual([{ titel: 'Fotboll', vem: ['Alma'] }]);
    const d = [{ date: '2026-12-21', events: [ev('2026-12-21', '17:00', 'Fotboll'), ev('2026-12-21', '18:00', 'Pianolektion'), ev('2026-12-21', '19:00', 'Simning')] }];
    expect(punktensHandelser({ dag: '2026-12-21', text: 'Fotbollen slutar 18:30 men pianot börjar 18:00.' }, d).map((e) => e.title)).toEqual(['Fotboll', 'Pianolektion']);
  });
});

describe('rubriker och frågor', () => {
  it('kortar punktens text när Claude inte gett någon rubrik', () => {
    expect(rubrikFor({ typ: 'tips', text: 'Baka. Sedan något annat.', rubrik: 'Julbak' })).toBe('Julbak');
    expect(rubrikFor({ typ: 'tips', text: 'Hämta julgranen hos Bengtssons på förmiddagen.' })).toBe('Hämta julgranen hos Bengtssons …');
  });
  it('läser Claudes svar på en fråga', () => {
    const s = tolkaSvar('{"svar":"Söndag 13–16 är alla lediga.","handelser":[{"datum":"2026-12-27","tid":"13:00","slut":"16:00","titel":"Pulka","vem":[]},{"datum":"x","titel":"fel"}]}');
    expect(s?.svar).toBe('Söndag 13–16 är alla lediga.');
    expect(s?.handelser).toEqual([{ datum: '2026-12-27', tid: '13:00', slut: '16:00', titel: 'Pulka', vem: [] }]);
    expect(tolkaSvar('Bara text')?.handelser).toEqual([]);
  });
  it('läser Claudes ändringar och kopplar numren till händelserna', () => {
    const d = [{ date: '2026-12-22', events: [ev('2026-12-22', '10:00', 'Zoom möte', [], { fran: 'telefon', nyckel: 'k1' }), ev('2026-12-22', '14:00', 'Tandläkaren', [], { id: 'p1', end: '15:00' })] }];
    expect(planFakta(d, new Date('2026-12-21T08:00'), [], true)).toContain('#2 14:00–15:00 Tandläkaren');
    const s = tolkaSvar('{"svar":"Ok.","handelser":[],"andringar":[{"ref":1,"gor":"ta bort"},{"ref":"#2","gor":"flytta","datum":"2026-12-24","tid":"9:00"},{"ref":1,"gor":"flytta","datum":"2026-12-24"},{"ref":9,"gor":"ta bort"},{"ref":2,"gor":"radera"}]}');
    expect(s?.andringar).toEqual([{ ref: 1, gor: 'ta bort' }, { ref: 2, gor: 'flytta', datum: '2026-12-24', tid: '09:00' }, { ref: 9, gor: 'ta bort' }]);
    const m = medHandelser(s!.andringar, d);
    expect(m.map((x) => x.event?.title)).toEqual(['Zoom möte', 'Tandläkaren']);
    // Telefonens händelser kan inte flyttas härifrån.
    expect(medHandelser([{ ref: 1, gor: 'flytta', datum: '2026-12-24', tid: '' }], d)).toEqual([]);
  });
  it('tolkar återkommande händelser', () => {
    expect(tolkaNy('{"titel":"Fotboll","datum":"2026-12-28","tillDatum":"2027-03-01","tid":"17:00","slut":"18:30","vem":["Alma"],"upprepa":"vecka"}')).toEqual({ titel: 'Fotboll', datum: '2026-12-28', tillDatum: '2027-03-01', tid: '17:00', slut: '18:30', vem: ['Alma'], upprepa: 'vecka' });
    expect(tolkaNy('{"titel":"Semester","datum":"2026-12-28","tillDatum":"2027-01-03","tid":"10:00","vem":[]}')?.tid).toBe('');
  });
});

describe('namn som inte finns i familjen', () => {
  it('hittar förnamn i titlarna', () => {
    const d = [
      { date: '2026-12-22', events: [ev('2026-12-22', '', 'Julavslutning (Klassen)'), ev('2026-12-22', '', 'Hjalmar idrott'), ev('2026-12-22', '08:30', 'Sofia jobbar')] },
      { date: '2026-12-23', events: [ev('2026-12-23', '', 'Hjalmar idrott'), ev('2026-12-23', '09:00', 'Sofia jobbar'), ev('2026-12-23', '13:00', 'Arbetsterapeut. Hjalmar och Harry'), ev('2026-12-23', '15:00', 'Zoom möte inredningskurser')] },
      { date: '2026-12-25', events: [ev('2026-12-25', '', 'Christmas Day', [], { kalender: 'Helgdagar i Italien' }), ev('2026-12-25', '10:15', 'Erik jobbar')] },
    ];
    expect(namnKandidater(d, ['Erik'])).toEqual(['Harry', 'Hjalmar', 'Sofia']);
  });
});

describe('kom ihåg kvällen före', () => {
  it('samlar Kom ihåg, Claudes förberedelser, tidig start och heldagar som börjar', () => {
    const nu = new Date('2026-12-21T19:00');
    const d = [
      { date: '2026-12-21', events: [ev('2026-12-21', '', 'Semester', ['Erik'])] },
      { date: '2026-12-22', events: [ev('2026-12-22', '08:00', 'Luciafirande', ['Sara'], { notering: 'ljus och lussebulle' }), ev('2026-12-22', '', 'Semester', ['Erik']), ev('2026-12-22', '', 'Jullov', ['Alma'])] },
    ];
    const plan = { overblick: '', punkter: [{ dag: '2026-12-21', typ: 'forbered' as const, text: 'Packa gympapåsen i kväll.' }, { dag: '2026-12-25', typ: 'handla' as const, text: 'Senare.' }] };
    const k = komIhag(d, plan, nu)!;
    expect(k.dag).toBe('2026-12-22');
    expect(k.rader.map((r) => r.kalla)).toEqual(['notering', 'claude', 'tidigt', 'heldag']);
    expect(k.rader[3].text).toBe('Jullov börjar');
    expect(komIhagText(k)).toContain('Sara: Luciafirande 08:00: ljus och lussebulle.');
    expect(komIhag([{ date: '2026-12-22', events: [ev('2026-12-22', '10:00', 'Möte')] }], null, nu)).toBeNull();
  });
});
