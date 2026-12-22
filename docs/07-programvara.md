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
     └─ Claude direkt (egen API-nyckel, verktyg med ja-steg)   → localStorage + servern (/data)
```

Panelen kan köras på en iPad utan HA och utan pump. Planen räknas på riktiga priser och väder men skickas ingenstans. Python- och TypeScript-planeraren hålls identiska av ett paritetstest: `tools/gen_parity_fixtures.py` skriver Python-svaren till `panel/src/heat/parity.json` och `npm test` jämför. Se `panel/README.md`.

Maskiner och föremål ligger i ett register i det fristående läget (`panel/src/data/devices.ts`).
SmartThings nås via en Netlify Edge Function som håller inloggningen (Blobs) och ligger
bakom panelens kodspärr. Dreame och Nest styrs tills vidare med kortkommandon i iPadens
Genvägar-app, eftersom de saknar öppna API:er för webben. Elbilsladdaren (DEFA) nås via
en egen Edge Function mot DEFA:s moln med sms-inloggning. Allt som finns i SmartThings och
DEFA läggs in i vyn Hemmet automatiskt; inloggningarna görs under Kopplingar.
Hem ritar huset som en bild med våningar och rum, och hur Hem ser ut och är upplagt
ändras under Anpassa (`#/anpassa`).

**Läget sparas på servern.** Dagboken, behörigheter, enheter, rutiner, regler, upplägget med
våningar och rum och resten av panelens sparade läge ligger på servern (`/data`,
`panel/netlify/edge-functions/data.ts`), inte bara i surfplattans webbläsare. Alla
väggpaneler delar samma läge; varje skärm har kvar en kopia i webbläsaren och klarar sig
utan nät. Synken (`panel/src/data/sync.ts`) skickar bara nycklar som ändrats och hämtar
var 30:e sekund. Den som skriver sist vinner per nyckel, utom Dagboken som slås ihop rad
för rad (`panel/netlify/lib/data.ts`). En skärm som aldrig synkat tar serverns läge, tar
med sina egna dagboksrader och sparar först sitt eget läge som kopia. Servern sparar en
kopia per dag i 14 dagar; de kan återställas under Inställningar → Sparat på servern
(läget innan sparas också). API-nyckeln, larmkodens hash och skärmens egna inställningar
(vila, natt, modell) stannar på varje skärm.

**Kopplingarnas hälsa.** `/halsa` (`panel/netlify/edge-functions/halsa.ts`, logiken i
`panel/netlify/lib/halsa.ts`) säger vilka inloggningar som håller på att gå ut eller har
slutat fungera. Den läser bara det som redan sparats: PlayStation-nycklarnas utgång,
SmartThings personliga nyckel (gäller ett dygn) och fel som edge-funktionerna antecknar när
en tjänst säger nej till inloggningen (`noteraFel` i `halsa-fel.ts`: PlayStation,
SmartThings, DEFA, Spotify, Trafikverket; Kia sparar sitt eget). Panelen visar det under
Kopplingar, skriver en rad i Dagboken och säger det på Hem. Servern kollar var tredje timme
och skickar push till telefonerna 7 och 2 dagar före en känd utgång, när den gått ut, och
när ett fel funnits en timme. Varje varning skickas en gång.

**Claude-hubben.** Claude föreslår, familjen bestämmer, och det som körs är regler utan AI.
Förslagen visar alltid vad panelen såg. Rutiner (när – om – gör) skrivs av Claude utifrån
familjens egna ord eller väljs bland färdiga. De körs av panelen och loggas i Dagboken med
orsak och Ångra. Husets regler hålls av koden och inte av prompten: rutiner har inga
åtgärder för larm, lås eller värme. Vyn visar ordagrant vad som skickas till Claude. När
Home Assistant tar över blir rutinerna HA-automationer med samma format.

**Rösten: ”Hej Claude”** (`panel/src/voice/`, `panel/src/components/ch-rost.ts`). Slås på
under Inställningar › Claude. iPaden lyssnar själv: en enkel röstdetektor (`tal.ts`) klipper
ut det som sägs och KB:s svenska Whisper (KBLab/kb-whisper-tiny eller -base, ”snabb” eller
”noggrann”) gör om det till text i en egen tråd (`stt-worker.ts`, transformers.js). Modellen
laddas ner en gång (120–200 MB) och sparas i webbläsaren; motorn (onnxruntime-web) hämtas från
jsDelivr, eftersom den är för stor för Cloudflare-workern. WebGPU används när iPaden har det,
annars processorn (ett par sekunder per mening). Inget ljud lämnar iPaden. Bara orden efter
väckningsordet (`ord.ts`: ”hej Claude”, även när det hörs som ”Klaude” eller ”Claudia”) går
till Claude, märkta så att svaret blir kort nog att läsas upp. Rutan visar det som hördes,
Claudes svar och stegen. Ja och nej går att trycka eller säga, och svaret läses upp med
iPadens svenska röst; mikrofonen är dövad under tiden. Flera saker i en mening blir flera
steg som godkänns med ett ja. Det som ska hända senare blir en rutin, även bara för en gång
(`engang`), t.ex. ”när barnens speltid är slut” (`speltid_slut`, panelen räknar ned speltiden
sekund för sekund). Verktyget `speltid` ger eller tar tid i PS Family. Enheter som styrs med
kortkommandon (tv:n i spelrummet) kan inte köras utan ett tryck på iPaden. Där visar panelen
i stället en stor knapp och säger till. Mikrofonen i headern visar läget, och ett tryck på den
lyssnar direkt, utan väckningsordet. iPaden frågar om mikrofonen. Efter en omladdning startar
den vid första trycket, eftersom Safari kräver det.

