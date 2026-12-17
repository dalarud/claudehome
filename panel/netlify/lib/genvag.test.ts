import { describe, expect, it } from 'vitest';
import { genvag } from './genvag';

describe('genvägsfilerna', () => {
  it('är plist med importfråga för adressen', () => {
    for (const n of ['synka', 'handla'] as const) {
      const x = genvag(n);
      expect(x.startsWith('<?xml')).toBe(true);
      expect(x).toContain('<key>WFWorkflowImportQuestions</key>');
      expect(x).toContain('is.workflow.actions.downloadurl');
      expect((x.match(/<dict>/g) ?? []).length).toBe((x.match(/<\/dict>/g) ?? []).length);
    }
    expect(genvag('synka')).toContain('<string>Repeat Results</string>');
    expect(genvag('synka')).toContain('<key>{0, 1}</key>');
    expect(genvag('handla')).toContain('Vad ska vi handla?');
  });
});

describe('Dela plats', () => {
  it('skickar latitud, longitud och batteri till rapportadressen', () => {
    const x = genvag('plats');
    expect(x).toContain('is.workflow.actions.getcurrentlocation');
    expect(x).toContain('is.workflow.actions.getbatterylevel');
    expect(x).toContain('<string>Latitude</string>');
    expect(x).toContain('<string>Longitude</string>');
    expect(x).toMatch(/<key>ActionIndex<\/key>\s*<integer>2<\/integer>/);
  });
});
