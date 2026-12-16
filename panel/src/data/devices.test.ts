import { describe, expect, it } from 'vitest';
import { commandFromKey, findDevice, kindFromCapabilities, readSmartThings, serviceLeft, serviceLine, suggestShortcuts, type Device } from './devices';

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