**Tv och SVT Play** (`panel/src/data/svtplay.ts`, verktygen `svtplay` och `styr_tv`). `svtplay`
läser SVT:s öppna programgränssnitt (Contento, GraphQL på api.svt.se, ingen nyckel, appen
presenterar sig som `hemmet-panel-prod`): sök program, senaste avsnitt med längd och tablån för
SVT 1, SVT 2, SVT Barn, Kunskapskanalen och SVT 24. Det körs direkt, utan ja. `styr_tv` styr
Samsung-tv:n via SmartThings: på, av, volym, ljud, paus och spela, och öppnar appar med
`custom.launchapp` (SVT Plays Tizen-id `5exPmCT0nz.svtplay` lästes från vår egen tv; de andra
apparnas id är de som brukar anges för Samsung och kan behöva rättas). Ett visst avsnitt går inte
att välja härifrån, så Claude säger vad som ska väljas. ”Stäng av när programmet är slut” blir en
engångsrutin på klockslaget nu + avsnittets längd + 5 minuter. Tv:n i spelrummet (kortkommandon)
kan bara slås på och av, med den stora knappen.

**På iPad används iPadens egen taligenkänning** (samma som diktering, `SpeechRecognition` i
Safari) i stället för Whisper. Whisper i Safari kraschade appen på iPaden av minnesbrist, även
den minsta modellen och även på processorn. Ljudet går då via Apples taligenkänning. Den
lyssnar hela tiden, startas om när den stannar och räknar en mening som klar när texten stått
still i drygt en sekund. Därefter samma väckningsord och samma ruta som ovan. Kräver att
Diktering är på (Inställningar › Allmänt › Tangentbord). På andra enheter används Whisper. Där
hämtas modellen och motorn via panelens egen server (`cloudflare/modell.ts`, `/hf/` och `/ort/`),
eftersom vissa nät stoppar huggingface.co och jsDelivr. Om en laddning kraschar appen provar
panelen den snabba modellen och pausar sedan rösten (`ch-rost-laddar` i localStorage).
Felsökning: `/diag` tar emot korta händelser från panelen (skärm, röst, omstarter) och visar
de senaste 400; de senaste syns också under Inställningar › Skärmen.

**Veckan** (`panel/src/data/vecka.ts`). Söndag kväll efter 19 räknar panelen ihop de senaste
sju dagarna ur Dagboken och lagringen: rutiner som körts, saker Claude gjort efter ja, det som
ångrats, speltid, maskinstarter, värmeplanens beräknade besparing (skuggläge) och kopplingar
som behöver något. Claude (Haiku) skriver tre–fyra meningar av det, annars används en enkel
text. Den hamnar på Hem, i Dagboken (”Veckan”) och som push till telefonerna, en gång per
ISO-vecka (`veckaSagd`, synkas mellan skärmarna). Claude-vyn visar den senaste och kan göra en
direkt utan att skicka den.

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

**Resan och hemmet** (principer i `docs/08-resan.md`). Telefonen frågar en gång om resan får delas med hemmet. Då skickar den läge, ankomst som spann och andel av resan till `/resa/pagaende` var 30:e sekund; panelen visar det på Hem och kartan, och raden tas bort när man avslutar (framme-raden städas efter fem minuter). Går resan hem kan man i navigatorn kryssa i det panelen ska göra när bilen är nära (`/resa/hemval`, de knappar i Hemmet som går att ångra). Panelen gör det en gång per resa och skriver det i Dagboken med Ångra. I navigatorn finns också paus efter två timmars körning (rastplatser framåt via `/resa/platser`) och **Fråga Claude** (`/claude/fraga`): kort röstfråga, kort uppläst svar, och ett stopp som läggs till först när föraren trycker.

## PlayStation (panel/netlify/edge-functions/ps.ts, panel/src/components/ch-spel.ts)

Speltid för barnen i PS Family: vad de spelar, använt och kvar i dag, och knappar för att ge eller ta tid: −5, +5, +15, +30 och +60 minuter (Familjen › Speltid, Kopplingar › PlayStation och telefonen). Sony har inget öppet API; anropen följer det öppna paketet psnfamily och använder PS Family-appens identitet. Det är inofficiellt och kan sluta fungera. Familjeansvarigas npsso byts mot nycklar en gång och sparas inte; nycklarna räcker ungefär två månader. Dagens gräns läses färskt (en ändring för i dag går före veckoschemats rad för i dag) och den nya gränsen räknas i hela minuter, aldrig under fem minuter. PS Family-appen väljer bara i kvartar, men inget tyder på att Sony kräver det. Visar Sony ändå en gräns avrundad till kvartar efter en ändring sparar panelen det (`steg` i lagringen) och räknar i kvartar därefter; knapparna blir då −15/+15/+30/+60. Sonys `updateTodaysPlaytimeLimit` lägger till värdet som skickas (delta): familjen såg +1 h bli +2 h när panelen skickade den nya gränsen (dec 2026). Panelen skickar därför skillnaden, läser sedan tillbaka från Sony och kontrollerar att gränsen blev rätt. Gör Sony på det andra sättet rättar panelen direkt och sparar det (`satt` i lagringen); blir det fel ändå står det i Dagboken. Ångra sätter tillbaka den tidigare gränsen. Kvar i dag visas på minuten och under tio minuter på sekunden. Medan ett barn spelar räknar panelen ned sekund för sekund från när Sony senast räknade speltiden (`lastUpdatedDate`; är den äldre än 20 minuter från när panelen hämtade). Vet servern när barnet började spela räknas också därifrån. Läget hämtas färskt minst varje minut, och ett läge som är äldre än fem minuter räknas inte ned alls. Kön i panelen (`src/data/ps-ko.ts`) är testad för sig. Panelen visar trycket direkt, och flera snabba tryck blir en ändring. Familjens medlemmar sparas sex timmar och läget visas från lagringen medan ett färskt hämtas; högst ett anrop per 1,2 sekunder mot Sony. När PS Family är kopplat läggs PlayStation in i Hemmet, i spelrummet (Källaren om rummet saknas), med vem som spelar och knapparna för speltid. +30 min och +1 h är stora knappar (det familjen ger oftast); −5, +5 och +15 finns under.

