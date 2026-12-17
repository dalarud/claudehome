# Programvaran – hur delarna hänger ihop

```
Nord Pool ──► sensor.claude_home_elpris ─┐
Rumsgivare (TIMMERFLOTTE) ───────────────┤
Thermia via Modbus (fas 1) ──────────────┤
                                         ▼
                AppDaemon: varmestyrning.py  ──►  heatplan/ (planerare, vakt, modell)
                   │  varje timme + när ett rum med hård gräns ändras
                   ├─► sensor.claude_home_varmeplan   (plan, text, kostnad, status)
                   ├─► sensor.claude_home_dagbok      (dagens poster, Ångra)
                   ├─► modbus.write_register          (bara om verifierat + påslaget)
                   └─► switch (källarens elelement)   (bara billiga timmar + behörighet)

ai_task (Anthropic) 06:30 ──► sensor.claude_home_morgonbesked (text + förslag)

Panelen (webbläsare) ◄── websocket ──► Home Assistant
   läser: entiteterna ovan + ljus, lås, larm, kalender, att göra
   gör:   skript (ångra, godkänn, svar, hemläge), light/lock/alarm-tjänster med kod
```

### Fristående läge (före Home Assistant)

```
elprisetjustnu.se (SE3) ─┐
Open-Meteo (väder) ──────┤
                         ▼
   Panelen i webbläsaren: src/heat/heatplan.ts (samma algoritm, TypeScript)
     ├─ plan varje timme, skuggläge (ingen pump)  ├─ dagbok, listor, timers, larmkod
     └─ Claude direkt (egen API-nyckel, verktyg med ja-steg)   → localStorage på enheten
```

Panelen kan köras på en iPad utan HA och utan pump. Planen räknas på riktiga priser och väder men skickas ingenstans. Python- och TypeScript-planeraren hålls identiska av ett paritetstest: `tools/gen_parity_fixtures.py` skriver Python-svaren till `panel/src/heat/parity.json` och `npm test` jämför. Se `panel/README.md`.

Maskiner och föremål ligger i ett register i det fristående läget (`panel/src/data/devices.ts`).
SmartThings nås via en Netlify Edge Function som håller inloggningen (Blobs) och ligger
bakom panelens kodspärr. Dreame och Nest styrs tills vidare med kortkommandon i iPadens
Genvägar-app, eftersom de saknar öppna API:er för webben. Elbilsladdaren (DEFA) nås via
en egen Edge Function mot DEFA:s moln med sms-inloggning. Allt som finns i SmartThings och
DEFA läggs in i vyn Hemmet automatiskt; inloggningarna görs under Kopplingar.
Hem ritar huset som en bild med våningar och rum, och hur Hem ser ut och är upplagt
ändras under Anpassa (`#/anpassa`). Upplägget sparas lokalt i webbläsaren.

**Claude-hubben.** Claude föreslår, familjen bestämmer, och det som körs är regler utan AI.
Förslagen visar alltid vad panelen såg. Rutiner (när – om – gör) skrivs av Claude utifrån
familjens egna ord eller väljs bland färdiga. De körs av panelen och loggas i Dagboken med
orsak och Ångra. Husets regler hålls av koden och inte av prompten: rutiner har inga
åtgärder för larm, lås eller värme. Vyn visar ordagrant vad som skickas till Claude. När
Home Assistant tar över blir rutinerna HA-automationer med samma format.

**Bilen och familjen.** Två Edge Functions till, båda bakom kodspärren och med data i
Netlify Blobs: `kia.ts` (`/kia`) loggar in mot Kia Connect som Kia-appen och hämtar bilens
läge högst var femte minut. Den kan förvärma, ladda och låsa men aldrig låsa upp. `plats.ts`
(`/plats`) tar emot positioner från familjens iPhones (Genvägar-automationer, en hemlig token
per person; bara `/plats/rapport/*` är öppen) och sparar bara den senaste. Panelen räknar
hemma/borta (150 m eller SmartThings-närvaro). Det matar Dagboken, rutinernas
`kommer_hem`/`gar_hemifran`/`hemma`, förslagen och kartan (`#/karta`). Claude får bara
hemma/borta om familjen inte väljer annat. Med Home Assistant motsvaras detta av
`person.*`, `device_tracker.*` och Kia-integrationen i HA.

## Resor (panel/src/data/resa.ts, panel/src/components/ch-resa.ts)

Resor planeras på kartan och i telefonen: fri sökning (Photon, annars Nominatim) eller sparade resmål (`/plats/mal`, samma lista överallt). Vägen kommer från OSRM med alternativ, vädret längs vägen från Open-Meteo vid avresetiden och, med Trafikverkets gratisnyckel på servern (`/resa`), väglag, vägytans temperatur, olyckor och vägarbeten nära rutten. En regelbaserad bedömning (`assess`) väger ihop det med elbilens räckvidd i kyla och lägger på restid vid snö och halka. Claude formulerar ett kort råd när enheten har en nyckel, men bestämmer inget.

