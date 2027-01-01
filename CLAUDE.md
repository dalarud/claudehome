# Claude Home – projektkontext för Claude Code

Läs den här filen först. Den sammanfattar allt som bestämts i det chattsamtal där projektet startade (december 2026).

## Vad projektet är

"Claude Home" är en hemmahubb för en villa i Norrahammar (Jönköping, elområde **SE3**):

1. **En väggpanel** (pekskärm, alltid på) som visar och styr huset: värme, ljus, familjekalender, trygghet/larm, enheter och en dagbok över vad systemet gjort.
2. **Smart styrning av bergvärmepumpen** mot spotpris och rumstemperaturer. Vid mycket höga priser får det bli lite svalare en begränsad tid, inom regler som familjen har satt.
3. **Claude som röst och förklarare**: ett kort morgonbesked, svar på frågor och förslag som användaren godkänner. Claude fattar inte beslut om värmen; det gör en deterministisk algoritm.

Användaren skriver svenska. All text i UI och dokumentation ska vara på svenska.

## Arkitektur (beslutad)

- **Home Assistant** (på en Home Assistant Green) är backend. All logik som måste fungera dygnet runt körs där, även när skärmen är av eller internet ligger nere.
- **Panelen** är en webbapp som serveras från Home Assistant och visas i helskärm/kiosk-läge på en surfplatta. Den pratar med HA via websocket-API:t (`home-assistant-js-websocket`).
- **Värmepumpen** nås lokalt via **Modbus TCP** (port 502). Inget moln.
- **Claude**: Anthropic-integrationen i HA (API-nyckel, betalas per anrop, liten volym, använd en billig modell) för morgonbesked och röst. Längre samtal sker i Claude-appen via HA:s MCP-server och räknas mot användarens prenumeration.

Se `docs/` för detaljer och `PLAN.md` för byggordningen. Hur programvaran hänger ihop: `docs/07-programvara.md`.

## Kodens struktur

- `heatplan/` – värmestyrningen i ren Python utan beroenden. Testas med `python3 -m pytest -q`. Simulator: `python3 -m heatplan.simulate <csv>`.
- `poolplan/` – poolens cirkulationspump mot spotpriset (sommar), samma mönster som `heatplan/`. Port: `panel/src/heat/poolplan.ts`, paritet med `python3 tools/gen_pool_fixtures.py`. Se `docs/09-pool.md`.
- `ha/` – HA-paket (`packages/claude_home.yaml`), AppDaemon-appen som kör `heatplan` varje timme, verktyg.
- `panel/` – webbappen (Vite + TypeScript + Lit). `npm test`, `npm run build`, `npm run dev` (fristående läge) eller `?demo`.
- `panel/src/heat/heatplan.ts` är en port av `heatplan/` för fristående läge. Ändra Python först, porta, kör `python3 tools/gen_parity_fixtures.py` och `npm test` (paritetstest).
- Styrningen kör i **skuggläge** tills `write.verified: true` i `ha/appdaemon/apps/apps.yaml`. Ändra aldrig det utan att registret är verifierat enligt reglerna nedan.

## Viktiga fakta om huset

- Värmepump: **Thermia Calibra 12 (400 V)**, Genesis-plattformen, installerad nov 2019, kompressor bytt dec 2022. Serviceföretag: R.A.s Rör AB.
- Pool med trefas cirkulationspump som matas från ett elskåp; i dag en vanlig brytare utan wifi (jan 2027). Styrs bara sommartid, se `docs/09-pool.md`.
- Bara vattenburna element (radiatorer), ingen golvvärme.
- Inrett källarplan, isolerat endast inifrån, blir kallt. I källaren finns en bärbar värmefläkt på 2000 W som aldrig får slås på automatiskt (se `docs/01-hus-och-varme.md`).
- Jönköping Energi har ingen effektavgift.
- Nuvarande pumpinställningar (16 dec 2026): värmekurva 37, rumstemperaturinställning 22, varmvatten utan komfort/boost.
- BMS-menyn finns på pumpen → firmware är tillräckligt ny för Modbus TCP.
- Nätverk: Google Nest Wifi (router på övervåningen, pumpen i källaren). Pumpen ansluts med kabel eller powerline.
- Befintliga smarta prylar: SmartThings och Google Home. Samsung The Frame (QE50LS03AAUXXC, 2021).

## Regler för arbetet

- **Säkerhet:** Modbus TCP saknar autentisering. Exponera aldrig port 502 eller HA mot internet utan säker fjärråtkomst (Nabu Casa eller motsvarande). Lås och larm kräver kod, aldrig bara röst.
- **Skriv aldrig till ett Modbus-register** som inte är verifierat mot Thermias Genesis-dokumentation och provat på läsning först. Testa skrivningar en i taget och logga dem.
- **Elpatronen (intern tillsats) ska undvikas.** Styrningen får aldrig driva upp temperaturen så snabbt att tillsatsen startar. Kontrollera alltid tillsatsens energi efter ändringar.
- **Fail-safe:** Om HA eller integrationen slutar fungera ska pumpen falla tillbaka på sin egen kurva (37 / 22). Styrningen gör bara tillfälliga, avgränsade avvikelser.
- **Varje automatisk åtgärd loggas i Dagboken** med orsak och en Ångra-knapp.
- Ändra inget i användarens riktiga system utan att först visa vad som ändras och få ett ja.

## Designsystemet (kort)

Fullständigt i `docs/05-designsystem.md`. Mörkt Claude-tema, Inter för UI, Source Serif 4 **bara** när Claude talar, minsta text 15 px, tryckytor minst 48 px, en lugn och konsekvent header på varje vy. Designfilerna i `design/` är referensen – bygg panelen så att den ser ut som dem.

## Designfilerna

`design/*.dc.html` är artboards från ett claude.ai Design-canvas (1280×800 vardera, ordning och titlar i `design/canvas.json`). De innehåller platshållare i formen `{{x}}`, demodata och inline-CSS. Använd dem som visuell spec, inte som produktionskod. `design/tools/build.py` genererade flera av dem och visar tokens och komponentmönster.

Originalet finns som claude.ai-artifact: https://claude.ai/artifact/HT6PmWZGwnPk3nqK7BUHfR
