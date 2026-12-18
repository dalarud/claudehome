# Panelens webbapp

Väggpanelen: Vite + TypeScript + Lit. Byggd efter designskärmarna i `design/` (1280×800). Ytan skalas till skärmen, så den ser likadan ut på en iPad (1180×820) som på en 10"-Android.

## Tre lägen

| Läge | När | Vad som är riktigt |
|---|---|---|
| **Fristående** (standard utanför HA) | Nu, innan HA Green och pumpen är på plats | Spotpris SE3 och väder hämtas live. Värmeplanen räknas med samma algoritm som i HA, varje timme, i **skuggläge** (inget skickas till pumpen). Kostnad och besparing beräknas med husmodellen. Dagbok med Ångra, behörigheter, hemlägen, kalender, timers med ljud, inköpslista, larmkod och Claude med egen API-nyckel. Allt sparas på enheten. |
| **Home Assistant** | När HA är installerat | Allt läses och styrs via HA (se nedan). |
| **Demo** (`?demo`) | Visa designen | Designens exempeldata. Larmkod 1234. |

Läget väljs under **Enheter → Inställningar** och sparas på enheten. Utan sparat val startar panelen i HA-läge när den serveras från HA (`/local/…`), annars fristående. `?lokal`, `?ha` och `?demo` i adressen tvingar ett läge.

### Fristående läge i detalj

- **Elpris:** elprisetjustnu.se (Nord Pool, kvartspriser → timmedel, öre/kWh exkl. moms). Morgondagens priser hämtas efter 12. Svaren cachas i `localStorage` i en vecka, så panelen klarar ett nätavbrott.
- **Väder:** Open-Meteo för Norrahammar (57,70 / 14,10). Utetemperaturen per timme används i husmodellen.
- **Värmeplanen:** `src/heat/heatplan.ts` är en trogen port av `heatplan/` (Python). `src/heat/parity.json` innehåller 89 fall framräknade av Python-koden och testas mot TypeScript-porten (`npm test`), så de två kan inte glida isär. Ändras Python-planeraren: kör `python3 tools/gen_parity_fixtures.py` från repots rot.
- **Bara riktiga saker:** i fristående läge visas inga påhittade lampor eller hemlägen. Rumstemperaturerna är beräknade från husmodellen och märkta så. Sensorer, lås och siren kräver HA.
- **Larm:** kräver en kod som du väljer under Inställningar (sparas som SHA-256, aldrig i klartext). Larmet är bara ett läge i panelen tills HA och sensorerna finns. "Larmövning" under Kopplingar visar larmvyn; sirenknappen spelar ett larmljud i plattan.
- **Claude:** klistra in en API-nyckel från console.anthropic.com under Inställningar. Den sparas bara i webbläsaren och anropen går direkt till Anthropic (SDK med `dangerouslyAllowBrowser`). Standardmodell Haiku 5.5 (billigast); Sonnet 5.5 och Opus 5.5 går att välja. Claude skriver morgonbeskedet och svarar i Samtal. Claude kan lägga till på inköpslistan, starta timers, lägga in händelser, byta värmeläge, tända/släcka lampor som finns i SmartThings och trycka på knapparna i Hemmet – alltid efter att ni sagt ja – men aldrig röra larm eller lås. Utan nyckel fungerar enkla kommandon ändå: "timer 5 min", "köp mjölk och ägg", "vad kostar elen?".
- **Lägg aldrig upp en sida publikt med en nyckel inlagd i koden.** Här ligger nyckeln bara i den enskilda webbläsaren, aldrig i filerna.

### Hemmet (`#/hemmet`) och Kopplingar (`#/kopplingar`)

