// Hemmets kalender som en iCalendar-fil, så att telefonernas Kalender kan prenumerera på
// det som läggs in på panelen (webcal://…/hem/g/:nyckel/kalender.ics). Tider är lokala
// (svensk tid i telefonen), utan tidszon, och heldagar är datum.

export type HemmetsHandelse = { id: string; date: string; time?: string; end?: string; plats?: string; title: string; /** Familjemedlemmarnas id. */ vem?: string[] };

/** "Alma", "Alma och Erik", "Alma, Erik och Sara". */
export function namnLista(n: string[]): string {
  return n.length < 2 ? (n[0] ?? '') : `${n.slice(0, -1).join(', ')} och ${n[n.length - 1]}`;
}

/** Rubriken med vem det gäller, så att det syns i telefonens kalender: "Tandläkaren (Alma)". */
export function rubrikMedVem(titel: string, namn: string[]): string {
  const t = titel.trim();
  const saknas = namn.filter((x) => !new RegExp(`(^|[^\\p{L}])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'iu').test(t));
  return saknas.length ? `${t} (${namn.join(', ')})` : t;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const dag = (d: string) => d.replace(/-/g, '');
const tid = (t: string) => t.replace(':', '') + '00';

/** Rader längre än 75 byte viks (RFC 5545). */
function vik(rad: string): string {
  const ut: string[] = [];
  let rest = rad;
  while (new TextEncoder().encode(rest).length > 74) {
    let n = 74;
    while (new TextEncoder().encode(rest.slice(0, n)).length > 74) n--;
    ut.push(rest.slice(0, n));
    rest = ' ' + rest.slice(n);
  }
  ut.push(rest);
  return ut.join('\r\n');
}

function nastaDag(d: string): string {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}

function plusEnTimme(t: string): string {
  const [h, m] = t.split(':').map(Number);
  return `${String(Math.min(23, h + 1)).padStart(2, '0')}:${String(h >= 23 ? 59 : m).padStart(2, '0')}`;
}

/** namn: familjemedlemmarnas namn per id, så att varje händelse visar vem den gäller. */
export function ics(handelser: HemmetsHandelse[], nu: Date, namn = 'Hemmet', vemNamn: Record<string, string> = {}): string {
  const stamp = nu.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const rader = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Claude Home//Hemmet//SV', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(namn)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M'];
  const vem = (e: HemmetsHandelse) => (e.vem ?? []).map((id) => vemNamn[id]).filter((x): x is string => !!x);
  for (const e of handelser) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || !e.title.trim()) continue;
    const t = e.time && /^\d{2}:\d{2}$/.test(e.time) ? e.time : '';
    const slut = t && e.end && /^\d{2}:\d{2}$/.test(e.end) && e.end > t ? e.end : t ? plusEnTimme(t) : '';
    rader.push(
      'BEGIN:VEVENT',
      `UID:${e.id.replace(/[^\w-]/g, '')}@claude-home`,
      `DTSTAMP:${stamp}`,
      ...(t ? [`DTSTART:${dag(e.date)}T${tid(t)}`, `DTEND:${dag(e.date)}T${tid(slut)}`] : [`DTSTART;VALUE=DATE:${dag(e.date)}`, `DTEND;VALUE=DATE:${dag(nastaDag(e.date))}`]),
      `SUMMARY:${esc(rubrikMedVem(e.title, vem(e)))}`,
      ...(e.plats ? [`LOCATION:${esc(e.plats)}`] : []),
      ...(vem(e).length ? [`DESCRIPTION:${esc(`Gäller ${namnLista(vem(e))}.`)}`] : []),
      'END:VEVENT',
    );
  }
  rader.push('END:VCALENDAR');
  return rader.map(vik).join('\r\n') + '\r\n';
}