**Fem minuter kvar.** Serverns vakt (`psTick` i ps.ts, körs av Durable Objects väckning tillsammans med väckarklockan) tittar var femte minut på vem som spelar, ett anrop för hela familjen. Spelar någon hämtas speltiden och vakten räknar fram vad som är kvar just nu: Sonys siffra minus tiden sedan Sony räknade om eller sedan barnet började spela (det som kom sist), och vaknar igen när fem minuter återstår (högst tre minuter i taget). Då går en push till alla telefoner med notiser: "hjalmarud: 5 min kvar", med knapparna +30 min och +1 h. På Android ger knapparna tiden direkt från notisen (service workern anropar /ps/tid och visar svaret som en ny notis); iPhone visar inte knappar i webbnotiser, så ett tryck öppnar telefonvyn med barnet först och de stora knapparna. En varning per barn, dag och gräns: ger någon mer tid varnas det igen när de nya fem sista minuterna kommer. Slås av och på i speltidskortet (`/ps/varna`).

## Skicka till hemmet och köket (panel/netlify/edge-functions/skicka.ts, panel/src/views/ch-kok.ts)

Något man läser på telefonen (ett recept, en länk, en lapp) kan skickas till panelen. Tre vägar, alla till samma mottagare:

- **Genvägen Till hemmet** i Safaris delningsmeny (`genvag.ts`, signeras på en Mac som de andra genvägarna). Den kör JavaScript på sidan och skickar sidans receptdata (schema.org i JSON-LD), adressen och titeln till personens öppna adress `POST /hem/g/:nyckel/skicka`. Saknas receptdata skickas sidans html.
- **Bokmärket Till hemmet** i Safari (Kopplingar › Telefonerna › Telefonen › Skicka till hemmet). Samma data som ett formulär; svaret är en kort bekräftelse som går tillbaka till sidan. Kräver ingen Mac. En sajt som spärrar formulär till andra adresser (CSP `form-action`) stoppar bokmärket; då fungerar genvägen.
- **Telefonvyn** (panelen öppnad på telefonen): Klistra in länken och skicka, eller skriv en lapp. Går till `POST /skicka` bakom kodspärren.

Servern (`taEmot` i skicka.ts) tar i tur och ordning: receptdata från telefonen, html från telefonen, eller hämtar sidan själv (bara https ute på nätet, aldrig adresser i hemmets nät, högst 3 MB och 12 s). Sajter som stoppar automatiska hämtningar (ICA svarar 403) fungerar därför bara via genvägen eller bokmärket. Recept läses av `netlify/lib/recept.ts` (även `@graph`, HowToSection, kodat plustecken, ISO-tider); annars blir det en sida med titel, bild och text. De 20 senaste sparas (`GET /skicka`, `DELETE /skicka/:id`).

Bloggar och andra sidor utan schema.org läses ur texten (`receptUrText`): det längsta blocket av korta rader som börjar med en mängd blir ingredienserna (korta rader med stor bokstav utan mängd, som "Topping", blir rubriker), raden före med "16 stycken" blir portionerna, och stegen är raderna efter "Så här gör du" (eller efter listan) fram till "Relaterade", "Kommentarer" och liknande. Bokmärket och genvägen skickar sidans synliga text (`sidtext`) när receptdata saknas, så också sajter som stoppar servern går att läsa.

**Claude gör receptet pedagogiskt.** Har panelen en Claude-nyckel skickas varje nytt recept (och sidor som ser ut som recept, minst tre rader med mängder) till den billiga modellen en gång (`ClaudeClient.recept`, `RECEPT_UPPGIFT` i claude.ts): bara själva receptet, ett moment per steg, högst två korta meningar, exakta mängder, temperaturer och tider ("40 minuter", så att timrarna hittas), rubriker för delar som deg och topping, och högst ett tips. Inget får hittas på. Svaret sparas på servern (`PUT /skicka/:id`, med originalet kvar) och köket visar "Förenklat av Claude" med knappen Visa originalet. Utan nyckel, eller om svaret inte går att läsa, visas receptet som det lästes från sidan. Varje recept prövas en gång.

Panelen (`src/data/kok.ts`) frågar var 15:e sekund. Något nytt (skickat de senaste 30 minuterna) väcker panelen och öppnar köket (`#/kok`). Panelen går inte till vila i köket. Recept visas i två lägen:

- **Det här behöver du:** bild, tid, antal steg och timrar, portioner med −/+ (mängderna räknas om; styck som ägg blir hela, aldrig "1 ¼ ägg"; varumärken tas bort). Man bockar för det som är framme, och resten kan läggas på inköpslistan (det som redan står där läggs inte till igen).
- **Ett steg i taget:** stor text, tider i texten ("8–10 minuter") är knappar som startar en timer på den lägre tiden med ett kort namn ("Koka pastan"), stegets ingredienser med omräknade mängder bredvid och timrarna som går. Pilknappar och tangenterna ← →.

Tolkningen (`src/data/recept.ts`) är ren logik med tester: mängder och bråk (½, 1 1/2, 2,5, 1–2), tider (siffror, "tre minuter", timmar), och vilka ingredienser ett steg nämner (ordets början, grundformer, vanliga baser så att "Standardmjölk" känns igen som mjölk men "mjöl" inte träffar "mjölken").

Claude får receptet och steget i läget och verktyget `recept` (körs direkt): nästa, förra, ett visst steg, ingredienserna, starta timern i steget och portioner. Det gör "Hej Claude, nästa steg" och "starta timern" möjligt med mjöliga händer.

