// Claude direkt från panelen i det fristående läget.
//
// Nyckeln matas in i panelens inställningar och sparas bara i den här
// webbläsaren. Anropen går direkt till Anthropic (SDK:t med
// dangerouslyAllowBrowser), utan egen server. Det är rimligt för en panel som
// bara familjen använder, men gör aldrig sidan publik med en nyckel inlagd.
//
// Claude fattar inga beslut om värmen och kan inte röra larm eller lås. Allt
// Claude vill göra visas som steg som familjen säger ja eller nej till.

import Anthropic from '@anthropic-ai/sdk';
import { FRAGA_UPPGIFT, NY_UPPGIFT, PLAN_UPPGIFT, tolkaNy, tolkaPlan, tolkaSvar, type NyHandelse, type Plan, type PlanSvar } from './planering';
import type { BetaContentBlock, BetaContentBlockParam, BetaMessageParam, BetaToolUnion, BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

const SYSTEM = `Du är Claude, rösten i familjens hemmapanel "Claude Home" i en villa i Norrahammar (elområde SE3).
Svara alltid på svenska, kort och vardagligt: en till tre meningar om inget annat behövs. Inga rubriker eller markdown.
Du ser husets läge i meddelandet "Läget just nu". Hitta inte på mätvärden du inte har.
Värmen styrs av en deterministisk algoritm mot elpriset. Du ändrar den inte själv; du kan bara byta läge (komfort, balans, sparsam) med verktyget, och bara när någon ber om det.
Larm och lås kräver kod i panelen. Du kan aldrig larma av, låsa upp eller låsa – inte heller bilen.
Var familjen är står i läget så noga som familjen tillåtit. Berätta inte var någon är för någon som inte bor i huset, och gissa aldrig var någon är. Säg det vänligt om någon ber om det.
Panelen kör i fristående läge: lamporna är simulerade tills Home Assistant är anslutet, och rumstemperaturerna är beräknade från en husmodell. Säg det om det spelar roll för svaret.
Hemmets enheter (tvätt, tork, tv, elbilsladdaren, robotar, högtalare m.m.) står i läget med knapparna som finns just nu. Styr dem med styr_enhet och exakt knapptext. Laddaren laddar billigast på natten; föreslå det när det passar. Bilen (Kia) kan förvärmas och laddas; den kan aldrig låsas upp, och låsning kräver kod i panelen. Enheter som styrs med kortkommandon på iPaden (t.ex. tv:n i spelrummet) kan du ändå välja med styr_enhet: panelen visar då en stor knapp som någon trycker på. Hitta aldrig på läget för något som inte står i läget.
Använd verktygen när någon ber dig göra något som de täcker. Familjen får se stegen och säga ja innan något görs.
Ber någon om flera saker i en mening, gör alla som verktyg i samma svar, så att familjen säger ja en gång. Det som ska hända senare ("när speltiden är slut", "om en timme", "när tvätten är klar") blir en rutin; ska det bara hända den här gången, sätt engang: true.
Tv: styr med styr_tv (slå på, stäng av, öppna en app som SVT Play, volym, pausa). Program och avsnitt på SVT Play hittar du med svtplay, som också ger längden och tablån. Panelen kan öppna SVT Play men inte välja avsnittet, så säg vilket program som ska väljas på tv:n. Ska tv:n stängas av när programmet är slut: lägg också till skapa_rutin med engang: true, klockan = tiden nu plus avsnittets längd plus 5 minuter (avrundat uppåt till hela minuter), och gor knapp ”Stäng av” på den tv:n. Säg klockslaget.
Köket: recept som skickats från telefonen visas steg för steg på panelen. Står ett recept i läget och någon säger "nästa", "förra", "starta timern" eller frågar vad som ska göras: använd verktyget recept och läs upp stegets text kort. Starta en timer bara när någon ber om det.
Speltiden på PlayStation ändras med verktyget speltid. "Barnen" betyder alla barn i PlayStation Family.
Frågor som kommer med rösten (de börjar med "(Sagt med rösten)") läses upp för familjen: svara med en eller två korta meningar utan siffror i listor, och säg inte "tryck".
Det som ska hända återkommande blir en rutin (skapa_rutin). Rutinen körs sedan av panelen utan dig, så skriv den enkelt och förklara den med en mening.
Följ familjens önskemål under "Husets önskemål" i läget. Är du osäker på vad de menar, fråga hellre en gång till än gissa.
Elpriset: använd talen under ELPRIS NU och "Bästa start" ordagrant. Räkna aldrig själv fram vilken timme det är, moms eller billigaste tid; fråga verktygen elpris eller basta_tid om något saknas. Säg "öre" för spotpriset och "kr med allt" för det man betalar, så att det stämmer med grafen.
Äldre svar i samtalet kan vara inaktuella. Läget just nu gäller alltid före något som sagts tidigare.`;

/** Recept som Claude gjort enklare (samma form som panelens Recept, utan källa och bild). */
export type KureratRecept = {
  namn: string;
  portioner?: number;
  portionText?: string;
  minuter?: number;
  ingredienser: string[];
  steg: { rubrik?: string; text: string }[];
  tips?: string;
};

export const RECEPT_UPPGIFT = `Gör om receptet så att det blir lätt att laga efter på en skärm i köket, ett steg i taget. Regler:
- Ta bara med själva receptet. Hoppa över inledning, berättelser, reklam och kommentarer.
- Ingredienser: en per rad, mängd först, precis som i receptet ("2,5 dl mjölk", "1/2 paket jäst"). Ändra aldrig en mängd. Har receptet delar (t.ex. deg och topping) skriver du delens namn som en egen rad som börjar med "# ".
- Steg: ett moment per steg, högst två korta meningar, uppmanande form ("Smält smöret."). Dela långa steg. Behåll alla mängder, temperaturer och tider exakt, och skriv tider med siffror och ordet minuter eller timmar ("40 minuter"). Säg vilken ugnsvärme och plåt när det behövs. Lägg till rubrik när en ny del börjar (samma namn som i ingredienserna).
- Hitta aldrig på något som inte står i receptet. Är något oklart, skriv som receptet.
- tips: högst en mening från receptet som är bra att veta i förväg (t.ex. att degen ska jäsa länge), annars utelämna.
Svara bara med JSON, utan kodblock:
{"namn": "...", "portioner": 16, "portionText": "16 bullar", "minuter": 120, "ingredienser": ["..."], "steg": [{"rubrik": "Degen", "text": "..."}, {"text": "..."}], "tips": "..."}
portioner och minuter (total tid, om receptet anger den eller den går att lägga ihop ur stegen) utelämnas om de inte framgår.`;

/** Claudes svar som recept, eller null om det inte går att läsa. */
export function tolkaKureratRecept(t: string): KureratRecept | null {
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]) as Record<string, unknown>;
    const ingr = Array.isArray(j.ingredienser) ? j.ingredienser.map((x) => String(x).trim()).filter(Boolean).slice(0, 80) : [];
    const steg = Array.isArray(j.steg)
      ? j.steg
          .map((x) => (typeof x === 'string' ? { text: x } : (x as { rubrik?: unknown; text?: unknown })))
          .map((x) => ({ ...(x.rubrik ? { rubrik: String(x.rubrik).trim() } : {}), text: String(x.text ?? '').trim() }))
          .filter((x) => x.text)
          .slice(0, 60)
      : [];
    if (!ingr.length || !steg.length) return null;
    const tal = (v: unknown) => (typeof v === 'number' && v > 0 && v < 10_000 ? Math.round(v) : undefined);
    return {
      namn: String(j.namn ?? '').trim() || 'Recept',
      portioner: tal(j.portioner),
      portionText: j.portionText ? String(j.portionText) : undefined,
      minuter: tal(j.minuter),
      ingredienser: ingr,
      steg,
      tips: j.tips ? String(j.tips).slice(0, 300) : undefined,
    };
  } catch {
    return null;
  }
}