Upplägget: **Hem** visar det som är viktigt nu (Claude, värmen, det som är igång,
tryggheten). **Hemmet** visar allt i huset ordnat efter rum, med det som är igång först;
tryck på en enhet för alla knappar, underhåll och en ärlig rad om vad panelen *inte* kan
se. **Kopplingar** (reglageikonen) samlar inloggningar och husets hälsa. Man loggar in en
gång per tjänst; därefter kommer allt därifrån in i Hemmet av sig självt.

Registret ligger på plattan: lägg till, ändra och ta bort maskiner och föremål,
med rum, märke, anteckningar och servicepåminnelse (t.ex. "Byt filter var 90:e dag").
Varje enhet styrs på ett av fyra sätt:

| Sätt | För | Hur |
|---|---|---|
| SmartThings | Tvättmaskin, torktumlare, allt i SmartThings-appen | Riktig status (program, klar-tid) och knappar (starta, pausa, avbryt, på/av, robot, media). Panelen piper när tvätten är klar. |
| DEFA Power | Elbilsladdaren | Läge (laddar, bil ansluten, väntar), effekt, energi, laddström. Knappar: ladda nu, stoppa, laddström, eco. Panelen säger till när laddningen är klar. |
| Kortkommandon | Dreame-robotarna, Google Nest-högtalaren | Knappen kör ett namngivet kortkommando i appen Genvägar, som i sin tur kör Dreamehome- eller Google Home-appens åtgärd. Ingen status i panelen. |
| Bara i listan | Föremål, saker utan styrning | Anteckningar och påminnelser. |

Tvättmaskinen, torktumlaren, robotdammsugaren, robotgräsklipparen och Nest-högtalaren
läggs in automatiskt första gången. Claude kan styra SmartThings-enheter (`styr_enhet`)
och lägga till nya (`lagg_till_enhet`), alltid efter ett ja.

**SmartThings** går via panelens server (`netlify/edge-functions/st.ts`), som sparar
inloggningen i Netlify Blobs. Den gäller alltså alla enheter som skrivit panelens kod.
Två sätt att logga in:

- *Personlig token*: skapa på account.smartthings.com/tokens med behörighet att läsa
  och styra enheter, klistra in under Maskiner. Samsung låter nya token gälla i 24 timmar.
- *Gör permanent* (OAuth, förnyas automatiskt): när en token är inkopplad skapar knappen
  en egen app (API Access) i SmartThings-kontot via `POST /v1/apps`, sparar klient-id och
  hemlighet i Blobs och skickar dig till Samsungs inloggning en gång. Sedan förnyar servern
  token själv. Går det inte (token utan behörighet för appar, eller kontot tillåter det inte)
  kan man skapa ett API Access-projekt på developer.smartthings.com/workspace och klistra in
  klient-id och hemlighet. `ST_CLIENT_ID`/`ST_CLIENT_SECRET` hos Netlify fungerar också.

Allt i SmartThings-kontot (utom mobiler och närvarogivare) läggs in i Hemmet automatiskt,
t.ex. tv:n. Enheter som tas bort läggs inte in igen. Rumsnamn hämtas om inloggningen får
läsa platser (permanent inloggning), annars gissas rummet från typen.

**Tv:n (The Frame):** Samsung skickar inte till SmartThings vilken app eller låt som spelas.
Panelen visar på/av, källa, kanal och volym och kan stänga av, slå på, ändra volym, stänga
av ljudet och spela/pausa.

**DEFA-laddaren** går via `netlify/edge-functions/defa.ts` och DEFA:s moln CloudCharge.
Logga in under Kopplingar med mobilnumret från DEFA Power-appen och sms-koden. Inloggningen
sparas i Netlify Blobs (store `defa`). Gränssnittet är inte officiellt dokumenterat; anropen
följer det öppna Home Assistant-tillägget ha-defa-power och kan behöva uppdateras om DEFA
ändrar något.

Dreame och Google har inget öppet gränssnitt som en webbsida kan nå. När Home Assistant
finns på plats tar dess Dreame- och Cast-integrationer över.

### Claude (`#/claude`) – det andra hubbar inte gör

