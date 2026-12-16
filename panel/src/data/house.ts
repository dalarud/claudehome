// Huset som rum och våningar: slår ihop värmens rum (temperatur) med enheterna
// (rummet de står i) så att panelen kan rita huset. Ren logik, testbar.

import { floorOf, FLOORS, roomKey, type Floor, type Layout } from './layout';
import type { DeviceView, HomeState } from './model';
import { roomOrder } from './devices';

export interface HouseRoom {
  key: string;
  name: string;
  floor: Floor;
  temp: number | null;
  /** Temperaturen är beräknad, inte mätt. */
  estimated: boolean;
  devices: DeviceView[];
  active: number;
}

export interface HouseFloor {
  floor: Floor;
  rooms: HouseRoom[];
}

// Värmens rum heter kort ("Kök"); enheternas rum med bestämd form ("Köket").
// Namnet från enheterna används när båda finns, det är det familjen skrivit.
export function houseRooms(s: HomeState, layout: Layout): HouseFloor[] {
  const map = new Map<string, HouseRoom>();
  const get = (name: string) => {
    const key = roomKey(name);
    let r = map.get(key);
    if (!r) {
      r = { key, name, floor: floorOf(name, layout), temp: null, estimated: false, devices: [], active: 0 };
      map.set(key, r);
    }
    return r;
  };
  for (const r of s.rooms) {
    if (r.isMachines) continue;
    const h = get(r.name);
    h.temp = r.temp;
    h.estimated = /beräkn/i.test(r.climate) || s.source === 'local';
  }
  for (const d of s.devices ?? []) {
    if (d.kind === 'foremal' || !d.room) continue;
    const h = get(d.room);
    if (h.devices.length === 0 && h.name !== d.room) {
      h.name = d.room;
      h.floor = floorOf(d.room, layout);
    }
    h.devices.push(d);
    if (d.active) h.active++;
  }
  // Källaren och Ute har inte alltid något att visa; tomma rum utan temperatur hoppas över.
  const rooms = [...map.values()].filter((r) => r.devices.length || r.temp !== null);
  return FLOORS.map((floor) => ({
    floor,
    rooms: rooms.filter((r) => r.floor === floor).sort((a, b) => roomOrder(a.name, b.name)),
  })).filter((f) => f.rooms.length);
}
