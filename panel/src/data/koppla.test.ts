import { describe, expect, it } from 'vitest';
import { parseKoppla } from './koppla';

describe('parseKoppla', () => {
  it('läser vad som ska kopplas', () => {
    expect(parseKoppla('#/koppla/spotify')).toEqual({ what: 'spotify', id: '', back: '' });
    expect(parseKoppla('#/koppla/platser-ab12_x')).toEqual({ what: 'platser', id: 'ab12_x', back: '' });
  });
  it('känner igen återkomsten från Spotify och SmartThings', () => {
    expect(parseKoppla('#/kopplingar?spotify=ok')).toEqual({ what: 'spotify', id: '', back: 'ok' });
    expect(parseKoppla('#/kopplingar?st=avbrutet')).toEqual({ what: 'smartthings', id: '', back: 'avbrutet' });
  });
  it('lämnar andra adresser', () => {
    expect(parseKoppla('#/kopplingar')).toBeNull();
    expect(parseKoppla('#/koppla/okant')).toBeNull();
    expect(parseKoppla('#/hem')).toBeNull();
  });
});