Den runda Claude-knappen uppe till höger öppnar Claude-vyn. Tanken är densamma som för
värmen: Claude märker saker och förklarar dem, familjen bestämmer, och det som sedan körs
är enkla regler utan AI.

- **Claude har märkt:** förslag som alltid visar vad panelen såg, med siffror. Ett exempel:
  laddaren laddar för 153 öre när natten kostar 110. Du svarar Ja, Inte nu eller Aldrig.
  Förslagen räknas fram i koden (`panel/src/data/rutiner.ts`) och fungerar utan API-nyckel.
- **Rutiner:** när något händer (en maskin blir klar eller startar, en viss tid, nattens
  billigaste timme, elpriset passerar en gräns), om villkoren stämmer, gör det här. Med
  nyckel skriver Claude rutiner av dina egna ord (verktyget `skapa_rutin`). Du ser rutinen i
  klartext och säger ja innan den sparas. Det finns också färdiga rutiner byggda av husets
  enheter. Rutinerna körs av panelen, och varje körning loggas i Dagboken med orsak och Ångra.
- **Husets regler:** fasta regler som koden håller (larm och lås, värmen, ja före åtgärd,
  Dagboken). Två brytare: om rutiner får styra maskiner och tysta timmar 22–07. Familjens
  önskemål till Claude skickas med varje fråga.
- **Insyn:** "Visa exakt vad Claude ser" visar texten som skickas till Claude, ordagrant.

Rutiner kan inte röra larm, lås eller värmen och kan inte köra kortkommandon. Det formatet
saknar helt enkelt sådana åtgärder.

### Bilen, familjen och kartan (`#/karta`)

**Bilen (Kia Connect).** Under Kopplingar → Bilen (Kia) loggar du in med Kia-appens e-post,
lösenord och pinkod. Panelens server (`netlify/edge-functions/kia.ts`) gör samma inloggning
som Kia-appen och sparar den i Netlify Blobs. Bilen läggs då in i Hemmet och på kartan med
batteri, räckvidd, laddning, lås, dörrar och plats. Knappar: Förvärm/Stäng av klimat, Ladda
bilen/Stoppa laddning (när den är inkopplad), Lås bilen och Fråga bilen nu.

- **Upplåsning finns inte**, varken i panelen, för Claude eller i rutiner.
- **Lås bilen kräver panelens kod.** Claude och rutiner kan inte trycka på knappar som kräver kod.
- Kia begränsar antalet anrop per dygn. Panelen hämtar därför högst var femte minut, och
  ”Fråga bilen nu” väcker bilen bara när du ber om det.
- Kia har inget officiellt gränssnitt för det här. Ändrar Kia sin inloggning kan kopplingen
  sluta fungera tills servern uppdateras.

**Familjen (Platser).** Var och en läggs till under Kopplingar → Platser och får en egen,
hemlig rapportadress (`/plats/rapport/<token>`). I sin egen iPhone lägger personen sedan en
automation i Genvägar: när jag lämnar eller kommer hem (och gärna varje timme) → Hämta aktuell
plats → Hämta innehåll från URL med POST och JSON `{lat, lon}`. Panelen visar instruktionerna
steg för steg. Hemma eller borta kan också komma från en närvarosensor i SmartThings-appen.

- Var och en slår på delningen själv i sin egen telefon och kan stänga av den där.
- Bara senaste positionen sparas, ingen historik. ”Glöm position” raderar den.
- Positionerna ligger bakom panelens kod. Bara rapportadressen är öppen, och den kräver
  personens token.
- Claude ser bara hemma eller borta, utom om familjen slår på ”Claude får se avstånd”.

**Kartan** (`#/karta`, eller rutan *Var är alla* på Hem) visar huset, familjen och bilen
(med batteri) på en mörk karta (OpenStreetMap/CARTO via Leaflet), med bilens knappar vid
sidan. Med ”Flytta hemmet” sätter du husets plats, som avgör vad som räknas som hemma (150 m).