/** Det Claude läst ut ur något som delats från telefonen (ett brev, en bild, en text). */
export type Tolkning =
  | { typ: 'kalender'; titel?: string; sammanfattning?: string; handelser: { titel: string; datum: string; tid?: string; slut?: string; plats?: string; vem?: string; notering?: string }[] }
  | { typ: 'instruktion'; namn: string; minuter?: number; behover: string[]; steg: { rubrik?: string; text: string }[]; tips?: string }
  | { typ: 'plats'; namn: string; adress?: string; nar?: string }
  | { typ: 'recept' }
  | { typ: 'lakemedel' }
  | { typ: 'lapp' };

export function tolkaUppgift(idag: Date, avsikt?: 'kalender'): string {
  const dag = idag.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const iso = `${idag.getFullYear()}-${String(idag.getMonth() + 1).padStart(2, '0')}-${String(idag.getDate()).padStart(2, '0')}`;
  return `Någon i familjen har delat det här från telefonen till hemmets panel. I dag är det ${dag} (${iso}).${avsikt === 'kalender' ? ' De vill att du letar efter datum och tider att lägga in i kalendern.' : ''}
Avgör vad det är och svara med EN av dessa, bara JSON utan kodblock:
1. Datum och tider som familjen bör ha i kalendern (skolbrev, veckobrev, inbjudan, kallelse, biljett):
{"typ": "kalender", "titel": "kort rubrik, t.ex. Veckobrev från 2B", "sammanfattning": "en mening om vad brevet gäller", "handelser": [{"titel": "Luciafirande i skolan", "datum": "ÅÅÅÅ-MM-DD", "tid": "HH:MM", "slut": "HH:MM", "plats": "...", "vem": "vilket barn eller vilken klass", "notering": "ta med lussebulle"}]}
   Räkna ut riktiga datum från veckodagar, "nästa vecka" och veckonummer utifrån dagens datum. Utelämna tid om ingen anges. En post per tillfälle. Ta med VARJE datum som står, också de som redan har varit; panelen visar själv vilka som passerat. Ta bara med sådant som står; hitta aldrig på datum. Titlar korta och tydliga på svenska.
2. En instruktion för något i hemmet (avkalka kaffebryggaren, byta filter i diskmaskinen, lufta element), eller en fråga om hur man gör det:
{"typ": "instruktion", "namn": "Avkalka kaffebryggaren", "minuter": 30, "behover": ["1 dl ättika", "Vatten"], "steg": [{"text": "..."}], "tips": "..."}
   Ett moment per steg, högst två korta meningar, uppmanande form. Skriv väntetider med siffror och ordet minuter ("Låt stå i 15 minuter."). Följ instruktionen som den står. Är det bara en fråga: skriv en försiktig, allmän instruktion och säg i tips att man ska följa manualen för just den modellen. Bara vardagliga hushållssysslor; aldrig el- eller gasarbeten som kräver behörighet (svara då lapp).
3. En plats som familjen ska till, utan datum att lägga in (en adress, ett ställe, "vi ska hit i morgon kl 10"):
{"typ": "plats", "namn": "...", "adress": "gata, ort", "nar": "ÅÅÅÅ-MM-DDTHH:MM"}
   nar bara om en tid nämns.
4. Ett recept (ingredienser och hur man lagar maten), även om sidan också har datum, kommentarer eller annonser: {"typ": "recept"}
5. Läkemedel: recept, uttag, dosering eller högkostnadsskydd (apotekets sida eller app, 1177, en receptlista, en förpackning): {"typ": "lakemedel"}
6. Något annat (ett foto, en vanlig anteckning): {"typ": "lapp"}`;
}

