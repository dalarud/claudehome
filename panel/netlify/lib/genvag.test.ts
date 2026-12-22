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
    // Tar bort det panelen bett om, med telefonens egen fråga.
    const x = genvag('synka');
    expect(x).toContain('is.workflow.actions.removeevents');
    expect(x).toContain('<key>WFInputEvents</key>');
    expect(x).toMatch(/<key>WFCondition<\/key>\s*<integer>100<\/integer>/);
    expect(x).not.toContain('WFConditionalActionString');
    expect(x).toContain('is.workflow.actions.text.replace');
    expect(x).toMatch(/<key>WFDictionaryKey<\/key>\s*<string>tabort<\/string>/);
    expect(x).toMatch(/<key>ActionIndex<\/key>\s*<integer>4<\/integer>/);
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

describe('Till hemmet', () => {
  it('kör JavaScript på Safari-sidan från delningsmenyn och skickar resultatet', () => {
    const x = genvag('skicka');
    expect(x).toContain('is.workflow.actions.runjavascriptonwebpage');
    expect(x).toContain('application/ld+json');
    expect(x).toContain('<string>ActionExtension</string>');
    expect(x).toContain('<string>WFSafariWebPageContentItem</string>');
    expect(x).toMatch(/<key>ActionIndex<\/key>\s*<integer>1<\/integer>/);
    expect((x.match(/<dict>/g) ?? []).length).toBe((x.match(/<\/dict>/g) ?? []).length);
  });
});

describe('Dela till hemmet', () => {
  it('tar emot foton, länkar och text i delningsmenyn och skickar dem som en fil utan att fråga', () => {
    const x = genvag('dela');
    expect(x).toContain('<string>WFImageContentItem</string>');
    expect(x).toContain('<string>WFURLContentItem</string>');
    expect(x).toContain('<string>ActionExtension</string>');
    expect(x).toMatch(/<key>WFHTTPBodyType<\/key>\s*<string>File<\/string>/);
    expect(x).toContain('<string>ExtensionInput</string>');
    expect(x).not.toContain('choosefromlist');
    expect(x).toMatch(/<key>ActionIndex<\/key>\s*<integer>2<\/integer>/);
    expect(x).toContain('is.workflow.actions.detect.link');
    expect(x).toContain('X-Url');
    expect((x.match(/<dict>/g) ?? []).length).toBe((x.match(/<\/dict>/g) ?? []).length);
  });
});