**Det hänger ihop med resten:** ”X kom hem” och ”X gick hemifrån” loggas i Dagboken. Rutiner
kan starta när någon kommer hem, när någon går eller när alla har gått, och de kan ha villkor
som ”Anna är inte hemma” eller ”det är under 0° ute”. Claude föreslår till exempel att förvärma
bilen kalla morgnar och att stänga av tv:n när alla har gått, och visar vad panelen såg.

### Huset och Anpassa (`#/anpassa`)

Hem visar huset som en bild: våningar och rum med temperatur och en ikon per enhet. Det som
är igång lyser grönt, och ett tryck på ett rum öppnar det i Hemmet. Pågår nu visar mätare
(tid kvar för tvätten, laddeffekt, TV-volym), och elpriset visas som staplar över dygnet.

Under Anpassa (pennan på Hem, eller Kopplingar → Utseende och upplägg) väljer du vilka rutor
Hem visar och i vilken ordning, vilken våning varje rum ligger på, favoriter (stjärnan på en
enhet) och färgtema och bakgrund. Upplägget sparas i webbläsaren (`claude-home-layout`,
`panel/src/data/layout.ts`). Husbilden byggs i `panel/src/data/house.ts`.

### Våningar, rum och "Beskriv ditt hem" (Hemmet → Våningar och rum)

Våningar läggs till, döps om, flyttas och tas bort; rum läggs till (även utan enheter), döps om
(enheterna följer med) och tas bort när de är tomma. En enhet byter rum med väljaren **Rum** i
dess detaljvy. Under **Beskriv ditt hem** skriver man fritt, till exempel ”På övervåningen har vi
tre sovrum och badrummet. I källaren finns tvättstugan och gymmet. Tvättmaskinen står i
tvättstugan.” Panelen tolkar texten lokalt (`src/data/beskriv.ts`), visar vad som ändras och gör
det först efter **Använd**. Med en API-nyckel kan man också be Claude i samtalet; verktyget
`andra_hemmet` gör samma sak efter ert ja.

### Musik (`#/musik`, noten i headern)

Vyn har en gemensam spelare till höger (omslag, play/paus, nästa, hjärta, +, **en volym** för det
som låter) och tre flikar till vänster:

- **Radio** – Sveriges Radio spelar i panelen själv. Volymen går genom Web Audio (`src/data/radio.ts`),
  eftersom iPad inte låter webbsidor ändra `audio.volume`. Hörs inget efter 5 s faller radion tillbaka
  på vanlig uppspelning, då styr paddans knappar volymen.
- **Bibliotek** – Gillade låtar, Ny spellista, Spelat nyligen och familjens spellistor.
- **Utforska** – sök (låt, artist, album, lista), stämningar (Middag, Barnmusik, Julmusik …), nytt från
  era artister och era mest spelade artister. Artist-, album- och listsidor med Spela och låtlista.

Hjärtat sparar i Gillade låtar, + lägger till i en egen lista (eller skapar en ny) eller köar låten.
Spotify Connect via `netlify/edge-functions/spotify.ts` (samma kod på Cloudflare). Kräver Spotify
Premium och en egen gratis app på developer.spotify.com (Kopplingar → Musik visar stegen och vilken
Redirect URI som ska anges). Inloggningen är PKCE, nycklarna ligger på servern. När panelen behöver
nya behörigheter (spara låtar, skapa listor) visar vyn **Logga in igen**.

**Högtalare (Byt):** Spotify ser bara högtalare som nyss använts. Nest-högtalare går inte att väcka
från en webbsida (Google släpper inte in det); väck med rösten (”Hey Google, spela Spotify”) eller
från Spotify i telefonen, sedan går de att styra här. Tv:n (The Frame) väcks via SmartThings: panelen
slår på den, startar Spotify-appen (`custom.launchapp`, Tizen-id `3201606009684`) och flyttar musiken
dit när tv:n dyker upp. När Home Assistant är på plats kan den väcka Nest-högtalarna.