### Mer än recept: brev, foton, musik, platser och instruktioner (panel/netlify/lib/dela.ts)

Samma mottagare tar emot fem saker till. Servern känner igen dem utan Claude; Claude används bara där texten måste läsas.

- **Kalender ur skolbrev och inbjudningar.** En text (ett mejl, ett veckobrev som klistras in) läses alltid av Claude när panelen har en nyckel. En bild läses bara när avsändaren bett om det: knappen *Skolbrev eller inbjudan* i telefonvyn, *Hitta datum* i genvägen, eller *Hitta datum i bilden* på panelen. Claude (`ClaudeClient.tolka`, billig modell, bilden förminskad till 1600 px) svarar med förslag `{titel, datum, tid, slut, plats, vem, notering}` utifrån dagens datum. Panelen visar förslagen med bockar, och varje förslag kan ändras före (namn, datum, tid; tom tid = heldag). **Inget läggs in förrän någon trycker Lägg in.** Då läggs varje vald händelse in med `addEvent` (skrivs i Dagboken), och servern minns vilka som lagts in (`PUT /skicka/:id {tillagda}`), så att samma inte läggs in två gånger.
- **Foton.** Telefonvyn förminskar bilden till högst 2000 px jpeg innan den skickas; genvägen skickar originalet (också heic, högst 12 MB). Servern sparar bilden i bitar om 1,5 MB (lagringen tar ungefär 2 MB per värde) och lämnar ut den på `GET /skicka/bild/:id` bakom kodspärren. Panelen visar fotot stort, i helskärm med ett tryck, och i vilans Smart Stack: foton från de senaste tre dygnen och de som lagts i bildramen (sparas på plattan). Bitarna tas bort när fotot tas bort eller faller ur listan med de 20 senaste.
- **Spotify.** Länkar till låtar, album, listor, artister och poddar (också korta `spotify.link`) blir en Spotify-uri; namn och omslag hämtas från Spotifys öppna oEmbed. Panelen spelar **först när någon trycker Spela**, på vald högtalare (`musicPlay`), eller lägger låten i kön.
- **Platser från Kartor.** Apple Kartor- och Google Maps-länkar (korta länkar följs) ger namn, adress och koordinater; saknas koordinater söks adressen upp. En tid i texten ("vi ska hit i morgon kl 10", "på lördag 14.30", "24/12 kl 15") läses av `narUrText` utan Claude. Panelen räknar restiden hemifrån (samma vägberäkning som Resan), visar "Åk senast" med 10 minuters marginal och låter tiden ändras med −/+. Finns bilen kopplad föreslås förvärmning: *Förvärm bilen nu* (samma kommando och val som på kartan) eller *Påminn mig* 20 minuter före avresan. Påminnelsen väcker bara panelen och visar platsen; bilen startas aldrig utan ett tryck.
- **Gör så här.** En sida med en instruktion, eller en fråga som "hur avkalkar jag kaffebryggaren?", görs av Claude om till samma stegvy som köket: *Det här behöver du* som checklista (resten kan läggas på inköpslistan), ett moment per steg och timrar på väntetiderna. Frågor besvaras försiktigt och allmänt med rådet att följa manualen; arbeten som kräver behörighet (el, gas) blir ingen instruktion.

