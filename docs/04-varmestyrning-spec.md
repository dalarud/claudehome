# Värmestyrning mot spotpris – specifikation

## Mål
Minimera elkostnaden för värme och varmvatten utan att bryta familjens komfortregler. När priset är mycket högt får det bli svalare en begränsad tid; huset förvärms före dyra timmar och återhämtar sig efter.

## Indata
- Spotpris per timme (eller kvart) för i dag och i morgon: Nord Pool, SE3, SEK inkl. moms + nätavgift/energiskatt om känt. Jönköping Energi har ingen effektavgift, så styrningen kapar inte effekttoppar.
- Rumstemperaturer per rum (TIMMERFLOTTE m.fl.).
- Utetemperatur och prognos.
- Pumpens tillstånd via Modbus: framledning, börvärde, kompressor, varmvattenladdning, intern tillsats.
- Kalenderhändelser som påverkar (t.ex. "hantverkaren 08–12" → vardagsrum 21°).

## Utdata
- Tillfällig förskjutning av rumstemperaturinställningen (eller kurvan) – verifierat register.
- Flytt av varmvattenladdning till billiga timmar, om det finns ett verifierat register (se nedan).
- Källarens värmefläkt slås aldrig på automatiskt (se `docs/01-hus-och-varme.md`). Panelen kan påminna. En smart kontakt får bara slå av.

## Lägen (väljs av familjen i panelen)
| Läge | Max sänkning | Max tid i följd | Kommentar |
|---|---|---|---|
| Komfort | 0° | – | Flyttar bara förvärmning, aldrig svalare |
| Balans | 1° | 3 h | Standard |
| Sparsam | 2° | 4 h | |

## Rumsregler (hårda gränser, vinner alltid)
- Kök/vardagsrum: mål 21°.
- Sovrum: 19° nattetid.
- Barnens rum: **aldrig under 20°**.
- Källare: värmefläkten styrs av familjen. Panelen kan påminna när det är billig el och källaren är under 18°.

## Algoritm (första version)
1. Varje dygn när morgondagens priser publiceras: klassa timmar som billig / normal / dyr / topp (percentiler mot dygnets fördelning + absoluta trösklar).
2. Planera per timme: n = normal, p = förvärm (+0,5–1° före dyra block), s = sänk (inom lägets gränser), v = varmvatten.
3. Förvärm i timmarna närmast före ett dyrt block, aldrig så kraftigt att intern tillsats startar.
4. Avbryt sänkning direkt om ett rum med hård gräns närmar sig gränsen.
5. Kör om planen varje timme med faktiska temperaturer.
6. Logga varje ändring i Dagboken (vad, varför, beräknad besparing) med Ångra.

## Varmvatten mot billiga timmar
Familjen vill detta om det räcker för förbrukningen.

**Hur mycket ryms:** Calibra har en inbyggd beredare på ca 180 liter (kontrollera på typskylten). Från 10° till 55° rymmer den ca 9 kWh värme. Pumpen mätte 12,3 kWh tappvatten den 16 dec fram till kl. 12. Om förbrukningen är i den storleken räcker en enda nattladdning inte för hela dygnet.

**Därför:**
1. **Mät först (fas 1).** Logga en vecka: varmvattnets temperatur, när pumpen laddar och energin för tappvatten. Då syns när familjen duschar och hur långt en full tank räcker.
2. **Hellre spärra dyra timmar än flytta allt.** Pumpen laddar som vanligt, men hoppar över de dyraste timmarna (oftast 07–09 och 17–20) om tanken har mer än en viss temperatur. Ladda gärna i nattens billigaste timmar före morgonduscharna.
3. **Höj inte temperaturen för att lagra mer.** Över ca 55–60° sjunker verkningsgraden kraftigt, och då kan elpatronen gå in. Elpatronen ska undvikas.
4. **Vakt:** om varmvattnet är under en golvnivå (t.ex. 40°) laddar pumpen alltid, oavsett pris.

**Register:** start- och stopptemperatur för varmvatten eller en spärr. De ska verifieras mot Thermias Genesis-dokumentation och provas på läsning först, som alla register.

**Förväntad vinst:** måttlig. Varmvattnet drar ca 4–7 kWh el per dygn. Med 0,3–1 kr i prisskillnad blir det några hundra till drygt tusen kronor per år. Siffran blir säkrare efter mätveckan.

## Mått att följa
- Kronor jämfört med "ingen styrning" (samma förbrukningsprofil till dygnsmedelpris).
- Intern tillsats ska vara 0 kWh.
- Tid under komfortgräns per rum.
- COP per dygn för värme respektive varmvatten.

## Fail-safe
Om HA eller Modbus slutar svara återställs inget aktivt; pumpens egna inställningar (kurva 37, rumstemp 22) gäller. Därför ska alla skrivningar vara tillfälliga avvikelser som återställs automatiskt efter en timeout.