**Spotifys gränser (2026):** sök ger högst 10 träffar per typ, Spotifys egna redaktionella listor kan
spelas men inte visas, och kategorier/topplistor finns inte längre i API:t. Klienten använder de nya
ändpunkterna (`/me/library`, `/me/playlists`, `/playlists/{id}/items`) med de gamla som reserv.

### Koppla med telefonen (QR-kod)

Varje koppling i Kopplingar (Spotify, SmartThings, DEFA, Kia, Platser) har knappen **Koppla med
telefonen**. Paddan visar en QR-kod med en engångslänk (`/__par/<slump>`, 10 minuter, en gång)
som släpper in telefonen i ett dygn utan panelens kod och öppnar `#/koppla/<vad>` där. Där görs
inloggningen: lösenord från nyckelringen, sms-koden fylls i av sig själv, Client ID och token
kopieras inom telefonen. Allt sparas på panelens server; paddan frågar servern var fjärde sekund
och visar när det är klart. Spotifys och SmartThings återkomst landar också på telefonens sida.
Platser: den nya personen skannar, skriver sitt namn och får sin delningsadress och stegen för
Genvägar i sin egen telefon. Länkarna skapas bara av en inloggad panel (`gate.ts`).

### Telefonerna som brygga (Kopplingar › Telefonerna)

Apple har inga öppna gränssnitt för Kalender, Påminnelser eller Hitta, och ett Apple-ID kan inte kopplas till en annan app. Därför är var och ens iPhone bryggan: en QR-kod och en Genväg per telefon, ingen Apple-inloggning i panelen.

- **QR-koden** (Kopplingar › Telefonerna › Telefonen) öppnar `#/koppla/platser-<id>` på telefonen med fyra steg: Genvägen *Synka hemmet*, Siri, notiser och plats. Adresserna har personens egen nyckel (samma som platsdelningen) och ligger utanför kodspärren.
- **Kalendern:** Genvägen skickar de kommande 14 dagarna (`start | slut | titel | kalender`, ISO 8601) till `POST /hem/g/<nyckel>/synk`. Panelen visar dem med personens färg; samma händelse från två telefoner visas en gång. Händelser som läggs in på panelen stannar på panelen.
- **Inköpslistan** synkas åt båda hållen med listan *Inköp* i Påminnelser. Servern minns vad varje telefon hade förra gången och svarar med `lagg_till` och `klara`. Siri: ”Lägg till mjölk på Inköp”, eller direkt till panelen via `/hem/g/<nyckel>/handla`.
- **Hitta mobilen:** ”Få den att låta” skickar en brådskande notis till personens telefoner (de som slagit på notiser och valt vem de är). Ljudlöst läge hörs bara av Apples Hitta; knappen öppnar den i riktiga Safari (`x-safari-https://`), där inloggningen sparas. Med Familjedelning räcker en inloggning för hela familjen.
- **Delarna hjälper varandra:** den som lämnar hemmet får inköpslistan som notis, och när alla som delar plats har gått med larmet av kommer en påminnelse om bortalarmet.

### Väckarklockan (Familjen › Väckarklocka)

Tid, dagar, ljud och högtalare. Musiken spelas med Spotify Connect i vald högtalare (Nest syns för Spotify när den nyligen spelat därifrån), med mjuk start som höjer volymen under tre minuter. Utan högtalare, eller om den inte svarar, ringer panelen själv med en ton och personen får en notis. Servern väcker även när panelen sover (Durable Objects alarm på Cloudflare; på Netlify påminner panelen servern). Snooze 9 minuter, hoppa över nästa gång, och efter Stäng av en god morgon med väder, dagens första saker och morgonbeskedet, som kan läsas upp. Är det under 2° ute kan bilen förvärmas en kvart före. Nästa väckning visas i vilan.