**Hemmets kalender i telefonerna.** Händelser som läggs in på panelen (förslag, Ny händelse, Claude) sparades tidigare bara på plattan och syntes bara i dag och i morgon. Nu skickar panelen sina händelser till servern (`PUT /hem/kalender`, de senaste två månaderna och framåt), och servern lämnar ut dem som en iCalendar-fil på personens öppna adress `GET /hem/g/:nyckel/kalender.ics` (`netlify/lib/ics.ts`: lokala tider utan tidszon, heldagar som datum, plats, sluttid eller en timme). Telefonen prenumererar med knappen *Prenumerera i Kalender* (webcal://) under Kopplingar › Telefonerna › Telefonen och hämtar kalendern Hemmet ungefär var 15:e minut. Den kan bara läsas; ändringar görs på panelen. Familjen-vyn visar också panelens händelser de närmaste två veckorna under *Längre fram*. Händelserna som Synka hemmet skickar tillbaka från telefonen dubbleras inte på panelen (samma titel och tid visas en gång).

**Prenumerera från telefonvyn.** Kopplingsflödet går man bara igenom en gång, så telefonvyn (panelen öppnad på en telefon) har ett eget kort, *Hemmets kalender*. Kortet frågar vem man är, hämtar personens adress från `/hem/genvag/:id` och visar två knappar: hela familjens kalender, eller `?bara=mina`, som bara tar med det som gäller personen själv plus det som gäller alla (kalendern heter då "Hemmet · Namn"). Om webcal-länken inte öppnar Kalender kan man kopiera https-adressen och lägga in den under Inställningar › Appar › Kalender › Kalenderkonton › Lägg till prenumererad kalender.

**Vem en händelse gäller.** Familjemedlemmarna är samma personer som under Kopplingar › Telefonerna (`/plats/personer`), men ingen telefon behövs; de läggs till direkt i Familjen-vyn via *+ Familjemedlem*. En av panelens händelser kan gälla en eller flera av dem (`StoredEvent.vem`, personernas id; tom = hela familjen). Det väljs med komponenten `ch-vem` när man lägger in en händelse, när man trycker på en befintlig, och i godkännandet av skolbrev. Där väljs de personer Claude nämner från början, och det går också att sätta samma val på allt i brevet på en gång. Claudes verktyg `lagg_till_handelse` tar `vem` som namn. På panelen visas färgprickarna och namnen. I iCalendar-filen hamnar namnen inom parentes efter rubriken ("Tandläkaren (Alma, Sara)"), om de inte redan står där, och i anteckningen ("Gäller Alma och Sara."). Då syns det i telefonens kalender utan något extra.

**Vad Claude avgör.** Alla foton som delas läses av Claude, så Claude avgör själv om det är ett brev, en inbjudan, en instruktion eller bara ett foto. Claude ska ta med varje datum i ett brev, också de som redan har varit. Panelen bockar av passerade datum från början och märker dem med *har redan varit*. Knappen *Saknas något? Läs igen* låter Claude läsa samma bild en gång till. Tolkningen har också svaret `recept`: en sida som är ett recept men inte såg ut som ett (för få rader med mängder) går då vidare till receptläsningen i stället för att bli kalenderförslag. Bokmärket och genvägen Till hemmet skriver också en rad i `/diag`.

**Flödet från telefonerna.** Allt som delats nås från ikonen med en låda i toppmenyn (`#/kok?lista`), med en siffra för det som inte öppnats på panelen än, och från kortet *Från telefonen* i Familjen. Det kortet sammanfattar flödet ("2 recept, 1 brev med datum, 3 foton"). Listan delas automatiskt i grupper efter vad Claude och servern kommit fram till (`kokKategori`): Recept, Datum, Gör så här, Foton, Musik, Platser och Länkar och lappar. Bara grupper som har något visas, och varje grupp visar hur många den har. Vem en händelse i Familjen gäller väljs i en egen ruta. Tidigare öppnades valet i kalenderkortet och klipptes av längst ner, så trycket hamnade på knappen under.

**Genvägen Dela till hemmet** (`genvag('dela')`) finns i delningsmenyn för foton, länkar, text och platser. Den frågar ingenting (tidigare frågade den *Visa* eller *Hitta datum*). Den skickar det delade som en fil till `POST /hem/g/:nyckel/dela`, avsikten i rubriken `X-Avsikt` och den första länken i det delade i `X-Url`. En delad Safari-sida kommer nämligen fram som en tom fil. Varje delning ger en rad i felsökningsloggen (`/diag`). Servern ser på de första byten om det är en bild. HTML (som Safari ibland skickar en hel sida som) läses som en sida, med receptdata, och adressen tas från canonical eller og:url. Allt annat läses som text och går samma väg som en klistrad länk. Den signeras och laddas upp som de andra genvägarna. Den är inte provad på en riktig iPhone än; telefonvyns knappar fungerar utan den.

**Receptboken.** Flödet från telefonerna behåller bara de senaste 20 sakerna. Ett recept (eller en *Gör så här*) som man vill ha kvar sparas med *Spara i receptboken*. Servern lägger en kopia under nyckeln `receptbok` (högst 300, `PUT`/`DELETE /skicka/receptbok/:id`, `GET /skicka` returnerar `{ saker, receptbok }`). Bilderna tas inte bort så länge saken finns i boken, även när den rensas ur flödet. I listan blir boken en egen flik, *Receptboken*. Där tar × bort saken ur boken, inte ur flödet.

## Familjeplaneringen (panel/src/data/planering.ts, panel/src/views/ch-planering.ts)

Kalendern på Familjen-vyn visar i dag, i morgon och några saker längre fram. Planeringen (`#/planering`, knappen *Planera* på kalenderrutan) är ett schema över de närmaste 14 dagarna:

- **Veckan** (*Den här veckan* / *Nästa vecka*): sju kolumner med en tidsaxel (07–21, längre om något ligger utanför). Varje händelse är ett lugnt block i rätt höjd, svagt tonat i personens färg, utan kanter eller ränder (flera personer: små prickar i hörnet, hela familjen: neutral ton). Block som överlappar läggs i kaskad som i en kalenderapp (`block()`), och en krock markeras med en liten orange prick före titeln. Kolumnerna skiljs av tunna linjer och en linje visar klockan just nu. Väljer man en person tonas det andras händelser ner och den lediga tiden räknas för just den personen.
- **Vem det gäller.** Varje händelse kopplas till personer i den här ordningen (`vemFor` i `local.ts`): det någon valt på panelen; annars namnen som står i titeln (`namnITitel`: "Fotboll Alma", "Almas piano", "alma:", men inte "Palmaresa"); annars kalenderns namn om det är en familjemedlems ("Alma" eller "Almas kalender"). Telefonen händelsen kom från avgör **inte** vem den gäller: en delad kalender i Eriks telefon handlar om hela familjen. Claude får dessutom koppla händelser utan person när kalendern tydligt visar vem (`Plan.koppla`, t.ex. "Gitarr" när det är Almas), som läggs på i `medKopplingar` och aldrig skriver över ett val eller ett namn. Detaljerna säger varför ("Kopplad till Alma eftersom namnet står i titeln", "… eftersom kalendern heter så", "Claude tror att det gäller Alma …") och man kan välja om (`vemTelefon`, sparas på panelen i två veckor). *Automatiskt* tar bort valet. Personerna visas som runda brickor med initialen, på filterknapparna, i dagsvyns kolumner och på block som är höga nog.
- **Namn som inte finns i familjen.** Står ett namn i kalendern som inte är en familjemedlem ("Sofia jobbar", "Arbetsterapeut. Hjalmar och Harry") blir det en egen person på panelen, med en egen färg och en ihålig bricka (`namnKandidater`: ett namn med stor bokstav först i minst två titlar, eller efter *och*, *med*, *hämta*, *till*; en stopplista tar bort vanliga ord). Claude listar också sådana namn (`Plan.personer`). De kan filtreras på och får en kolumn i dagsvyn. En knapp bland förslagen, *Lägg till Hjalmar och Harry i familjen*, öppnar en lista där man lägger till var och en; inget läggs till utan ett tryck.
- **Lägga in.** *+ Lägg in* i rubriken, eller ett tryck på en tom plats i schemat (som fyller i dag, halvtimme och, i dagsvyn, person), öppnar ett blad: ett fält där man skriver som man säger det (*Semester Erik 28 dec till 3 jan*) och Claude fyller i resten (`NY_UPPGIFT`, `tolkaNy`, loggas som `ny händelse`), titel, *Med tid / Hela dagen / Flera dagar*, en rad med fem veckors dagar (för flera dagar: första och sista trycket), tider och vem. Inget läggs in förrän man trycker *Lägg in*. Flera dagar blir en heldag per dag med ett gemensamt serie-id (`StoredEvent.serie`, högst 60 dagar) som ritas som ett band; *Ta bort* och *Ångra* tar bort hela serien.
- **Återkommande.** *Varje vecka* i bladet (eller "fotboll varje måndag till mars" till Claude, `NyHandelse.upprepa`) lägger in samma tid varje vecka till sista gången man valt, högst 52 gånger, som en serie (`StoredEvent.upprepa`). Dagraden visar gångerna.
- **Krockar när man lägger in.** Bladet visar det som redan ligger på samma tid för samma personer (eller hela familjen), även för varje gång i en återkommande serie (`krockarFor`). Det går att lägga in ändå.
- **Ändra och ta bort.** Detaljerna för en av panelens händelser har *Ändra* (samma blad, ifyllt; en serie ändras som helhet, `updateEvent`) och *Ta bort*. För en serie väljer man *Bara den dagen*, *Den här och framåt* eller *Alla N gånger/dagar* (`removeEvent(id, 'en' | 'framat' | 'alla')`). Telefonens händelser kan inte ändras härifrån, men *Dölj här* döljer dem på panelen (`doljHandelse`, `Persisted.dolda`, rensas efter två veckor). Allt loggas i Dagboken med Ångra (`eventAter`, `visa`), och beskedet över schemat har en egen *Ångra*-knapp.
- **Ta bort i telefonen.** Telefonernas händelser tas bort i själva telefonen av genvägen *Synka hemmet* (version 3). *Ta bort* på panelen (eller Claudes ändringsförslag) ställer händelsen i kö på servern (`POST /hem/tabort`, `tabort:<person>`, bara för telefoner vars senaste synk har den). Servern sparar varje händelses rad precis som telefonen skrev den (`HemEvent.rad`) och skickar kön i synkens svar (`tabort`, en ordbok med raden utan annat än a–z och 0–9 som nyckel, `taBortNyckel`). Genvägen går sedan igenom telefonens händelser, gör samma sak med varje rad (*Ersätt text* med reguljärt uttryck), slår upp den i ordboken och kör *Ta bort händelser* när den har ett värde; iOS frågar först. (Version 2 jämförde text med *Om … innehåller*, men den parametern följde inte med vid importen.) När raden inte längre kommer från telefonen räknas den som borttagen (`efterSynk`, loggas som `tabort klar`); efter två veckor släpps den. Under tiden syns händelsen inte på panelen, och *Ångra* tar bort den ur kön (`DELETE /hem/tabort`). En signerad genväg av äldre version räknas som saknad (`GENVAG_VERSION`), så Kopplingar ber om att den signeras och laddas upp igen; telefoner med den gamla genvägen (synkens `v`) får beskedet att den behöver uppdateras.
- **Kom ihåg kvällen före.** Från klockan 16 ligger *Kom ihåg till i morgon* först bland knapparna (`komIhag`): händelsernas *Kom ihåg* (t.ex. från skolbrev), Claudes förberedelser för i morgon eller i kväll (inte om Claude bara upprepar en händelses Kom ihåg), en tidig start före 08.30 och heldagar som börjar i morgon. Bladet har en knapp för att skicka det som notis till telefonerna kl 19.30 (`komIhagNotis`, av från början; slås det på efter 19.30 börjar det kvällen efter). Notisen skickas en gång per kväll och loggas i Dagboken.
- **En yta, Claude inuti.** Schemat har hela bredden. Överst står veckan (*Vecka 52*, datum), familjen som runda brickor (tryck för bara en person) och veckoväljaren, och under det Claudes överblick i en eller två rader (tryck för hela överblicken och alla punkter). Längst ner ligger Claudes förslag som knappar med en kort rubrik (`rubrik`, två till fyra ord; panelen kortar texten om Claude inte gett någon, `rubrikFor`) och ett frågefält. Saknas en telefons kalender, eller är den mer än två dygn gammal, står det som en knapp bland förslagen som leder till Kopplingar.
- **Claude och schemat hänger ihop.** Tryck på ett förslag: händelserna det handlar om (`punktensHandelser`: samma dag och titelns första ord i texten) lyser i schemat och resten tonas ner. Hela texten och det man kan göra (*Lägg på inköpslistan*, *Lägg in*, *Visa dagen*, *Ta bort*) står i ett kort som svävar över schemat, på den sida där det inte skymmer det som lyser. Detaljerna för en händelse visar Claudes punkter om den. I dagsvyn ritas ledig tid för alla som ett fält över hela dagen med Claudes motivering, och en ledig lucka kan be Claude föreslå något att göra.
- **Claude planerar först när kalendern är inläst** (`planera` väntar på hemmets data), så att planen inte bygger på en halvtom vecka.
- **Fråga Claude.** Fältet längst ner tar frågor om kalendern (*Hitta tid för något tillsammans*, *Vem behöver skjuts i veckan?*; förslagen visas när man trycker i fältet). Claude får samma fakta som planeringen och svarar kort (`FRAGA_UPPGIFT`, `tolkaSvar`, `fragaPlan`). Föreslår Claude en tid syns den streckad i schemat (*Förslag*) tills någon trycker *Lägg in*. Frågan (kort) och svarets storlek loggas i diagnosen (`planfråga`).
- **Ändra med ord.** Samma fält tar emot ändringar: *Ta bort zoommötena*, *Flytta tandläkaren till torsdag 14*. I frågan till Claude har varje händelse ett nummer (`planFakta(…, true)`), och Claude svarar med `andringar` (nummer, *ta bort* eller *flytta*, ny dag och tid). Panelen kopplar numren till händelserna (`medHandelser`), låter dem lysa i schemat och visar en lista med en knapp (*Gör 2 ändringar*). Inget ändras förrän någon trycker, och allt kan ångras. Telefonens händelser kan inte flyttas härifrån; *ta bort* döljer dem på panelen.
- **Rörelse.** Veckoväljaren är ett skjutreglage, dagens datum en fylld rund markering, klockslaget står vid tidsaxeln. Heldagar visas i högst två rader; fler står som *+1 heldag* under datumet. Block och förslag tonar in när veckan eller dagen byts, Claudes stjärna andas medan Claude tänker, blad glider upp och ett gjort förslag får en bock. Allt rörligt stängs av med systemets *Reducera rörelse*.
- **Ledig tid kommer bara från Claude.** Panelen gissar inte själv när familjen är ledig. Claude läser kalendern (heldagar som ledighet och helgdagar, vad som ligger före och efter, mönster som arbetspass och träningar) och svarar med luckor (`Plan.ledigt`: dag, från, till, vem och varför). De ritas som streckade gröna fält; ett tryck visar Claudes motivering. Utan Claude, eller innan Claude har tittat, visas ingen ledig tid.
- **Heldagar och helgdagar.** Helgdagar från telefonernas helgdagskalendrar (`arHelgdag`: kalendernamn med helgdag, holiday …) visas som en rad under datumet, en gång per dag (`helgdagar`). Finns en svensk helgdagskalender tas andra länders bort (`utanUtlandskaHelgdagar`). Andra heldagar ritas som band ovanför tidsschemat, som i en vanlig kalender: samma heldag flera dagar i rad (*Semester · Erik*) blir ett band över alla dagarna (`heldagsband`), och varje heldag syns med namn. Högst tre rader; får inte allt plats står *+N* på dagen, som öppnar en lista. Dagsvyn visar alla dagens heldagar som rader med namn och vem.
- **En dag** (tryck på dagens rubrik, på *Visa dagen* eller på dagen i ett av Claudes förslag): en kolumn per familjemedlem med deras händelser och deras lediga tid. Det som gäller hela familjen syns i allas kolumner, tonat. Pilarna bläddrar dag för dag.

Under veckan står (📱) vilka telefoner som skickat sin kalender (genvägen *Synka hemmet*) och när. Har ingen telefon synkat står det i orange med en länk till Kopplingar › Telefonerna; en telefon som inte synkat på två dygn blir själv en sådan länk. Servern loggar varje synkning i diagnosen (`synk`: person, antal, kalendrarnas namn) och anrop med en okänd nyckel (`okänd nyckel`, utan själva nyckeln), som när en genväg har en gammal adress. Schemat har panelens egna händelser och telefonernas, med vem det gäller, plats, sluttid och *Kom ihåg* (`StoredEvent.notering`, som följer med från skolbrev). Tryck på en händelse för att välja vem den gäller eller ta bort den. Telefonernas händelser ändras i telefonen.

Panelen räknar själv ut det som inte kräver omdöme (`enkelPlan`), även utan Claude-nyckel:

- **Krockar.** Två händelser med tid som överlappar och gäller samma person. Utan sluttid räknas en timme. Gäller den ena hela familjen räknas den andras personer. Två händelser som båda saknar namn räknas inte, eftersom panelen inte vet vem de gäller (ofta två rader ur samma skolbrev). Samma sak från två kalendrar ("Julavslutning" och "Julavslutning · Kyrkan" samma tid) räknas inte heller. Krockarna markeras med en ram i dagslistan.
- **Förbered.** Händelser med *Kom ihåg* inom tre dagar.
- **Fulla dagar.** Fyra saker med tid eller fler samma dag.

**Claude planerar.** När vyn öppnas och kalendern har ändrats sedan sist (`planNyckel`), och det gått minst tio minuter, får Claude (den billiga modellen) dagarna, familjens namn och krockarna (`planFakta`). Claude svarar med en överblick (visas med högst två rader; tryck för hela) och högst sex konkreta punkter med en kort rubrik (`PLAN_UPPGIFT`, `tolkaPlan`): krock, förbered, handla, skjuts och tips. En punkt kan ha en handling: *Lägg på inköpslistan* (varorna) eller *Lägg in* (en ny händelse, t.ex. en påminnelse kvällen före, med vem). Inget görs utan att någon trycker. *Ta bort* i punktens kort tar bort den. Claudes plan sparas (`planering` i panelens lagring) och visas i tre dygn. Då står det också om kalendern ändrats sedan Claude tittade. Knappen ↻ efter överblicken gör en ny plan direkt. Varje planering och Claudes svar (antal punkter och lediga luckor) loggas i diagnosen. Ett svar som inte går att läsa loggas med början och slut, och den tidigare planen står kvar. Utan nyckel, eller innan Claude svarat, visas panelens egna punkter.

### Läkemedelskollen

`#/lakemedel` (Familjen › Köket-rutan › *Läkemedel*). Vyn har samma skal som Planeringen (en yta, rubrik, ansikten som filter, Claudes rad och en knapprad nederst). Läkemedlen står grupperade per person i kolumner: hur många dagar det räcker, nästa steg och när (hämta ut eller förnya, och när panelen påminner), uttag kvar och receptets sista dag. Tryck på en rad för Hämtat ut, Förnya på 1177 och Ändra. Fliken *Högkostnadsskydd* visar belopp, tak och perioden. Familjens fasta läkemedel, ett kort per läkemedel och person: dos per dag, antal per uttag, senaste uttag, uttag kvar, receptets sista dag och (valfritt) pris. All uträkning sker i `src/data/lakemedel.ts` (testad), inte av Claude:

- **När det tar slut:** senaste uttag + ⌊antal per uttag / dos⌋ dagar.
- **Förvarning 5 dagar innan** (`FORVARNING`): *Hämta ut* om uttag finns kvar, annars *Förnya receptet* (inga uttag kvar, receptet har gått ut eller går ut innan nästa förpackning är slut).
- **Saldo och kvar hemma:** varje läkemedel har ett `saldo`, alltså hur många som fanns hemma vid senaste uttaget. Saknas det räknas en förpackning. `kvarHemma` är saldot minus dosen för varje dag sedan dess, och *Räcker* räknas ur saldot. `hamtatUt` lägger den nya förpackningen på det som finns kvar, så ett uttag före slutet räcker längre. Ett nyare uttag som läses av från sidan gör samma sak. `medHemma` sparar ett antal som familjen har räknat: känns senaste uttaget till behålls datumet och saldot justeras, annars räknas det från i dag och markeras `uttagOkant`. Står inget uttag på sidan frågar granskningen hur många som finns hemma.
- **Hämtat ut:** ny förpackning i dag, ett uttag mindre, och priset läggs i personens högkostnadsskydd. Allt loggas i Dagboken och kan ångras (`Undo` `lm`).
- **Högkostnadsskyddet från sidan:** apoteket visar *Belopp kvar till frikort* och *Perioden gäller till och med*, inte vad som betalats. Claude läser av dem (`HkAvlast`), och `hkUrAvlast` räknar fram periodens start (dagen efter slutet, ett år tidigare) och betalt (taket minus kvar). Står det att uppgifter saknas (barn under 18) läses inget av. Personen känns igen på förnamnet i det fullständiga namnet.
- **Högkostnadsskyddet:** ett per vuxen, ett gemensamt för barnen. Taket är 3 800 kr för perioder som började 1 juli 2025 eller senare och 2 950 kr för äldre (2026). Perioden är 12 månader; nästa köp efter den startar en ny.
- **Delad sida (enklast):** receptlistan hos apoteket eller på 1177 delas från Safari med *Dela till hemmet* eller *Till hemmet*. Servern känner igen apotekens och 1177:s adresser och texter om uttag och dosering (`liknarLakemedel` i `netlify/lib/dela.ts`) och märker saken `arLakemedel`; Claudes vanliga tolkning kan också svara `lakemedel`. Panelen går då direkt till Läkemedel, väntar 20 sekunder på fler delningar och låter Claude läsa av allt tillsammans (`lasDelatLm`). Resultatet visas som *Claude har läst av …* med Granska/Släng och sparas först när någon trycker Spara. Kommer sidan tom (listan visas först efter inloggning och *Dela till hemmet* skickar sidans källkod) säger panelen det och föreslår *Till hemmet*, som skickar texten som syns på skärmen.
- **Skärmbilder:** receptlistan (apotekets app eller 1177) får inte plats på en skärmbild, så flera skärmbilder kan väljas och läsas som en sida (numrerade i den ordning de väljs, högst 8). En sida som delats från Safari kan också väljas; dess text skickas med. *Läs av en skärmbild* (eller *Läs av läkemedel* på bilden i flödet) låter Claude läsa av namn, styrka, uttag kvar, giltighet och högkostnadsskydd (`ClaudeClient.lakemedel`, `tolkaLmBild`). Förslagen visas med vad som ändras och sparas först när någon trycker *Spara*.
- **Påminnelser:** på Hem (Pågår nu), i morgonbeskedet (bara det som behöver göras) och, om det slagits på, som notis till telefonerna kl 8 – en gång när förvarningen börjar och en gång sista dagen (`lmSkickat`).
- **1177:** knappen öppnar 1177:s e-tjänster i Safari, där familjen loggar in med BankID och förnyar själv. Panelen loggar aldrig in någonstans: BankID kräver en människa, 1177 och apoteken har inget öppet gränssnitt, och recepten är känsliga uppgifter.

## Förbrukning (heatplan/insights.py)
Kontrollern sparar ett timvärde när timmen byts: skillnaden i de ackumulerande kWh-sensorerna under `energy` i `apps.yaml`, plus temperaturer och pris. Värdena sparas i `varmestyrning.json`, 28 dygn. En gång per dygn körs `analyze()`, och resultatet publiceras som `sensor.claude_home_forslag`. Panelen visar det i Värme-vyn. Svaren går via skriptet `claude_home_insikt_svar` till eventet `claude_home_insikt`: Gjort döljer förslaget i 60 dygn och skrivs i Dagboken, Inte nu döljer det i 30 dygn. Morgonbeskedet får förbrukningen och det bästa förslaget som fakta. Analysen finns bara i Python. I fristående läge finns inga mätare, så panelen säger att förslagen kommer när pumpen är inkopplad.

Källarens fläkt slås aldrig på av kontrollern (`basement_heater_auto_on: false`). När elen är billig och källaren är kall skrivs en påminnelse i Dagboken. Fläkten slås av när källaren nått målet eller elen blir dyr.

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

## Tv:n i spelrummet (LG 50UA73006LA)

LG har inget öppet moln-API för tv-apparater; ThinQ Connect gäller vitvaror och ges bara till LG:s partner. Tv:n (webOS) har däremot HomeKit och AirPlay. Panelen lägger därför in "Spelrums-tv" i Spelrummet en gång (borttagen stannar borta), med knapparna Slå på och Stäng av som kör kortkommandon i Genvägar ("Spelrums-tv – Slå på", "Spelrums-tv – Stäng av") med åtgärden Styr hem. Läget syns inte i panelen. Med Home Assistant blir tv:n en riktig enhet via webOS-integrationen i hemnätet (på/av, volym, ingång, appar och läge), och då kan den till exempel stängas av när speltiden är slut.

