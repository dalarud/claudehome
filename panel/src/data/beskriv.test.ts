import { describe, expect, it } from 'vitest';
import { describePlan, parseHome } from './beskriv';

const devs = [
  { id: 'a', name: 'Tvättmaskinen' },
  { id: 'b', name: 'Robotdammsugaren' },
  { id: 'c', name: 'Nest-högtalaren' },
];

describe('parseHome', () => {
  it('förstår våningar och rum', () => {
    const p = parseHome(
      'På övervåningen har vi tre sovrum, badrummet och kontoret. Entréplanet: köket, vardagsrummet och hallen. I källaren finns tvättstugan, allrummet och ett gym.',
      devs,
    );
    expect(p.floors.map((f) => f.id)).toEqual(['over', 'entre', 'kallare']);
    expect(p.floors[0].rooms).toEqual(['Sovrum 1', 'Sovrum 2', 'Sovrum 3', 'Badrummet', 'Kontoret']);
    expect(p.floors[1].rooms).toEqual(['Köket', 'Vardagsrummet', 'Hallen']);
    expect(p.floors[2].rooms).toEqual(['Tvättstugan', 'Allrummet', 'Gym']);
  });

  it('förstår var saker står', () => {
    const p = parseHome('Tvättmaskinen står i tvättstugan. Flytta robotdammsugaren till hallen.', devs);
    expect(p.moves).toEqual([
      { deviceId: 'a', device: 'Tvättmaskinen', room: 'Tvättstugan' },
      { deviceId: 'b', device: 'Robotdammsugaren', room: 'Hallen' },
    ]);
    expect(describePlan(p)).toContain('Tvättmaskinen flyttas till Tvättstugan');
  });

  it('nya våningar som vinden', () => {
    const p = parseHome('Uppe på vinden har vi ett lekrum.', devs);
    expect(p.floors).toEqual([{ id: 'vind', name: 'Vind', rooms: ['Lekrum'] }]);
  });

  it('ignorerar text utan rum', () => {
    expect(parseHome('Vi är fyra i familjen och har en katt.', devs).floors).toEqual([]);
  });
});
