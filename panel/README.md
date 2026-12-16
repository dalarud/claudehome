# Panelens webbapp

Väggpanelen: Vite + TypeScript + Lit. Byggd efter designskärmarna i `design/` (1280×800). Ytan skalas till skärmen, så den ser likadan ut på en iPad (1180×820) som på en 10"-Android.

## Kör lokalt

```bash
cd panel
npm install
npm run dev          # http://localhost:5173/?demo
```

`?demo` visar demoläget: designens data, alla knappar fungerar lokalt, ingen koppling till huset. Demokoden för larmet är 1234. "Prova larm" under Enheter visar larmvyn.

```bash
npm test             # enhetstester (mappning från HA, format, samtal)
npm run build        # typkontroll + bygge till dist/
```

## Vyer

| Route | Designskärm | Innehåll |
|---|---|---|
| `#/vila` | 2 · Vila | Klocka, en rad från Claude. Går hit efter 3 minuter utan tryck. Dämpad färg 22–06. |
| `#/hem` | 3 · Hem | Morgonbesked med Ja/Varför, hemlägen, värme, ljus, pågår nu, trygghet |
| `#/rum` | 4 · Rum | Rum för rum: ljusnivå, temperatur, musik; Maskiner |
| `#/familjen` | 5 · Familjen | Kalender, köksklockor, inköpslista, snabbval |
| `#/trygghet` | 6 · Trygghet | Larmläge (alltid kod), Claudes kontroll före larmning, dörrar/fönster/rök/vatten |
| `#/larm` | 7 · När larmet går | Visas automatiskt när larmet går. Avstängning kräver kod. |
| `#/samtal` | 8 · Samtal | Fråga Claude. Inget görs förrän du säger ja. |
| `#/dagboken` | 9 · Dagboken | Allt som hänt i dag, med Ångra. Claudes behörigheter. |
| `#/enheter` | 10 · Enheter | Husets hälsa (svarar inte, lågt batteri), kategorier, integritet |
| `#/varme` | 11 · Värme och elpris | Dagens plan, elpris, lägen, rum och gränser, kostnad |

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
  data/ha.ts           websocket mot HA, åtgärder → tjänster/skript
  data/ha-map.ts       rena funktioner: HA-entiteter → datamodell (testas)
  data/config.ts       public/config.json
  views/ch-*.ts        en vy per designskärm
  components/          header och knappsats
  styles.ts            designsystemets tokens
```
