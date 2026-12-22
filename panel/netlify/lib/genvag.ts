// Genvägarna som filer (.shortcut, plist). iPhone tar bara emot signerade filer,
// så panelen lämnar ut dem osignerade för att signeras en gång på en Mac
// (`shortcuts sign --mode anyone`), och den signerade filen laddas upp igen.
//
//   synka:  kommande kalenderhändelser → POST {kalender, v: 3} till personens adress; svaret har
//           "tabort" (ordbok: raden med bara a–z och 0–9 → 1) som genvägen sedan tar bort med
//           Ta bort händelser (som frågar först)
//   handla: "Vad ska vi handla?" → POST {vara} → läser upp svaret (Siri: "Handla")
//   skicka: i Safaris delningsmeny: plockar receptdatan ur sidan → POST {data} → "visas nu på panelen"
//   dela:   i delningsmenyn för allt (foto, Spotify, Kartor, Safari, text), utan frågor →
//           POST råa bytes till /hem/g/:nyckel/dela med länken i rubriken X-Url; Claude avgör vad det är
//   plats:  aktuell plats och batteri → POST {lat, lon, batt} till rapportadressen;
//           servern räknar själv ut om man kommer hem eller lämnar
//
// Adressen frågas efter när genvägen läggs till (importfråga), och QR-sidan har
// redan kopierat den.

export type GenvagNamn = 'synka' | 'handla' | 'plats' | 'skicka' | 'dela';
export const GENVAG_NAMN: GenvagNamn[] = ['synka', 'handla', 'plats', 'skicka', 'dela'];
export const GENVAG_TITEL: Record<GenvagNamn, string> = { synka: 'Synka hemmet', handla: 'Handla', plats: 'Dela plats', skicka: 'Till hemmet', dela: 'Dela till hemmet' };
/** Genvägarnas version: en uppladdad signerad fil av en äldre version räknas som saknad, så att den signeras om. */
export const GENVAG_VERSION: Record<GenvagNamn, number> = { synka: 3, handla: 1, plats: 1, skicka: 1, dela: 1 };
/** Det som genvägen Dela till hemmet tar emot i delningsmenyn. */
const DELA_IN = ['WFImageContentItem', 'WFPhotoMediaContentItem', 'WFURLContentItem', 'WFSafariWebPageContentItem', 'WFStringContentItem', 'WFLocationContentItem', 'WFRichTextContentItem', 'WFGenericFileContentItem'];

/** Körs på Safari-sidan: receptdatan (schema.org) och adressen; sidans synliga text bara om receptdatan saknas. */
export const SKICKA_JS =
  "var l=[].slice.call(document.querySelectorAll('script[type=\"application/ld+json\"]')).map(function(s){return s.textContent});" +
  "var r=l.some(function(x){return /Recipe/.test(x)});" +
  "var e=document.querySelector('article')||document.querySelector('main')||document.body;" +
  "completion(JSON.stringify({url:location.href,titel:document.title,ldjson:l,sidtext:r?'':e.innerText.slice(0,40000)}));";

type P = string | number | boolean | P[] | { [k: string]: P };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function xml(v: P, ind = ''): string {
  const i2 = ind + '\t';
  if (typeof v === 'string') return `${ind}<string>${esc(v)}</string>`;
  if (typeof v === 'boolean') return `${ind}<${v}/>`;
  if (typeof v === 'number') return Number.isInteger(v) ? `${ind}<integer>${v}</integer>` : `${ind}<real>${v}</real>`;
  if (Array.isArray(v)) return v.length ? `${ind}<array>\n${v.map((x) => xml(x, i2)).join('\n')}\n${ind}</array>` : `${ind}<array/>`;
  const keys = Object.keys(v);
  if (!keys.length) return `${ind}<dict/>`;
  return `${ind}<dict>\n${keys.map((k) => `${i2}<key>${esc(k)}</key>\n${xml(v[k], i2)}`).join('\n')}\n${ind}</dict>`;
}