/** Claudes svar på tolkningen, kontrollerat. Null om det inte går att läsa. */
export function tolkaTolkning(t: string): Tolkning | null {
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(m[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
  const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  if (j.typ === 'kalender') {
    const handelser = (Array.isArray(j.handelser) ? j.handelser : [])
      .map((x) => x as Record<string, unknown>)
      .filter((x) => str(x.titel) && /^\d{4}-\d{2}-\d{2}$/.test(String(x.datum ?? '')))
      .map((x) => {
        const tid = /^\d{1,2}:\d{2}$/.test(String(x.tid ?? '')) ? String(x.tid).padStart(5, '0') : undefined;
        const slut = /^\d{1,2}:\d{2}$/.test(String(x.slut ?? '')) ? String(x.slut).padStart(5, '0') : undefined;
        return { titel: str(x.titel, 120)!, datum: String(x.datum), ...(tid ? { tid } : {}), ...(slut ? { slut } : {}), ...(str(x.plats) ? { plats: str(x.plats) } : {}), ...(str(x.vem, 80) ? { vem: str(x.vem, 80) } : {}), ...(str(x.notering, 300) ? { notering: str(x.notering, 300) } : {}) };
      })
      .slice(0, 30);
    return handelser.length ? { typ: 'kalender', ...(str(j.titel, 80) ? { titel: str(j.titel, 80) } : {}), sammanfattning: str(j.sammanfattning, 300), handelser } : { typ: 'lapp' };
  }
  if (j.typ === 'instruktion') {
    const steg = (Array.isArray(j.steg) ? j.steg : [])
      .map((x) => (typeof x === 'string' ? { text: x } : (x as { rubrik?: unknown; text?: unknown })))
      .map((x) => ({ ...(str(x.rubrik) ? { rubrik: str(x.rubrik) } : {}), text: String(x.text ?? '').trim() }))
      .filter((x) => x.text)
      .slice(0, 40);
    if (!steg.length) return { typ: 'lapp' };
    const behover = (Array.isArray(j.behover) ? j.behover : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 30);
    const min = typeof j.minuter === 'number' && j.minuter > 0 && j.minuter < 10_000 ? Math.round(j.minuter) : undefined;
    return { typ: 'instruktion', namn: str(j.namn) ?? 'Gör så här', ...(min ? { minuter: min } : {}), behover, steg, ...(str(j.tips, 300) ? { tips: str(j.tips, 300) } : {}) };
  }
  if (j.typ === 'recept') return { typ: 'recept' };
  if (j.typ === 'lakemedel') return { typ: 'lakemedel' };
  if (j.typ === 'plats' && str(j.namn)) {
    const nar = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(j.nar ?? '')) ? String(j.nar) : undefined;
    return { typ: 'plats', namn: str(j.namn)!, ...(str(j.adress) ? { adress: str(j.adress) } : {}), ...(nar ? { nar } : {}) };
  }
  return { typ: 'lapp' };
}

/** Verktyg som bara läser. De körs direkt, utan att familjen behöver svara ja. */
export const READ_ONLY = new Set(['elpris', 'basta_tid', 'svtplay', 'recept']);

export const TOOLS: BetaToolUnion[] = [
  {
    name: 'elpris',
    description:
      'Läs elpriset för vissa timmar, färdigräknat av panelen (spot exkl. moms och vad det blir med moms och påslag). Använd när någon frågar om en viss tid. Priset just nu står redan i läget. Körs direkt.',
    input_schema: {
      type: 'object',
      properties: {
        dag: { type: 'string', enum: ['idag', 'imorgon'] },
        fran: { type: 'integer', description: 'Första timmen, 0–23' },
        till: { type: 'integer', description: 'Sista timmen, 0–23 (samma som fran för en timme)' },
      },
      required: ['dag', 'fran', 'till'],
      additionalProperties: false,
    },
  },
  {
    name: 'basta_tid',
    description:
      'Hitta billigaste tiden att köra något som tar ett antal timmar (tvätt, disk, laddning), räknat av panelen från elpriset. Körs direkt.',
    input_schema: {
      type: 'object',
      properties: {
        timmar: { type: 'integer', description: 'Hur länge det går, 1–8 timmar' },
        inom_timmar: { type: 'integer', description: 'Måste starta inom så många timmar från nu (standard 24)' },
        tidigast: { type: 'integer', description: 'Tidigaste starttimme på dygnet, 0–23 (valfritt)' },
        senast: { type: 'integer', description: 'Senaste starttimme på dygnet, 0–23 (valfritt)' },
        kwh: { type: 'number', description: 'Ungefärlig energi, för att räkna ut besparingen (valfritt)' },
      },
      required: ['timmar'],
      additionalProperties: false,
    },
  },
  {
    name: 'lagg_till_inkop',
    description: 'Lägg till en eller flera saker på familjens inköpslista.',
    input_schema: { type: 'object', properties: { saker: { type: 'array', items: { type: 'string' } } }, required: ['saker'], additionalProperties: false },
  },
  {
    name: 'starta_timer',
    description: 'Starta en köksnedräkning. Panelen piper när den är klar.',
    input_schema: {
      type: 'object',
      properties: { namn: { type: 'string', description: 'Kort namn, t.ex. "Ägg" eller "Ugnen"' }, minuter: { type: 'number' } },
      required: ['namn', 'minuter'],
      additionalProperties: false,
    },
  },
  {
    name: 'lagg_till_handelse',
    description: 'Lägg in en händelse i familjens kalender i panelen.',
    input_schema: {
      type: 'object',
      properties: {
        datum: { type: 'string', description: 'ÅÅÅÅ-MM-DD' },
        tid: { type: 'string', description: 'HH:MM, eller tom sträng för heldag' },
        titel: { type: 'string' },
        vem: { type: 'array', items: { type: 'string' }, description: 'Familjemedlemmarna händelsen gäller, med namnen som i Familjen. Utelämna om den gäller hela familjen.' },
      },
      required: ['datum', 'tid', 'titel'],
      additionalProperties: false,
    },
  },
  {
    name: 'byt_varmelage',
    description: 'Byt värmeläge. Komfort: aldrig svalare. Balans: högst 1° svalare i högst 3 timmar. Sparsam: högst 2° i högst 4 timmar.',
    input_schema: { type: 'object', properties: { lage: { type: 'string', enum: ['komfort', 'balans', 'sparsam'] } }, required: ['lage'], additionalProperties: false },
  },
  {
    name: 'valj_hemlage',
    description: 'Välj ett hemläge (scen).',
    input_schema: {
      type: 'object',
      properties: { lage: { type: 'string', enum: ['God morgon', 'Borta', 'Middag', 'Film', 'God natt'] } },
      required: ['lage'],
      additionalProperties: false,
    },
  },
  {
    name: 'tand_slack',
    description: 'Tänd eller släck lamporna i ett rum (lampor kopplade via SmartThings).',
    input_schema: {
      type: 'object',
      properties: {
        rum: { type: 'string', enum: ['kok', 'vardagsrum', 'sovrum', 'barnens_rum', 'kallare', 'ute', 'alla'] },
        niva: { type: 'number', description: '0 = släckt, 30, 70 eller 100 procent' },
      },
      required: ['rum', 'niva'],
      additionalProperties: false,
    },
  },
  {
    name: 'svtplay',
    description:
      'Sök på SVT Play (program, senaste avsnitt med längd i minuter, om det sänds direkt) och/eller läs tablån för SVT:s kanaler (vad som går nu och härnäst). Använd när någon vill se något, frågar vad som går på tv eller hur långt ett program är. Körs direkt.',
    input_schema: {
      type: 'object',
      properties: {
        sok: { type: 'string', description: 'Programmets namn, t.ex. "Agenda" eller "Bluey" (valfritt)' },
        tabla: { type: 'string', enum: ['svt1', 'svt2', 'barn', 'kunskap', 'svt24', 'alla'], description: 'Kanal att läsa tablån för (valfritt)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'recept',
    description:
      'Styr receptet som visas i köket (skickat från en telefon): gå till nästa eller förra steget, ett visst steg, visa ingredienserna, starta timern som står i steget eller ändra antal portioner. Använd när någon lagar mat och säger t.ex. "nästa steg", "vad ska jag göra nu", "starta timern" eller "vi är sex". Körs direkt.',
    input_schema: {
      type: 'object',
      properties: {
        gor: { type: 'string', enum: ['nasta', 'forra', 'steg', 'ingredienser', 'starta_timer', 'portioner', 'stang'] },
        steg: { type: 'integer', description: 'Med steg: stegets nummer (1 = första)' },
        portioner: { type: 'integer', description: 'Med portioner: antalet' },
      },
      required: ['gor'],
      additionalProperties: false,
    },
  },
  {
    name: 'styr_tv',
    description:
      'Styr en tv: slå på, stäng av, öppna en app (t.ex. SVT Play), volym, ljud av/på, pausa och spela. Samsung-tv:n via SmartThings klarar allt; tv som styrs med kortkommando (spelrummet) bara på och av. Ett visst program eller avsnitt kan inte väljas härifrån: öppna appen och säg vilket program familjen ska välja.',
    input_schema: {
      type: 'object',
      properties: {
        enhet: { type: 'string', description: 'Tv:ns namn eller rummet, t.ex. "vardagsrummet" (valfritt om det bara finns en)' },
        gor: { type: 'string', enum: ['sla_pa', 'stang_av', 'oppna_app', 'volym', 'volym_upp', 'volym_ner', 'ljud_av', 'ljud_pa', 'pausa', 'spela'] },
        app: { type: 'string', enum: ['svtplay', 'netflix', 'youtube', 'spotify', 'disney', 'prime', 'appletv'], description: 'Med oppna_app' },
        volym: { type: 'integer', description: 'Med volym: 0–60' },
        program: { type: 'string', description: 'Programmet familjen vill se (med oppna_app), så att panelen kan säga vad som ska väljas' },
      },
      required: ['gor'],
      additionalProperties: false,
    },
  },
  {
    name: 'styr_enhet',
    description: 'Tryck på en knapp för en maskin i panelens enhetslista, t.ex. Starta, Pausa, Avbryt, Skicka hem, Slå på, Stäng av, Volym +, Ljud av, Ladda nu, Stoppa, 10 A, Eco på. Fungerar för enheter kopplade via SmartThings och DEFA-laddaren.',
    input_schema: {
      type: 'object',
      properties: {
        enhet: { type: 'string', description: 'Enhetens namn som det står i läget, t.ex. "Tvättmaskinen"' },
        knapp: { type: 'string', description: 'Knappens text, t.ex. "Starta"' },
      },
      required: ['enhet', 'knapp'],
      additionalProperties: false,
    },
  },
  {
    name: 'skapa_rutin',
    description:
      'Skapa en rutin som panelen sedan kör själv, utan dig: när något händer (en maskin blir klar eller startar, en tid, nattens billigaste timme, elpriset passerar en gräns), om villkoren stämmer, gör åtgärderna. ' +
      'Använd när någon ber om något som ska hända återkommande (även när någon kommer hem eller alla har gått) ("säg till när …", "varje kväll …", "ladda när det är billigt"). Enhetsnamn och knappar måste finnas i läget. ' +
      'Använd också för något som ska hända en gång senare (engang: true), t.ex. "stäng av tv:n när speltiden är slut". Rutiner kan inte röra larm, lås eller värmen. En knapp som kräver kortkommando blir en stor knapp på panelen som någon trycker på. Familjen ser rutinen i klartext och säger ja innan den sparas.',
    input_schema: {
      type: 'object',
      properties: {
        namn: { type: 'string', description: 'Kort namn, t.ex. "Glöm inte tvätten".' },
        engang: { type: 'boolean', description: 'true = bara den här gången (rutinen tas bort efteråt, senast vid midnatt). Utelämna för återkommande.' },
        egna_ord: { type: 'string', description: 'Det familjen sa, ordagrant.' },
        nar: {
          type: 'object',
          properties: {
            typ: { type: 'string', enum: ['klar', 'startar', 'klockan', 'billigast', 'pris_over', 'pris_under', 'kommer_hem', 'gar_hemifran', 'speltid_slut'] },
            vem: { type: 'string', description: 'För kommer_hem/gar_hemifran: ett namn från Familjen i läget, "någon" eller (gar_hemifran) "alla". För speltid_slut: ett barns namn eller "barnen" (när alla barn har slut på speltid).' },
            enhet: { type: 'string', description: 'För klar/startar.' },
            efter_min: { type: 'integer', description: 'För klar: vänta så här många minuter först.' },
            tid: { type: 'string', description: 'För klockan: TT:MM.' },
            dagar: { type: 'array', items: { type: 'integer' }, description: 'För klockan: 1 = måndag … 7 = söndag. Utelämna för alla dagar.' },
            fran: { type: 'string', description: 'För billigast: fönstrets start TT:MM, t.ex. 22:00.' },
            till: { type: 'string', description: 'För billigast: fönstrets slut TT:MM, t.ex. 07:00.' },
            ore: { type: 'number', description: 'För pris_over/pris_under: öre/kWh spotpris.' },
          },
          required: ['typ'],
          additionalProperties: false,
        },
        om: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              typ: { type: 'string', enum: ['tid_mellan', 'pris_under', 'pris_over', 'igang', 'hemma', 'ute_under'] },
              vem: { type: 'string', description: 'För hemma: ett namn, "någon" eller "ingen".' },
              grader: { type: 'number', description: 'För ute_under: grader Celsius.' },
              fran: { type: 'string' },
              till: { type: 'string' },
              ore: { type: 'number' },
              enhet: { type: 'string' },
              ja: { type: 'boolean', description: 'För igang: true = enheten går, false = den går inte.' },
            },
            required: ['typ'],
            additionalProperties: false,
          },
        },
        gor: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              typ: { type: 'string', enum: ['saga', 'knapp', 'inkop', 'timer'] },
              text: { type: 'string', description: 'För saga: det panelen ska säga, en mening.' },
              enhet: { type: 'string' },
              knapp: { type: 'string', description: 'För knapp: exakt knapptext, t.ex. "Ladda nu" eller "Stäng av".' },
              sak: { type: 'string' },
              namn: { type: 'string' },
              minuter: { type: 'integer' },
            },
            required: ['typ'],
            additionalProperties: false,
          },
        },
      },
      required: ['namn', 'nar', 'gor'],
      additionalProperties: false,
    },
  },
  {
    name: 'speltid',
    description: 'Ge (+) eller ta (−) speltid på PlayStation i dag, i minuter, via PS Family. Barnens namn och speltid står i läget.',
    input_schema: {
      type: 'object',
      properties: {
        barn: { type: 'string', description: 'Barnets namn, eller "barnen" för alla barn.' },
        minuter: { type: 'integer', description: 'Positivt för mer tid, negativt för mindre, t.ex. 30 eller -15.' },
      },
      required: ['barn', 'minuter'],
      additionalProperties: false,
    },
  },
  {
    name: 'styr_musik',
    description: 'Styr musiken via Spotify Connect: spela, pausa, nästa, förra, volym (0–100), byt högtalare eller starta en av familjens spellistor.',
    input_schema: {
      type: 'object',
      properties: {
        gor: { type: 'string', enum: ['spela', 'pausa', 'nasta', 'forra', 'volym', 'byt_hogtalare'] },
        volym: { type: 'number' },
        hogtalare: { type: 'string', description: 'Högtalarens namn, t.ex. Köket' },
        spellista: { type: 'string', description: 'Spellistans namn' },
      },
      required: ['gor'],
      additionalProperties: false,
    },
  },
  {
    name: 'andra_hemmet',
    description:
      'Ändra husets upplägg när familjen beskriver sitt hem: lägg till våningar och rum, eller flytta enheter till ett annat rum. Använd befintliga våningsnamn när de passar (Övervåning, Entréplan, Källare, Ute).',
    input_schema: {
      type: 'object',
      properties: {
        vaningar: { type: 'array', items: { type: 'object', properties: { namn: { type: 'string' }, rum: { type: 'array', items: { type: 'string' } } }, required: ['namn', 'rum'], additionalProperties: false } },
        flytta: { type: 'array', items: { type: 'object', properties: { enhet: { type: 'string' }, rum: { type: 'string' } }, required: ['enhet', 'rum'], additionalProperties: false } },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'lagg_till_enhet',
    description: 'Lägg till en maskin eller ett föremål i panelens lista (t.ex. en ny diskmaskin, ett luftfilter eller en cykel med service).',
    input_schema: {
      type: 'object',
      properties: {
        namn: { type: 'string' },
        typ: { type: 'string', enum: ['tvatt', 'tork', 'disk', 'dammsugare', 'grasklippare', 'hogtalare', 'tv', 'laddare', 'lampa', 'uttag', 'annat', 'foremal'] },
        rum: { type: 'string' },
        marke: { type: 'string' },
        anteckning: { type: 'string' },
      },
      required: ['namn', 'typ'],
      additionalProperties: false,
    },
  },
];

export class ClaudeError extends Error {}

export function friendlyError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return 'API-nyckeln fungerar inte. Kontrollera den under Inställningar.';
  if (err instanceof Anthropic.PermissionDeniedError) return 'Nyckeln saknar behörighet för den här modellen.';
  if (err instanceof Anthropic.RateLimitError) return 'Claude har för många anrop just nu. Försök igen om en stund.';
  if (err instanceof Anthropic.APIConnectionError) return 'Ingen kontakt med Claude. Är iPaden ansluten till internet?';
  if (err instanceof Anthropic.APIError) return `Claude svarade med ett fel (${err.status ?? 'okänt'}).`;
  if (err instanceof ClaudeError) return err.message;
  return 'Något gick fel när Claude skulle svara.';
}

