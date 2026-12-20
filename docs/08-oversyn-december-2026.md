# Översyn december 2026: AI, radio, Spotify, SmartThings och Dreame

Underlag och plan efter familjens synpunkter 20 december 2026. Inget här är byggt än.

## 1. Vad som är fel i dag (felsökt i koden och mot tjänsterna)

### Claude säger ett annat elpris än grafen

Grafen och Claude får samma siffror (spotpris per timme, öre/kWh exkl. moms, medel av
kvartspriserna från elprisetjustnu.se). Felet uppstår i hur Claude får dem:

1. **Ingen rad för "nu".** Claude får 24 tal (`00:85 01:80 …`) och klockslaget, och måste själv
   räkna ut vilken timme som gäller. Haiku med låg ansträngning tar ibland fel timme, eller
   blandar ihop dagens och morgondagens lista (efter kl. 13 finns båda).
2. **Gammal historik.** Samtalet töms aldrig under dagen. Ett svar från i morse ("elen kostar
   0,85 kr") ligger kvar och kan upprepas på eftermiddagen trots att läget är nytt.
3. **Olika enheter.** Grafen visar öre exkl. moms, snabbsvaret utan nyckel visar kronor, och
   Claude räknar ibland själv på moms. Ingen siffra med moms och påslag finns färdigräknad.
4. **Ett fel till:** ställer man en ny fråga medan Claude väntar på ett ja/nej skickas en
   historik som API:t inte godtar (verktygsanrop utan svar). Då blir det "Något gick fel".

### Radion

SR:s ström går via två omdirigeringar: `www.sverigesradio.se` → `live1.sr.se` → `edge*.sr.se`.
Den mittersta (`live1.sr.se`) skickar inget CORS-huvud. Volymstyrningen från förra omgången
(Web Audio) kräver CORS hela vägen, så på iPad stoppas strömmen. Reserven startar då om utan
tryck, vilket iPad inte tillåter. **Felet kom med förra ändringen.**

### Spotify i panelen

Panelen kan i dag bara *styra* Spotify i andra högtalare. Den har aldrig varit en egen
Spotify-högtalare. Spotifys Web Playback SDK stöds enligt Spotify i Safari på iOS/iPadOS, med
villkoret att uppspelningen startas med ett tryck. Det kräver Premium och behörigheten
`streaming` (alltså en ny inloggning).

### SmartThings

Samsung tar sedan 15 december 2026 betalt för SmartThings-API:t (Developer Plan, 4,99 USD/mån).
Det gäller både personliga token och OAuth, och planen **säljs inte i Sverige** men avstängningen
gäller ändå. Panelens koppling (tvätt, tork, tv) och "Gör permanent" fungerar därför inte längre
utan plan. Det finns ingen gratis molnväg. Det gäller även Home Assistants SmartThings-integration.

Gratis vägar som finns, alla lokala i hemnätet:

- **LocalThings** (community-integration för Home Assistant): pratar direkt med Samsungs
  vitvaror i nätverket, bl.a. tvättmaskin, torktumlare och diskmaskin. Ingen inloggning; den
  läser en publik identifierare hos Samsung en gång. Apparaterna ska ligga kvar i SmartThings-appen.
  Modellstödet varierar, så våra modeller måste provas.
- **Samsung Smart TV** (inbyggd i Home Assistant): styr The Frame lokalt (på/av, appar, volym).

En webbsida kan inte nå apparater i hemnätet direkt, så båda kräver Home Assistant.

### Dreame

Dreamehome har inget öppet API. Det inofficiella sättet är Tasshacks integration
**dreame-vacuum** för Home Assistant (v2.0.5, 17 dec 2026). Den loggar in med
Dreamehome-kontot (e-post och lösenord från appen, rätt land), och ger
live-karta, flera våningar, rum, zoner, rumsstädning och sugkraft per rum. Kartan kommer
som en bild (`camera.*_map`) som panelen kan visa. Kräver Home Assistant 2023.12 eller nyare och
gott om minne (HA Green räcker; välj lågupplöst karta). Molnprotokollet är krypterat på ett
sätt som inte går att köra i en Cloudflare Worker, så Home Assistant är vägen även här.

## 2. Slutsats

Tre av fem punkter (SmartThings, Dreame och väckning av Nest) löses bara med **Home Assistant
Green i hemnätet**, alltså steg 1 i `PLAN.md`. Det blir nu nästa stora steg. AI-delen, radion och
Spotify i panelen går att fixa direkt, utan ny hårdvara.

## 3. Plan

### Fas A – rätta det som är trasigt (ingen ny hårdvara)

1. **Elpriset i AI:n**
   - Läget får en färdig rad: *"Elpris nu (kl. 14–15): 85 öre exkl. moms, 1,31 kr med moms och
     påslag. Billigast i kväll: 22–01 (61 öre). Dyrast: 17–18 (142 öre)."* Samma funktion
     räknar fram siffran i grafen och i rubriken, så de kan inte skilja sig.
   - Verktyget `elpris` (läsande) så att Claude kan fråga om en viss tid i stället för att räkna.
   - Samtalet börjar om efter 15 minuters tystnad och vid ny timme; äldre svar skickas inte med.
   - Rätta felet med obesvarade ja/nej-frågor.
   - Test som jämför Claudes läge med grafens värde för varje timme, även vid sommartid.
2. **Radion**: panelens server följer SR:s omdirigeringar och lämnar den sista adressen
   (`edge*.sr.se`, som har CORS). Då fungerar volymen i paddan. Reserven ber om ett tryck
   i stället för att tyst misslyckas.
3. **Spotify i panelen**: Web Playback SDK som högtalaren "Den här panelen". Start med ett tryck,
   samma volymreglage. Kräver ny Spotify-inloggning (behörigheten `streaming`). Provas på er iPad
   innan det räknas som klart.
4. **SmartThings ärligt**: Kopplingar visar att Samsung tagit betalt sedan 15/12 och vad som
   gäller. Tv-väckningen via SmartThings döljs tills Home Assistant tar över.

### Fas B – AI:n gör mer under huven (fortfarande utan ny hårdvara)

Principen är oförändrad: algoritmerna beslutar och Claude förklarar. Familjen säger ja.

1. **Ett faktalager** som panelen räknar själv och som Claude alltid får: billigaste fönster för
   tvätt, disk och bilen; vad värmeplanen gör och varför; förbrukningsförslagen; vädret; kalendern.
2. **Bättre morgonbesked** som bygger på faktalagret: ett konkret råd per dag ("Kör tvätten efter
   kl. 22, det sparar ungefär 4 kr").
3. **Händelser som Claude formulerar**: tvätten klar, mycket dyr timme på väg, kallt i källaren.
   Panelen avgör när; Claude skriver en mening. Högst några om dagen.
4. **"Varför?" i Dagboken**: Claude förklarar en automatisk åtgärd utifrån dess orsak.
5. **Rutinförslag från vanor**: panelen ser mönster (tvätt på söndagar, bilen laddas varje natt)
   och Claude föreslår en rutin att godkänna.
6. **Modellval**: Haiku för morgonbesked och händelser; Sonnet för samtalet, där verktyg och
   siffror ska bli rätt. Cachning av instruktionerna så att kostnaden hålls nere. Utgiftstak i Console.
7. **En liten frågebank** (t.ex. "vad kostar elen nu?", "när ska jag tvätta?") som körs mot
   påhittade lägen före varje publicering, så att fel som elpriset fångas.

### Fas C – Home Assistant Green (kräver köp och installation)

1. Installera HA Green vid routern (steg 1 i `PLAN.md`).
2. **Säker koppling panel ↔ HA**, utan att öppna HA mot internet. Två gratisalternativ:
   - *Cloudflare Tunnel* från HA till panelens server, låst med en tjänstenyckel. Kräver en egen
     domän i Cloudflare (ca 100 kr/år).
   - *Tailscale*: gratis, men varje telefon som ska nå hemmet utifrån behöver appen.
3. **Samsung lokalt**: LocalThings för tvätt och tork, Samsung Smart TV för The Frame. Panelen
   läser dem via HA i stället för SmartThings.
4. **Dreame**: dreame-vacuum med Dreamehome-kontot. Panelen får kartan, rummen, start/stopp och
   rumsstädning; Claude får verktyget "städa rum".
5. **Nest-högtalarna**: Google Cast i HA kan spela radio direkt i Nest, och Spotify kan väckas
   via HA. Då försvinner väck-hjälpen.

### Ordning och storlek

| Steg | Vad | Storlek | Beroende |
| --- | --- | --- | --- |
| A1 | Elpriset och samtalsfelen | liten | – |
| A2 | Radion | liten | – |
| A3 | Spotify i panelen | mellan | ny Spotify-inloggning, prov på iPad |
| A4 | SmartThings-besked | liten | – |
| B1–B7 | AI under huven | mellan–stor | A1 |
| C1–C5 | Home Assistant | stor | köp av HA Green, beslut om koppling |

### Status 20 december 2026

Fas A och B är byggda och publicerade. Kvar att prova på riktigt:

- **Spotify i panelen** behöver en ny Spotify-inloggning (Kopplingar › Spotify) för behörigheten
  `streaming`, och ett prov på er iPad. På iPad ställs volymen med paddans knappar.
- **Radion** följer nu SR:s omdirigeringar på servern. P4 Jönköping pekar just nu på SR:s
  reservsida (`sverigesradio.se/reserv`), så den kanalen spelar inte förrän SR rättar det.
- **Frågebanken** (`panel/src/data/fragebank.test.ts`) körs bara med en API-nyckel i miljön:
  `ANTHROPIC_API_KEY=… npx vitest run src/data/fragebank.test.ts`.

Alla Claude-flöden provas automatiskt mot ett låtsas-API som nekar samma saker som det riktiga
(`panel/src/data/claude-flows.test.ts`): frågor med läs- och skrivverktyg, ja, nej och Ångra, en ny
fråga mitt i en ja/nej-fråga, långa samtal, API-fel, morgonbeskedet och dess förslag, notiser,
vanor, rutiner av egna ord, "Varför?" och reseråd. Inget av det kostar något eller rör huset.

Var koden finns:

| Del | Fil |
| --- | --- |
| Faktalagret (elpris nu, billigaste fönster, dagens råd) | `panel/src/data/fakta.ts` |
| Händelser (dyr topp, morgondagen, kall natt) | `panel/src/data/handelser.ts` |
| Vanor → rutinförslag | `panel/src/data/vanor.ts` |
| "Varför?" i Dagboken | `explainEntry` i `panel/src/data/local.ts`, knappen i `ch-dagbok.ts` |
| Radions slutadresser | `panel/netlify/edge-functions/radio.ts` (`/radio/adresser`) |
| Spotify i panelen | `panel/src/data/spotify-player.ts`, `/spotify/token` |

## Källor

- Spotify Web Playback SDK: https://developer.spotify.com/documentation/web-playback-sdk
- SmartThings betalplaner: https://www.nabucasa.com/news/2026-12-15-smartthings-to-home-assistant/ ,
  https://community.smartthings.com/t/a-new-enhanced-smartthings-api-experience/309947 ,
  https://www.digitalcitizen.life/smartthings-home-assistant-integration-paid/
- LocalThings: https://github.com/mbillow/localthings
- Home Assistant SmartThings: https://www.home-assistant.io/integrations/smartthings/
- Dreame: https://github.com/Tasshack/dreame-vacuum , https://dv.tasshack.com/configuration/dreamehome ,
  https://dv.tasshack.com/installation , https://github.com/Tasshack/dreame-vacuum/releases
