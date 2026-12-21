import { describe, expect, it } from 'vitest';
import { ics, namnLista, rubrikMedVem } from './ics';

describe('Hemmets kalender som iCalendar', () => {
  const nu = new Date('2026-12-20T19:00:00Z');
  it('tider, heldagar, plats och tecken som måste skyddas', () => {
    const t = ics(
      [
        { id: 'a1', date: '2026-12-22', time: '08:15', end: '09:00', title: 'Luciafirande, klass 2B', plats: 'Aulan' },
        { id: 'a2', date: '2027-01-11', time: '', title: 'Skolan börjar' },
        { id: 'a3', date: '2026-12-23', time: '10:00', title: 'Julavslutning' },
        { id: 'x', date: 'tisdag', title: 'Inget datum' },
      ],
      nu,
    );
    expect(t.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(t).toContain('X-WR-CALNAME:Hemmet');
    expect(t).toContain('DTSTART:20261222T081500\r\nDTEND:20261222T090000');
    expect(t).toContain('SUMMARY:Luciafirande\\, klass 2B\r\nLOCATION:Aulan');
    expect(t).toContain('DTSTART;VALUE=DATE:20270111\r\nDTEND;VALUE=DATE:20270112');
    expect(t).toContain('DTSTART:20261223T100000\r\nDTEND:20261223T110000');
    expect(t).not.toContain('Inget datum');
    expect((t.match(/BEGIN:VEVENT/g) ?? []).length).toBe(3);
    expect(t.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
  it('långa rader viks', () => {
    const t = ics([{ id: 'l', date: '2026-12-24', time: '15:00', title: 'Kalle Anka och hans vänner önskar god jul, och sedan äter vi risgrynsgröt med mandel' }], nu);
    for (const rad of t.split('\r\n')) expect(new TextEncoder().encode(rad).length).toBeLessThanOrEqual(75);
    expect(t.replace(/\r\n /g, '')).toContain('risgrynsgröt med mandel');
  });

  it('visar vem händelsen gäller, i rubriken och i anteckningen', () => {
    const t = ics([{ id: 'b1', date: '2026-12-28', time: '14:00', title: 'Tandläkaren', vem: ['p1', 'p2', 'okand'] }], nu, 'Hemmet', { p1: 'Alma', p2: 'Erik' });
    expect(t).toContain('SUMMARY:Tandläkaren (Alma\\, Erik)');
    expect(t).toContain('DESCRIPTION:Gäller Alma och Erik.');
    expect(rubrikMedVem('Almas tandläkare', ['Alma'])).toBe('Almas tandläkare (Alma)');
    expect(rubrikMedVem('Alma: tandläkare', ['Alma'])).toBe('Alma: tandläkare');
    expect(namnLista(['A', 'B', 'C'])).toBe('A, B och C');
  });
});