export function plist(v: P): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${xml(v)}\n</plist>\n`;
}

const OBJ = '\uFFFC';
type Ref = { [k: string]: P };

const output = (uuid: string, name: string): Ref => ({ Type: 'ActionOutput', OutputUUID: uuid, OutputName: name });
const repeatItem = (prop: string, cls: string): Ref => ({
  Type: 'Variable',
  VariableName: 'Repeat Item',
  Aggrandizements: [
    { Type: 'WFCoercionVariableAggrandizement', CoercionItemClass: cls },
    { Type: 'WFPropertyVariableAggrandizement', PropertyName: prop },
  ],
});

/** Text med variabler: delar som är Ref blir \uFFFC med en bilaga. */
function tokens(...parts: (string | Ref)[]): P {
  let s = '';
  const att: { [k: string]: P } = {};
  for (const p of parts) {
    if (typeof p === 'string') s += p;
    else {
      att[`{${s.length}, 1}`] = p;
      s += OBJ;
    }
  }
  return { Value: { string: s, attachmentsByRange: att }, WFSerializationType: 'WFTextTokenString' };
}

const prop = (r: Ref, name: string): Ref => ({ ...r, Aggrandizements: [{ Type: 'WFPropertyVariableAggrandizement', PropertyName: name }] });

const attachment = (r: Ref): P => ({ Value: r, WFSerializationType: 'WFTextTokenAttachment' });

function jsonField(key: string, value: P): P {
  return { WFItemType: 0, WFKey: tokens(key), WFValue: value };
}

function post(uuid: string, fields: P[]): P {
  return {
    WFWorkflowActionIdentifier: 'is.workflow.actions.downloadurl',
    WFWorkflowActionParameters: {
      UUID: uuid,
      WFURL: '',
      Advanced: true,
      WFHTTPMethod: 'POST',
      WFHTTPBodyType: 'JSON',
      ShowHeaders: false,
      WFJSONValues: { Value: { WFDictionaryFieldValueItems: fields }, WFSerializationType: 'WFDictionaryFieldValue' },
    },
  };
}

const act = (id: string, params: { [k: string]: P }): P => ({ WFWorkflowActionIdentifier: `is.workflow.actions.${id}`, WFWorkflowActionParameters: params });

function shell(actions: P[], urlActionIndex: number, glyph: number, color: number, delning: boolean | string[] = false): P {
  return {
    WFWorkflowClientVersion: '2302.0.4',
    WFWorkflowMinimumClientVersion: 900,
    WFWorkflowMinimumClientVersionString: '900',
    WFWorkflowHasShortcutInputVariables: !!delning,
    WFWorkflowIcon: { WFWorkflowIconStartColor: color, WFWorkflowIconGlyphNumber: glyph },
    WFWorkflowInputContentItemClasses: Array.isArray(delning) ? delning : delning ? ['WFSafariWebPageContentItem'] : ['WFStringContentItem'],
    WFWorkflowOutputContentItemClasses: [],
    WFWorkflowTypes: delning ? ['ActionExtension'] : [],
    WFQuickActionSurfaces: [],
    WFWorkflowImportQuestions: [
      {
        ActionIndex: urlActionIndex,
        Category: 'Parameter',
        ParameterKey: 'WFURL',
        Text: 'Klistra in din adress från Claude Home. Den kopierades när du tryckte på knappen.',
        DefaultValue: '',
      },
    ],
    WFWorkflowActions: actions,
  };
}

export function genvag(namn: GenvagNamn): string {
  if (namn === 'synka') {
    const U = {
      events: 'A1D7C2E0-1F4B-4C1E-9E61-0C0E5E5A0001', text: 'A1D7C2E0-1F4B-4C1E-9E61-0C0E5E5A0002', loop: 'A1D7C2E0-1F4B-4C1E-9E61-0C0E5E5A0003', url: 'A1D7C2E0-1F4B-4C1E-9E61-0C0E5E5A0004',
      tabort: 'A1D7C2E0-1F4B-4C1E-9E61-0C0E5E5A0005', rad: 'A1D7C2E0-1F4B-4C1E-9E61-0C0E5E5A0006',
      nyckel: 'A1D7C2E0-1F4B-4C1E-9E61-0C0E5E5A0007', traff: 'A1D7C2E0-1F4B-4C1E-9E61-0C0E5E5A0008',
    };
    const G = 'A1D7C2E0-1F4B-4C1E-9E61-0C0E5E5A0010';
    const G2 = 'A1D7C2E0-1F4B-4C1E-9E61-0C0E5E5A0011';
    const G3 = 'A1D7C2E0-1F4B-4C1E-9E61-0C0E5E5A0012';
    const ev = 'WFCalendarEventContentItem';
    const rad = () => tokens(repeatItem('Start Date', ev), ' | ', repeatItem('End Date', ev), ' | ', repeatItem('Title', ev), ' | ', repeatItem('Calendar', ev));
    const actions: P[] = [
      act('getupcomingevents', { UUID: U.events, WFGetUpcomingItemCount: 80, WFDateSpecifier: 'Any Day' }),
      act('repeat.each', { GroupingIdentifier: G, WFControlFlowMode: 0, WFInput: attachment(output(U.events, 'Upcoming Events')) }),
      act('gettext', { UUID: U.text, WFTextActionText: rad() }),
      act('repeat.each', { GroupingIdentifier: G, WFControlFlowMode: 2, UUID: U.loop }),
      // v 3: genvägen tar bort händelser som panelen bett om. Svaret har dem i "tabort", en ordbok med
      // raden utan annat än bokstäverna a–z och siffror som nyckel (så att punkter i datumen inte blir nyckelvägar).
      post(U.url, [jsonField('kalender', tokens(output(U.loop, 'Repeat Results'))), jsonField('v', tokens('3'))]),
      act('getvalueforkey', { UUID: U.tabort, WFGetDictionaryValueType: 'Value', WFDictionaryKey: 'tabort', WFInput: attachment(output(U.url, 'Contents of URL')) }),
      act('repeat.each', { GroupingIdentifier: G2, WFControlFlowMode: 0, WFInput: attachment(output(U.events, 'Upcoming Events')) }),
      act('gettext', { UUID: U.rad, WFTextActionText: rad() }),
      act('text.replace', {
        UUID: U.nyckel,
        WFInput: tokens(output(U.rad, 'Text')),
        WFReplaceTextFind: '[^A-Za-z0-9]',
        WFReplaceTextReplace: '',
        WFReplaceTextRegularExpression: true,
        WFReplaceTextCaseSensitive: true,
      }),
      act('getvalueforkey', { UUID: U.traff, WFGetDictionaryValueType: 'Value', WFDictionaryKey: tokens(output(U.nyckel, 'Updated Text')), WFInput: attachment(output(U.tabort, 'Dictionary Value')) }),
      // Om händelsen finns i ordboken ("har ett värde", inget att jämföra med): Ta bort händelser (telefonen frågar först).
      act('conditional', {
        GroupingIdentifier: G3,
        WFControlFlowMode: 0,
        WFCondition: 100,
        WFInput: { Type: 'Variable', Variable: attachment(output(U.traff, 'Dictionary Value')) },
      }),
      act('removeevents', { WFInputEvents: attachment({ Type: 'Variable', VariableName: 'Repeat Item', Aggrandizements: [{ Type: 'WFCoercionVariableAggrandizement', CoercionItemClass: ev }] }) }),
      act('conditional', { GroupingIdentifier: G3, WFControlFlowMode: 2 }),
      act('repeat.each', { GroupingIdentifier: G2, WFControlFlowMode: 2 }),
    ];
    return plist(shell(actions, 4, 59511, 463140863));
  }
  if (namn === 'plats') {
    const U = { loc: 'C3F9E402-3B6D-4E30-9A83-2E2A7A7C0001', batt: 'C3F9E402-3B6D-4E30-9A83-2E2A7A7C0002', url: 'C3F9E402-3B6D-4E30-9A83-2E2A7A7C0003' };
    const loc = output(U.loc, 'Current Location');
    const actions: P[] = [
      act('getcurrentlocation', { UUID: U.loc }),
      act('getbatterylevel', { UUID: U.batt }),
      post(U.url, [
        jsonField('lat', tokens(prop(loc, 'Latitude'))),
        jsonField('lon', tokens(prop(loc, 'Longitude'))),
        jsonField('batt', tokens(output(U.batt, 'Battery Level'))),
      ]),
    ];
    return plist(shell(actions, 2, 59718, 4251333119));
  }
  if (namn === 'skicka') {
    const U = { js: 'D4A0F513-4C7E-4F41-AB94-3F3B8B8D0001', url: 'D4A0F513-4C7E-4F41-AB94-3F3B8B8D0002', val: 'D4A0F513-4C7E-4F41-AB94-3F3B8B8D0003' };
    const actions: P[] = [
      act('runjavascriptonwebpage', { UUID: U.js, WFInput: attachment({ Type: 'ExtensionInput' }), WFJavaScript: SKICKA_JS }),
      post(U.url, [jsonField('data', tokens(output(U.js, 'JavaScript Result')))]),
      act('getvalueforkey', { UUID: U.val, WFGetDictionaryValueType: 'Value', WFDictionaryKey: 'text', WFInput: attachment(output(U.url, 'Contents of URL')) }),
      act('showresult', { Text: tokens(output(U.val, 'Dictionary Value')) }),
    ];
    return plist(shell(actions, 1, 59784, 4271458815, true));
  }
  if (namn === 'dela') {
    const U = { url: 'E5B1A624-5D8F-4A52-BC05-4A4C9C9E0003', svar: 'E5B1A624-5D8F-4A52-BC05-4A4C9C9E0004', lankar: 'E5B1A624-5D8F-4A52-BC05-4A4C9C9E0005', lank: 'E5B1A624-5D8F-4A52-BC05-4A4C9C9E0006' };
    const actions: P[] = [
      // En webbsida eller länk blir en tom fil i begäran, så adressen skickas också i en rubrik.
      act('detect.link', { UUID: U.lankar, WFInput: attachment({ Type: 'ExtensionInput' }) }),
      act('getitemfromlist', { UUID: U.lank, WFItemSpecifier: 'First Item', WFInput: attachment(output(U.lankar, 'URLs')) }),
      act('downloadurl', {
        UUID: U.url,
        WFURL: '',
        Advanced: true,
        WFHTTPMethod: 'POST',
        WFHTTPBodyType: 'File',
        WFRequestVariable: attachment({ Type: 'ExtensionInput' }),
        ShowHeaders: true,
        WFHTTPHeaders: {
          Value: {
            WFDictionaryFieldValueItems: [
              { WFItemType: 0, WFKey: tokens('X-Url'), WFValue: tokens(output(U.lank, 'Item from List')) },
            ],
          },
          WFSerializationType: 'WFDictionaryFieldValue',
        },
      }),
      act('getvalueforkey', { UUID: U.svar, WFGetDictionaryValueType: 'Value', WFDictionaryKey: 'text', WFInput: attachment(output(U.url, 'Contents of URL')) }),
      act('showresult', { Text: tokens(output(U.svar, 'Dictionary Value')) }),
    ];
    const g = shell(actions, 2, 59784, 4271458815, DELA_IN) as { [k: string]: P };
    return plist({ ...g, WFWorkflowTypes: ['ActionExtension'] });
  }
  const U = { ask: 'B2E8D3F1-2A5C-4D2F-8F72-1D1F6F6B0001', url: 'B2E8D3F1-2A5C-4D2F-8F72-1D1F6F6B0002', val: 'B2E8D3F1-2A5C-4D2F-8F72-1D1F6F6B0003' };
  const actions: P[] = [
    act('ask', { UUID: U.ask, WFAskActionPrompt: 'Vad ska vi handla?', WFInputType: 'Text' }),
    post(U.url, [jsonField('vara', tokens(output(U.ask, 'Provided Input')))]),
    act('getvalueforkey', { UUID: U.val, WFGetDictionaryValueType: 'Value', WFDictionaryKey: 'text', WFInput: attachment(output(U.url, 'Contents of URL')) }),
    act('showresult', { Text: tokens(output(U.val, 'Dictionary Value')) }),
  ];
  return plist(shell(actions, 1, 59446, 4282601983));
}
