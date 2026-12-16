import { describe, expect, it } from 'vitest';
import { houseRooms } from './house';
import { defaultLayout, guessFloor, roomKey } from './layout';
import type { DeviceView, HomeState, Room } from './model';

const room = (name: string, temp: number | null): Room => ({
  key: name, name, temp, target: null, warm: false, lamps: '', lightIds: [], level: 0, media: '', playing: false, hasMedia: false,
  climate: 'Beräknat från husmodellen', status: '', summary: '',
});
const dev = (name: string, room: string, active = false): DeviceView =>
  ({ id: name, name, room, kind: 'tv', active, devices: [] } as unknown as DeviceView);

describe('huset', () => {
  it('samma rum med olika böjning', () => {
    expect(roomKey('Vardagsrummet')).toBe(roomKey('Vardagsrum'));
    expect(roomKey('Köket')).toBe(roomKey('Kök'));
    expect(roomKey('Källaren')).toBe(roomKey('Källare'));
    expect(roomKey('Tvättstugan')).toBe(roomKey('Tvättstuga'));
  });

  it('gissar våning', () => {
    expect(guessFloor('Barnens rum')).toBe('over');
    expect(guessFloor('Uppfarten')).toBe('ute');
    expect(guessFloor('Källare')).toBe('kallare');
    expect(guessFloor('Köket')).toBe('entre');
  });

  it('slår ihop temperatur och enheter, och följer familjens val av våning', () => {
    const s = { source: 'local', rooms: [room('Vardagsrum', 21), room('Sovrum', 20), room('Ute', -3)], devices: [dev('Tv', 'Vardagsrummet', true), dev('Laddaren', 'Uppfarten')] } as unknown as HomeState;
    const l = defaultLayout();
    let floors = houseRooms(s, l);
    const entre = floors.find((f) => f.floor === 'entre')!;
    expect(entre.rooms[0]).toMatchObject({ name: 'Vardagsrummet', temp: 21, estimated: true, active: 1 });
    expect(floors.find((f) => f.floor === 'ute')!.rooms.map((r) => r.name)).toEqual(['Uppfarten', 'Ute']);
    floors = houseRooms(s, { ...l, floors: { [roomKey('Sovrum')]: 'kallare' } });
    expect(floors.find((f) => f.floor === 'kallare')!.rooms[0].name).toBe('Sovrum');
  });
});
