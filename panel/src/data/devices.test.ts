import { describe, expect, it } from 'vitest';
import { commandFromKey, defaCommand, kiaCommand, readKia, findDevice, importable, kindFromCapabilities, readDefa, readSmartThings, serviceLeft, serviceLine, suggestShortcuts, type DefaConnector, type Device } from './devices';

const now = new Date('2026-12-16T10:00:00Z');

describe('enhetsregistret', () => {
  it('gissar typ från SmartThings-förmågor', () => {
    expect(kindFromCapabilities(['washerOperatingState', 'switch'])).toBe('tvatt');
    expect(kindFromCapabilities(['dryerOperatingState'])).toBe('tork');
    expect(kindFromCapabilities(['robotCleanerMovement', 'battery'])).toBe('dammsugare');
    expect(kindFromCapabilities(['mediaPlayback', 'audioVolume'])).toBe('hogtalare');
    expect(kindFromCapabilities(['switch'], 'Frame TV')).toBe('tv');
    expect(kindFromCapabilities(['switch'])).toBe('uttag');
  });

  it('läser torktumlarens status', () => {
    const r = readSmartThings('tork', {
      components: { main: { dryerOperatingState: { machineState: { value: 'run' }, dryerJobState: { value: 'drying' }, completionTime: { value: '2026-12-16T11:15:00Z' } } } },
    }, now);
    expect(r.state).toBe('Torkar');
    expect(r.running).toBe(true);
    expect(r.doneAt?.toISOString()).toBe('2026-12-16T11:15:00.000Z');
    expect(r.controls[0].key).toBe('dryerOperatingState.setMachineState:pause');
  });

  it('säger till när fjärrstart är av', () => {
    const r = readSmartThings('tvatt', {
      components: { main: { washerOperatingState: { machineState: { value: 'stop' } }, remoteControlStatus: { remoteControlEnabled: { value: 'false' } } } },
    }, now);
    expect(r.controls).toHaveLength(0);
    expect(r.note).toMatch(/Fjärrstyrning är av/);
  });

  it('robot, högtalare och strömbrytare', () => {
    const robot = readSmartThings('dammsugare', { components: { main: { robotCleanerMovement: { robotCleanerMovement: { value: 'cleaning' } }, battery: { battery: { value: 12 } } } } }, now);
    expect(robot).toMatchObject({ state: 'Städar', running: true, warn: true });
    expect(robot.controls[0].label).toBe('Skicka hem');
    const spk = readSmartThings('hogtalare', { components: { main: { mediaPlayback: { playbackStatus: { value: 'paused' } }, audioVolume: { volume: { value: 30 } } } } }, now);
    expect(spk.controls.map((c) => c.label)).toEqual(['Spela', 'Volym ner', 'Volym upp']);
    expect(spk.note).toBe('Volym 30');
    expect(readSmartThings('uttag', { components: { main: { switch: { switch: { value: 'off' } } } } }, now).controls[0].key).toBe('switch.on');
    expect(readSmartThings('uttag', null, now).state).toBe('Ingen status');
  });

  it('gör om knappar till SmartThings-kommandon', () => {
    expect(commandFromKey('switch.on')).toEqual({ component: 'main', capability: 'switch', command: 'on' });
    expect(commandFromKey('robotCleanerMovement.setRobotCleanerMovement:homing')).toEqual({
      component: 'main', capability: 'robotCleanerMovement', command: 'setRobotCleanerMovement', arguments: ['homing'],
    });
    expect(commandFromKey('sc:0')).toBeNull();
  });

  it('hittar enheter på vardagliga namn', () => {
    const list = [
      { name: 'Tvättmaskinen', kind: 'tvatt' as const },
      { name: 'Torktumlaren', kind: 'tork' as const },
      { name: 'Robotdammsugaren', kind: 'dammsugare' as const },
      { name: 'Nest-högtalaren', kind: 'hogtalare' as const },
    ];
    expect(findDevice(list, 'tvätten')?.name).toBe('Tvättmaskinen');
    expect(findDevice(list, 'tvättmaskinen')?.name).toBe('Tvättmaskinen');
    expect(findDevice(list, 'torktumlaren')?.name).toBe('Torktumlaren');
    expect(findDevice(list, 'dammsugaren')?.name).toBe('Robotdammsugaren');
    expect(findDevice(list, 'högtalaren')?.name).toBe('Nest-högtalaren');
    expect(findDevice(list, 'bilen')).toBeUndefined();
  });

  it('service och kortkommandonamn', () => {
    const d = { serviceDays: 14, lastService: '2026-12-01' } as Device;
    expect(serviceLeft(d, '2026-12-16')).toBe(-1);
    expect(serviceLeft({ ...d, serviceDays: 0 }, '2026-12-16')).toBeNull();
    expect(serviceLine({ ...d, lastService: '', serviceText: 'Rensa filtret', serviceDays: 21 } as Device, '2026-12-16')).toBe('Rensa filtret · var 21:a dag');
    expect(serviceLine(d, '2026-12-16')).toBe('Underhåll · 1 dag sen');
    expect(suggestShortcuts('Robotgräsklipparen', 'grasklippare').map((s) => s.name)).toEqual(['Robotgräsklipparen – Starta', 'Robotgräsklipparen – Skicka hem']);
  });
});