### Vila och larmcentral

Skärmen går till vila efter vald tid (Inställningar → Vila: 3, 10, 20, 30 min eller aldrig;
10 min från början, även på natten) och direkt via månen i headern. Larmat: efter en minut.

Vilan har två urtavlor (Inställningar → Vila → Urtavla), med Apples HomeView och StandBy som
förebild:
- **Modulär** (standard): stor klocka, vädret nu och var annan timme framåt, en rad från Claude,
  en *Smart Stack* som byter kort var tolfte sekund (spelas nu med skivomslag, dagens kalender,
  elpriset i dag med billigaste timmarna, familjen; tryck för nästa, musikkortet öppnar Musik)
  och fyra små rutor: inne, elpris, larmet och det som pågår (bilen, tvätten).
- **Enkel**: klocka och väder med kalender, familjen och det som pågår i en spalt.

Nattetid dimmas vilan och visar bara morgondagen. När larmet slås på blir samma bild en
larmcentral i grön ton: sköld, läge, sedan när, kameran, telefonerna och händelser.

**Håll skärmen tänd** (`src/data/wake.ts`): Screen Wake Lock och, på iPad alltid samtidigt, en
liten svart video med tyst ljudspår, startad vid ett riktigt tryck (touchend/click; pointerdown
räknas inte som tryck på pekskärm). Videon loopar inte, eftersom Safari låter skärmen somna när
en video loopar; den hoppar tillbaka själv. Tar en annan app ljudet fortsätter videon utan ljud.
Inställningar → Skärmen visar vad som håller skärmen tänd just nu. Ställ också in iPaden:
Inställningar → Skärm och ljusstyrka → Automatisk låsning: **Aldrig**, och stäng av Låg
strömförbrukning (den tvingar låsning efter 30 sekunder).

### Larmet: iPadens kamera och notiser till telefonerna

Utan larmkomponenter används iPadens framkamera som rörelsevakt (`src/components/ch-vakt.ts`,
`src/data/motion.ts`): små gråskalebilder jämförs mot bakgrunden, ljusskiften räknas inte.
Bortalarm har 45 s utpassering; rörelse ger 30 s inpassering, en bild och en push-notis till
telefonerna. Stängs larmet inte med kod går det till sirenläge. Telefonen kan svara ”Det är vi –
stäng av” (kräver larmkoden), ”Starta sirenen” eller ringa 112. Servern (`larm.ts`, Netlify
Blobs) är sanningen om larmläget och skickar Web Push själv (`netlify/lib/webpush.ts`, VAPID).
Bilder raderas efter två dygn. Kameran startar redan vid pålarmningen (iPadOS ger bara bilder
från en synlig video, därför syns en liten förhandsbild nere till höger) och börjar vakta när
utpasseringen är slut. **Testa kameran** under Trygghet visar bilden och frågar om lov.

Telefonerna: öppna panelens adress i Safari på iPhone (iOS 16.4 eller senare), logga in, Dela →
Lägg till på hemskärmen, öppna från hemskärmen och tryck **Slå på notiser**. Varje person gör
det på sin egen telefon. Larmkoden väljs under Inställningar.

## Kör lokalt

```bash
cd panel
npm install
npm run dev          # http://localhost:5173/  (fristående)   ·  /?demo  (demo)
```

```bash
npm test             # planeraren mot Python (paritet), fristående läget, Claude-anrop, HA-mappning
npm run build        # typkontroll + bygge till dist/
```

## På iPaden utan Home Assistant

Panelen är en installerbar webbapp (manifest, ikon, service worker för start utan nät, Screen Wake Lock så att skärmen hålls tänd). Den behöver serveras över **https** för att allt ska fungera (service worker, wake lock). Två vägar:

1. **Statisk hosting (enklast):** lägg `dist/` på t.ex. Netlify, Cloudflare Pages eller GitHub Pages. Inget hemligt finns i filerna. Öppna adressen i Safari på iPaden → Dela → **Lägg till på hemskärmen**. Öppna appen från hemskärmen, gå till Kopplingar → Inställningar och lägg in API-nyckel och larmkod.
2. **I hemnätet från en dator:** `npm run build && npx vite preview --host` och öppna `http://<datorns-ip>:4173` på iPaden. Fungerar, men utan service worker och wake lock (kräver https), och larmkoden hashas då med en enklare funktion.

Kiosk på iPad: Inställningar → Hjälpmedel → Guidad åtkomst. Batteri: Optimerad laddning eller en smart kontakt som laddar till 80 %.

När HA Green är på plats: välj läget Home Assistant under Inställningar, eller installera panelen i HA enligt nedan.

## Vyer

| Route | Designskärm | Innehåll |
|---|---|---|
| `#/vila` | 2 · Vila | Klocka, en rad från Claude. Går hit efter 3 minuter utan tryck. Dämpad färg 22–06. |
| `#/hem` | 3 · Hem | Morgonbesked, huset som bild, pågår nu med mätare, elpris, värme, trygghet – i den ordning du väljer |
| `#/hemmet` | 4 · Rum | Fristående: allt i huset per rum, med detaljer och knappar. Med HA: rum för rum med ljus, temperatur, musik |
| `#/familjen` | 5 · Familjen | Kalender, köksklockor, inköpslista, snabbval |
| `#/trygghet` | 6 · Trygghet | Larmläge (alltid kod), Claudes kontroll före larmning, dörrar/fönster/rök/vatten |
| `#/larm` | 7 · När larmet går | Visas automatiskt när larmet går. Avstängning kräver kod. |
| `#/samtal` | 8 · Samtal | Fråga Claude. Inget görs förrän du säger ja. |
| `#/dagboken` | 9 · Dagboken | Allt som hänt i dag, med Ångra. Claudes behörigheter. |
| `#/kopplingar` | 10 · Enheter | Husets hälsa, alla kopplingar (SmartThings, DEFA, Kia, Platser, kortkommandon, Claude), integritet |
| `#/varme` | 11 · Värme och elpris | Dagens plan, elpris, lägen, rum och gränser, kostnad |
| `#/claude` | – | Förslag med det Claude såg, rutiner, husets regler, insyn i vad Claude ser |
| `#/karta` | – | Familjen och bilen på kartan, bilens knappar, flytta hemmet |
| `#/anpassa` | – | Rutorna på Hem, rum per våning, favoriter, färgtema och bakgrund |
| `#/installningar` | – | Läge, namn, elområde, nätavgift, Claude-nyckel och modell, larmkod, ljud, rensa data |

Skärm 1 · Formen är en produktskiss, inte en vy.

## Installera i Home Assistant

1. Bygg: `npm run build`.
2. Kopiera innehållet i `dist/` till `/config/www/claude-home/` (via Samba-tillägget eller `scp`).
3. Justera `/config/www/claude-home/config.json` till dina entitets-id. Filen innehåller **ingen token** – allt under `/local` kan läsas utan inloggning.
4. Skapa en HA-användare för panelen (Inställningar → Personer → Användare), **inte** administratör.
5. Öppna `http://homeassistant.local:8123/local/claude-home/index.html` på plattan och logga in som panelanvändaren. Inloggningen sparas i webbläsaren.
6. Kioskläge:
   - **iPad:** Lägg till på hemskärmen (helskärm). Inställningar → Hjälpmedel → Guidad åtkomst. Batteri → Optimerad laddning, eller en smart kontakt som laddar till 80 %.
   - **Android:** Fully Kiosk Browser med start-URL ovan, skärm alltid på, laddgräns 85 %.

### Entiteter panelen läser