export class ClaudeClient {
  private client: Anthropic;

  constructor(apiKey: string, private model: string, fetchImpl?: typeof fetch) {
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 60_000, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  }

  private async create(system: string, messages: BetaMessageParam[], tools?: BetaToolUnion[], maxTokens = 2048, effort: 'low' | 'medium' = 'low'): Promise<BetaMessage> {
    const haiku = this.model.startsWith('claude-haiku');
    const res = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: maxTokens,
      // Verktygen och de fasta instruktionerna cachas; läget efter dem ändras varje gång.
      system: [
        { type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: system },
      ],
      messages,
      ...(tools ? { tools } : {}),
      output_config: { effort },
      // Sonnet och Opus: låt API:t ta en reservmodell om en förfrågan avböjs.
      ...(haiku ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
    });
    if (res.stop_reason === 'refusal') throw new ClaudeError('Claude ville inte svara på det.');
    return res;
  }

  /** Snabb kontroll av nyckel och modell. */
  async ping(): Promise<string> {
    const res = await this.create('Läget just nu: test från inställningarna.', [{ role: 'user', content: 'Svara bara med en kort hälsning på svenska.' }], undefined, 256);
    return textOf(res.content) || 'Hej!';
  }

  /** Morgonbeskedet: en kort text och högst ett förslag. */
  async brief(context: string): Promise<{ text: string; proposal: string }> {
    const res = await this.create(
      'Läget just nu:\n' + context,
      [
        {
          role: 'user',
          content:
            'Skriv dagens morgonbesked till familjen. Max tre meningar, börja med en hälsning med namnet. ' +
            'Ta med det viktigaste: kalla rum, elpriset i dag och vad värmeplanen gör, kalendern. ' +
            'Finns PANELENS RÅD I DAG i läget: ta med det med samma siffror. Räkna aldrig själv på priser. ' +
            'Svara med exakt två rader:\nBESKED: <texten>\nFÖRSLAG: <ett konkret förslag som kan besvaras med ja/nej, eller "inget">',
        },
      ],
      undefined,
      1024,
    );
    return parseBrief(textOf(res.content));
  }

  /** En eller två meningar till familjen, bara från givna fakta (händelser, Varför? i Dagboken). */
  async short(fakta: string, uppgift: string, maxTokens = 300): Promise<string> {
    const res = await this.create('Fakta från panelen (det enda du vet om saken):\n' + fakta, [{ role: 'user', content: uppgift + ' Svara med högst två korta meningar, utan hälsning. Hitta inte på något som inte står i fakta.' }], undefined, maxTokens);
    return textOf(res.content);
  }

  /** Familjeplaneringen: överblick och konkreta förslag för två veckor, som JSON. Tänkandet räknas in i max_tokens, så taket är högt. */
  async planera(fakta: string): Promise<Plan | null> {
    const res = await this.create('Familjens kalender, från panelen (det enda du vet):\n' + fakta, [{ role: 'user', content: PLAN_UPPGIFT }], undefined, 8000);
    const text = textOf(res.content);
    const plan = tolkaPlan(text);
    // Syns i diagnosen (planera fel): varför svaret inte gick att läsa.
    if (!plan) throw new Error(`svaret gick inte att läsa (${res.stop_reason ?? '?'}, ${text.length} tecken): ${text.slice(0, 120)} … ${text.slice(-80)}`);
    return plan;
  }

  /** En fråga om familjens kalender ("Hitta tid för middag tillsammans"). */
  async fragaPlan(fakta: string, fraga: string): Promise<PlanSvar | null> {
    const res = await this.create('Familjens kalender, från panelen (det enda du vet):\n' + fakta, [{ role: 'user', content: `${FRAGA_UPPGIFT}\n\nFrågan: ${fraga}` }], undefined, 4000);
    return tolkaSvar(textOf(res.content));
  }

  /** En mening ("semester Erik 28 dec–3 jan") som en händelse att lägga in. */
  async nyHandelse(fakta: string, text: string): Promise<NyHandelse | null> {
    const res = await this.create(fakta, [{ role: 'user', content: `${NY_UPPGIFT}\n\nMeningen: ${text}` }], undefined, 1500);
    return tolkaNy(textOf(res.content));
  }

  /** Veckans sammanfattning till familjen, bara från panelens siffror. */
  async vecka(fakta: string): Promise<string> {
    const res = await this.create(
      'Veckan i huset, räknat av panelen (det enda du vet):\n' + fakta,
      [{ role: 'user', content: 'Skriv veckans sammanfattning till familjen på söndagskvällen: tre till fyra korta, vardagliga meningar. Det viktigaste först, gärna något som gick bra, och högst en sak att göra nästa vecka om fakta ger en. Använd siffrorna som de står och hitta inte på något.' }],
      undefined,
      500,
    );
    return textOf(res.content);
  }

  /**
   * Gör ett recept pedagogiskt: ett moment per steg, korta meningar, exakta mängder och tider.
   * `kalla` är receptet (JSON) eller sidans text. Svarar med receptet som JSON, eller null.
   */
  async recept(kalla: string): Promise<KureratRecept | null> {
    const res = await this.create(
      'Receptet som familjen skickat till köket (från en webbsida):\n' + kalla.slice(0, 24_000),
      [{ role: 'user', content: RECEPT_UPPGIFT }],
      undefined,
      4000,
    );
    return tolkaKureratRecept(textOf(res.content));
  }
  /**
   * Läs ut vad något delat är: kalenderhändelser, en instruktion, en plats eller inget.
   * `bild` är en jpeg i base64 (skolbrev, inbjudan som skärmdump).
   */
  async tolka(kalla: { text?: string; bild?: string }, idag: Date, avsikt?: 'kalender'): Promise<Tolkning | null> {
    const content: BetaContentBlockParam[] = [];
    if (kalla.bild) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: kalla.bild } });
    content.push({ type: 'text', text: (kalla.text ? `Det som delades:\n${kalla.text.slice(0, 20_000)}\n\n` : '') + tolkaUppgift(idag, avsikt) });
    const res = await this.create('Familjen delar något från telefonen till panelen.', [{ role: 'user', content }], undefined, 3000);
    return tolkaTolkning(textOf(res.content));
  }

  /** Läkemedelskollen: läs av skärmbilder (jpeg i base64) och sidtext från apoteket eller 1177. Svaret är JSON. */
  async lakemedel(bilder: string[], text: string, uppgift: string): Promise<string> {
    const content: BetaContentBlockParam[] = [
      ...bilder.map((data): BetaContentBlockParam => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })),
      { type: 'text', text: (text ? `Text från sidan som delades:\n${text.slice(0, 40_000)}\n\n` : '') + uppgift },
    ];
    const res = await this.create('Familjen visar skärmbilder eller en sida med recept eller läkemedelsuttag. Läs bara av det som står.', [{ role: 'user', content }], undefined, 6000);
    return textOf(res.content);
  }

  /** Ett kort råd inför en bilresa, byggt bara på fakta som panelen räknat fram. */
  async trip(facts: string): Promise<string> {
    const res = await this.create(
      'Resan som familjen tittar på (från vägvalet, vädret och Trafikverket):\n' + facts,
      [{ role: 'user', content: 'Ge ett kort råd inför resan: högst två meningar, det viktigaste först, till exempel när de bör åka och vad de ska tänka på. Hitta inte på något som inte står i fakta.' }],
      undefined,
      400,
    );
    return textOf(res.content);
  }

  /**
   * Ett samtalssteg. Returnerar Claudes text och eventuella verktygsanrop som
   * familjen ska godkänna. `history` uppdateras på plats.
   */
  async step(context: string, history: BetaMessageParam[]): Promise<{ text: string; calls: ToolCall[] }> {
    // Samtalet: lite mer eftertanke, så att siffror och verktyg blir rätt.
    const res = await this.create('Läget just nu:\n' + context, history, TOOLS, 2048, 'medium');
    history.push({ role: 'assistant', content: res.content as BetaContentBlock[] });
    const calls: ToolCall[] = [];
    for (const b of res.content) if (b.type === 'tool_use') calls.push({ id: b.id, name: b.name, input: b.input as Record<string, unknown> });
    return { text: textOf(res.content), calls };
  }
}