describe('tv och laddare', () => {
  it('tv:n som är av kan slås på, och mobiler hoppas över', () => {
    const r = readSmartThings('tv', { components: { main: { switch: { switch: { value: 'off' } }, audioVolume: { volume: { value: 8 } } } } });
    expect(r).toMatchObject({ state: 'Av', active: false });
    expect(r.controls.map((c) => c.label)).toEqual(['Slå på']);
    expect(importable({ deviceId: 'p', components: [{ id: 'main', capabilities: [{ id: 'presenceSensor' }] }] })).toBe(false);
    expect(importable({ deviceId: 't', components: [{ id: 'main', capabilities: [{ id: 'switch' }] }] })).toBe(true);
  });

  it('laddaren: ansluten bil, fel och knappar', () => {
    const base: DefaConnector = { id: 'c', alias: 'A', name: 'L', chargingState: 'EVConnected', status: 'Preparing', power: 0, session: 0, maxCurrent: 6, currents: [6, 10], eco: true, error: 'NoError' };
    const r = readDefa(base);
    expect(r.state).toBe('Bilen är ansluten');
    expect(r.controls.map((c) => c.label)).toEqual(['Ladda nu', '10 A', 'Eco av']);
    expect(readDefa({ ...base, chargingState: 'Idle', status: 'Faulted' }).warn).toBe(true);
    expect(defaCommand('defa:current:16')).toEqual({ action: 'current', value: 16 });
    expect(defaCommand('defa:current:99')).toBeNull();
    expect(defaCommand('defa:eco:on')).toEqual({ action: 'eco', value: true });
  });
});

describe('bilen (Kia)', () => {
  const v = {
    id: 'k1', name: 'EV6', model: 'EV6', ev: true, soc: 64, range: 287, charging: false, plugged: true, chargeMin: null, fuel: null,
    locked: false, climate: false, doorsOpen: false, battery12v: 90, odometer: 12000, lat: 57.7, lon: 14.1, updated: Date.UTC(2026, 11, 16, 9, 50),
  };
  const now = new Date(Date.UTC(2026, 11, 16, 10, 0));

  it('visar batteri, räckvidd, plats och knappar, men aldrig upplåsning', () => {
    const r = readKia(v, 20, now);
    expect(r.state).toBe('64 % · 287 km');
    expect(r.note).toContain('Hemma');
    expect(r.note).toContain('olåst');
    expect(r.note).toContain('inkopplad');
    expect(r.controls.map((c) => c.label)).toEqual(['Förvärm', 'Ladda bilen', 'Lås bilen', 'Fråga bilen nu']);
    expect(r.controls.find((c) => c.key === 'kia:lock')?.code).toBe(true);
    expect(r.controls.some((c) => /lås upp/i.test(c.label))).toBe(false);
    expect(r.meter?.value).toBeCloseTo(0.64);
    // Olåst och långt hemifrån är värt en varning.
    expect(readKia(v, 4200, now).warn).toBe(true);
    expect(readKia(v, 4200, now).note).toContain('4,2 km hemifrån');
    const charging = readKia({ ...v, charging: true, chargeMin: 95, locked: true }, 20, now);
    expect(charging.state).toBe('Laddar · 64 % · 287 km');
    expect(charging.note).toContain('fullt om 1 h 35 min');
    expect(charging.controls.map((c) => c.label)).toEqual(['Förvärm', 'Stoppa laddning', 'Fråga bilen nu']);
  });

  it('tolkar knapparnas nycklar', () => {
    expect(kiaCommand('kia:climate:on')).toEqual({ action: 'climate', value: true });
    expect(kiaCommand('kia:charge:off')).toEqual({ action: 'charge', value: false });
    expect(kiaCommand('kia:lock')).toEqual({ action: 'lock' });
    expect(kiaCommand('kia:unlock')).toBeNull();
    expect(kiaCommand('kia:climate')).toBeNull();
  });
});

describe('kortkommandolänken', () => {
  it('kommer tillbaka till panelen och bär namnet vid fel', async () => {
    const { shortcutUrl, shortcutName } = await import('./devices');
    const u = shortcutUrl('Robotdammsugaren – Starta', 'https://panel.example');
    expect(u.startsWith('shortcuts://x-callback-url/run-shortcut?')).toBe(true);
    expect(shortcutName(u)).toBe('Robotdammsugaren – Starta');
    const q = new URLSearchParams(u.split('?')[1]);
    expect(q.get('x-success')).toBe('https://panel.example/#/hemmet');
    expect(q.get('x-error')).toBe('https://panel.example/#/hemmet?genvagfel=Robotdammsugaren%20%E2%80%93%20Starta');
    expect(shortcutUrl('A')).toBe('shortcuts://run-shortcut?name=A');
  });
});