Se `public/config.json`. Allt som saknas döljs eller visas som "–"; panelen kraschar inte på en entitet som inte finns.

Panelen förutsätter paketet i `ha/packages/claude_home.yaml` (skript för ångra, godkänn, svar på förslag, hemläge) och AppDaemon-appen (värmeplan och dagbok). Se `ha/README.md`.

### Samtal
Panelen skickar texten till HA:s konversationsagent (`conversationAgent` i config.json, t.ex. Anthropic-integrationen). Svar med punktlistor visas som steg; om Claude frågar visas Ja/Ändra. Ge agenten instruktionen att alltid beskriva vad den tänker göra som en punktlista och fråga först, och exponera inte lås och larm för röstassistenten.

## Struktur

```
src/
  app.ts               skal: backend, routing, skalning, viloläge
  data/model.ts        datamodellen som vyerna ritar
  data/demo.ts         demoläget (designens data)
  data/local.ts        fristående läget (riktiga priser, väder, plan, lokal lagring)
  data/sources.ts      elprisetjustnu.se och Open-Meteo, med cache
  data/claude.ts       Claude direkt från webbläsaren (egen nyckel), verktyg
  data/rutiner.ts      rutiner, villkor, förslag och mallar (utan AI)
  data/kia.ts          bilen via /kia (panelens server)
  data/plats.ts        familjens platser via /plats, avstånd och hemma/borta
  data/settings.ts     inställningar på enheten, larmkodens hash
  data/sound.ts        timer- och larmljud (WebAudio), notiser
  heat/heatplan.ts     värmeplaneraren, port av heatplan/ (Python)
  heat/parity.json     Python-planerarens svar, testas mot porten
  pwa.ts               service worker och tänd skärm
public/
  manifest.webmanifest, sw.js, icons/   installerbar webbapp
  data/ha.ts           websocket mot HA, åtgärder → tjänster/skript
  data/ha-map.ts       rena funktioner: HA-entiteter → datamodell (testas)
  data/config.ts       public/config.json
  views/ch-*.ts        en vy per designskärm
  components/          header och knappsats
  styles.ts            designsystemets tokens
```

## Publicerad på Cloudflare (huvudadressen)

Panelen ligger på https://claude-home.erik-dalarud.workers.dev som en Cloudflare Worker
(gratisnivån: 100 000 anrop per dygn, publiceringar kostar inget). Samma serverkod som för
Netlify (`netlify/edge-functions/`) körs av `cloudflare/worker.ts`: kodspärren först, sedan
API:erna i en Durable Object (`HomeStore`) med SQLite-lagring, som ersätter Netlify Blobs via
`cloudflare/blobs-shim.ts`. Panelens filer packas in i Workern (`cloudflare/pack.mjs`).

- Publicera: `npm run cf:deploy` (kräver en Cloudflare-nyckel med rätt att redigera Workers).
- Koden: `npx wrangler secret put PANEL_CODE`.
- Lokalt: lägg `PANEL_CODE=1987` i `.dev.vars` och kör `npx wrangler dev`.

## Publicerad på Netlify (reserv)

Panelen ligger på https://claude-home-panel.netlify.app (byggs från `panel/` med `netlify.toml`).
Netlifys gratisplan saknar lösenordsskydd, så `netlify/edge-functions/gate.ts` visar en
inloggningssida tills man skrivit sifferkoden (fyra siffror). Koden ligger i miljövariabeln
`PANEL_CODE` hos Netlify, aldrig i koden. Kakan är en HMAC med en slumpad serverhemlighet, och
gissningar spärras: 5 fel per adress per kvart och 20 fel totalt per timme. Spärren deklareras i
`netlify.toml` så att den alltid körs före de andra edge-funktionerna. Byt kod genom att ändra variabeln och
publicera om; alla inloggade enheter måste då logga in igen. Saknas variabeln släpps ingen in.