/**
 * Håll samtalet kort: högst `max` meddelanden, och alltid med början i en vanlig fråga
 * (aldrig mitt i ett verktygsanrop, som API:t då skulle neka).
 */
export function trimHistory(h: BetaMessageParam[], max: number): BetaMessageParam[] {
  if (h.length <= max) return h;
  const tail = h.slice(h.length - max);
  const start = tail.findIndex((m) => m.role === 'user' && typeof m.content === 'string');
  return start < 0 ? [] : tail.slice(start);
}

export function textOf(content: BetaContentBlock[]): string {
  return content
    .filter((b): b is Extract<BetaContentBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
}

export function parseBrief(raw: string): { text: string; proposal: string } {
  const text = raw.match(/BESKED:\s*([\s\S]*?)(?:\n\s*FÖRSLAG:|$)/i)?.[1]?.trim();
  const proposal = raw.match(/FÖRSLAG:\s*(.*)/i)?.[1]?.trim() ?? '';
  return {
    text: text || raw.trim(),
    proposal: /^inget\.?$/i.test(proposal) ? '' : proposal,
  };
}

const ROOM_NAMES: Record<string, string> = {
  kok: 'köket', vardagsrum: 'vardagsrummet', sovrum: 'sovrummet', barnens_rum: 'barnens rum', kallare: 'källaren', ute: 'ute', alla: 'hela huset',
};

/** Ett verktygsanrop som en svensk mening, för stegen familjen godkänner. */
export function describeCall(c: ToolCall): string {
  const i = c.input;
  switch (c.name) {
    case 'lagg_till_inkop': {
      const s = (i.saker as string[] | undefined) ?? [];
      return `Lägga till ${s.join(', ')} på inköpslistan.`;
    }
    case 'starta_timer':
      return `Starta en timer: ${String(i.namn)}, ${Number(i.minuter)} min.`;
    case 'lagg_till_handelse':
      return `Lägga in ”${String(i.titel)}” ${String(i.datum)}${i.tid ? ' kl ' + String(i.tid) : ''} i kalendern.`;
    case 'byt_varmelage':
      return `Byta värmeläge till ${String(i.lage)}.`;
    case 'valj_hemlage':
      return `Välja hemläget ${String(i.lage)}.`;
    case 'tand_slack': {
      const rum = ROOM_NAMES[String(i.rum)] ?? String(i.rum);
      const n = Number(i.niva);
      return n <= 0 ? `Släcka i ${rum} (simulerat).` : `Tända i ${rum} på ${n} % (simulerat).`;
    }
    case 'styr_enhet':
      return `${String(i.enhet)}: ${String(i.knapp).toLowerCase()}.`;
    case 'styr_tv': {
      const tv = i.enhet ? `Tv:n (${String(i.enhet)})` : 'Tv:n';
      const appar: Record<string, string> = { svtplay: 'SVT Play', netflix: 'Netflix', youtube: 'YouTube', spotify: 'Spotify', disney: 'Disney+', prime: 'Prime Video', appletv: 'Apple TV' };
      const gor: Record<string, string> = {
        sla_pa: 'slå på', stang_av: 'stäng av', volym: `volym ${Number(i.volym ?? 0)}`, volym_upp: 'höj volymen', volym_ner: 'sänk volymen',
        ljud_av: 'stäng av ljudet', ljud_pa: 'slå på ljudet', pausa: 'pausa', spela: 'spela',
        oppna_app: `öppna ${appar[String(i.app)] ?? String(i.app ?? 'appen')}${i.program ? ` för ${String(i.program)}` : ''}`,
      };
      return `${tv}: ${gor[String(i.gor)] ?? String(i.gor)}.`;
    }
    case 'recept': {
      const gor: Record<string, string> = { nasta: 'nästa steg', forra: 'förra steget', steg: `steg ${Number(i.steg ?? 1)}`, ingredienser: 'visa ingredienserna', starta_timer: 'starta timern i steget', portioner: `${Number(i.portioner ?? 4)} portioner`, stang: 'stäng receptet' };
      return `Receptet: ${gor[String(i.gor)] ?? String(i.gor)}.`;
    }
    case 'lagg_till_enhet':
      return `Lägga till ${String(i.namn)} i Hemmet.`;
    case 'styr_musik': {
      const what = { spela: 'spela', pausa: 'pausa', nasta: 'nästa låt', forra: 'förra låten', volym: `volym ${String(i.volym ?? '')} %`, byt_hogtalare: 'byt högtalare' }[String(i.gor)] ?? String(i.gor);
      return [what, i.hogtalare ? `på ${String(i.hogtalare)}` : '', i.spellista ? `spellistan ${String(i.spellista)}` : ''].filter(Boolean).join(', ') + '.';
    }
    case 'andra_hemmet': {
      const v = ((i.vaningar as { namn: string; rum: string[] }[]) ?? []).map((f) => `${f.namn}: ${f.rum.join(', ')}`);
      const m = ((i.flytta as { enhet: string; rum: string }[]) ?? []).map((x) => `${x.enhet} till ${x.rum}`);
      return `Ändra hemmets upplägg. ${[...v, ...m].join('. ')}.`;
    }
    case 'skapa_rutin':
      return `Spara rutinen ”${String(i.namn)}”.`;
    case 'speltid': {
      const m = Math.round(Number(i.minuter) || 0);
      const vem = /^(barnen|alla|båda)$/i.test(String(i.barn)) ? 'barnen' : String(i.barn);
      return m >= 0 ? `Ge ${vem} ${m} minuter mer speltid i dag.` : `Ta bort ${-m} minuter speltid för ${vem} i dag.`;
    }
    default:
      return `${c.name}`;
  }
}