**Claude planerar längre resor** (`netlify/edge-functions/claude.ts`, `/claude/resa`). Familjen skriver eller säger önskemålen ("i morgon till Falun, åker 08.30, äta runt 11–12, bada på vägen"). Claude arbetar med verktyg på servern: söka platser, räkna vägen med klockslag längs den, hitta mat, bad, laddning, sevärdheter och rastplatser nära vägen (OpenStreetMap via Overpass, `netlify/lib/platser.ts`), väder och Trafikverkets läge. Planen lämnas strukturerad (stopp med tider och varför, varningar, högst ett par egna idéer) och strömmas till panelen eller telefonen. Den senaste planen sparas (`/claude/senaste`) så att en resa som planerats på panelen kan köras från telefonen. Nyckeln läggs på servern först när familjen trycker på det under Kopplingar › Claude. Planerna görs med Opus.

**Navigering i telefonen** (`src/data/navi.ts`, `src/components/ch-navi.ts`). Sväng för sväng genom alla stopp. Kartan är MapLibre med OpenFreeMaps mörka vektorkarta (hus i 3D), vriden i färdriktningen och lutad, med bilen alltid i bild; mellan GPS-lägena gissas bilens läge av farten så att kartan glider mjukt. Fart och hastighetsgräns (OpenStreetMap via `/resa/fartgrans`, döljs om den inte går att hämta), Trafikverkets händelser framåt och resans förlopp med stopp visas. Vägen och manövrerna kommer från OSRM, svenska instruktioner, uppläsning med telefonens svenska röst, skärmen hålls vaken, ny väg efter tre positioner i rad utanför vägen. Begränsningar: det är en webbsida, så den måste vara öppen med skärmen på; ingen CarPlay; restiderna saknar köer i realtid (händelser kommer från Trafikverket). `?navsim` kör en simulerad resa för test. Google Maps, Apple Kartor och Waze finns kvar som alternativ.

## Beslut

**Värmen bestäms utan AI.** `heatplan/` är vanlig Python utan beroenden. Samma indata ger alltid samma plan. Claude formulerar morgonbeskedet och svarar på frågor men fattar inga beslut om värmen.

**AppDaemon i stället för egen integration eller pyscript.** Logiken testas utan HA (`pytest`), appen kör i egen process och kan inte fälla HA, och `terminate()` återställer pumpen.

**Skuggläge först.** Så länge `write.verified` är `false` eller `input_boolean.claude_home_skriv_till_pumpen` är av, räknar styrningen och loggar "Skuggläge: …" men skickar inget. Så kan planen följas i panelen i flera veckor innan något skrivs.

**Samma planerare på två ställen.** I HA körs Python-versionen (dygnet runt, även när skärmen är av). Fristående kör panelen TypeScript-porten. Ändringar görs i Python först, sedan i porten, och paritetstestet måste gå igenom.

**Claude från webbläsaren bara i fristående läge.** Nyckeln matas in på plattan och sparas där, aldrig i filerna. I HA-läget går Claude via Anthropic-integrationen i HA.

**Panelen loggar in som en vanlig HA-användare.** Ingen token i filer under `/local` (de kan läsas utan inloggning). Panelen anropar skript i stället för att avfyra händelser, eftersom bara administratörer får avfyra händelser.

## Algoritmen (heatplan/planner.py)

1. Klassa timmarna: billig / normal / dyr / topp, med percentiler mot dygnet *och* absoluta trösklar (80 / 200 / 300 öre).
2. Jämnt dygn (spridning < 40 öre) → ingen avvikelse.
3. Sparblock: dyraste sammanhängande fönstret i varje dyr period, högst lägets antal timmar, minst 150 öre i snitt, minst 2 timmar mellan blocken.
4. Förvärmning de 3 timmarna före varje block, om de är minst 20 % billigare.
5. Varmvatten i nattens billigaste 3 sammanhängande timmar (00–07), om behörigheten är på.
6. Rampning: förskjutningen får öka högst 0,5° per timme – både vid förvärmning och återgång efter sparblock – så att elpatronen inte startar.

Rumsvakten (`guard.py`) körs på varje timme med faktiska temperaturer och avbryter sänkningen om ett rum med hård gräns är nära gränsen, om dess temperatur saknas eller är gammal, eller om ett rum redan ligger under lägets golv. Förvärmning stoppas om tillsatsen är igång.

## Husmodellen (heatplan/thermal.py)

En enkel modell för prognos ("Vardagsrum lägst 20,0° kl 19") och kronor: värmeförlust 0,19 kW/K, värmekapacitet 7,6 kWh/K (tidskonstant 40 h), pumpen höjer högst 0,7°/h, COP 4. Värdena är uppskattade från mätningen 16 dec. **Kalibrera mot loggad data** innan kronorna tas på allvar.

## Mått

- Prognos: `estimate()` jämför planen med samma dygn utan styrning.
- Utfall enligt specen: `realized_savings()` – faktisk förbrukning mot samma förbrukning till dygnsmedelpris.
- Månadens besparing i panelen är summan av dagliga *prognoser* för aktiva dygn.
