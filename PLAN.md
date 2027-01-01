# Byggplan

Bocka av i ordning. Varje fas ska fungera på egen hand innan nästa börjar.

**Programvaran är skriven** (se `docs/07-programvara.md`): värmestyrningen med tester och simulator,
HA-paketet, AppDaemon-appen och panelen. Det som återstår är det som bara kan göras i huset:
hårdvara, inkoppling och verifiering mot den riktiga pumpen. Punkter märkta *(kod klar)* har
färdig programvara men behöver göras på plats.

**Översyn december 2026:** SmartThings-API:t kostar pengar sedan 15/12 och Dreame kräver Home
Assistant. Fixar för AI, radio och Spotify samt ny ordning: `docs/08-oversyn-december-2026.md`.

## Fas 0 – Hårdvara och grund
- [ ] Köp enligt `docs/02-hardvara.md`.
- [ ] Installera Home Assistant Green vid routern, skapa konto, uppdatera.
- [ ] Lägg till Nord Pool (SE3, SEK) och Google Calendar. *(kod klar: `sensor.claude_home_elpris` i `ha/packages/claude_home.yaml`)*
- [ ] Koppla in Connect ZBT-2 (Thread för IKEA TIMMERFLOTTE m.fl.).
- [ ] Sätt upp sensorer: minst vardagsrum, sovrum, barnens rum, källare.

## Fas 1 – Värmepumpen in i HA (bara läsning)
- [ ] Följ `docs/03-thermia-modbus.md`: BMS → Modbus TCP/IP, nätverk, fast IP.
- [ ] Installera Thermia-integration via HACS. Verifiera att avlästa värden stämmer med pumpens display (framledning, börvärde, utetemp, kompressor, varmvatten, tillsats).
- [ ] Logga en vecka: el, levererad värme, COP, rumstemperaturer, spotpris, varmvattnets temperatur och när det laddas. *(kod klar: `ha/tools/export_history.py`)*

## Fas 2 – Värmestyrning (skrivning, försiktigt)
- [ ] Identifiera och verifiera de register som behövs (rumstemp-inställning/offset, ev. varmvattenblockering). En skrivning i taget, med loggning.
- [x] Implementera algoritmen i `docs/04-varmestyrning-spec.md` som en HA-integration eller AppDaemon/pyscript-app (välj och motivera). → `heatplan/` + AppDaemon, motivering i `docs/07-programvara.md`.
- [ ] Simulera först mot loggad data ("vad hade hänt i förra veckan?") innan styrning slås på. *(kod klar: `python -m heatplan.simulate`; skuggläge i HA)*
- [ ] Slå på i läge Komfort, sedan Balans. Följ upp tillsatsen = 0.
- [ ] Förbrukning och förslag: kontrollera sensornamnen under `energy` i `apps.yaml` och beredarens volym. Efter 7 dygn kommer förslag i Värme-vyn. *(kod klar: `heatplan/insights.py`)*
- [ ] Mätkontakt på källarfläkten och HAN-läsare på elmätaren, så att hubben ser hela husets el.

## Fas 3 – Panelen
- [x] Webbapp (förslag: Vite + TypeScript, Lit eller Preact) som serveras från HA (`/local` eller som custom panel). → `panel/`, Vite + TS + Lit.
- [x] Anslut via `home-assistant-js-websocket` för en dedikerad panelanvändare. Ändrat: HA:s vanliga inloggning i stället för långlivad token, eftersom filer under `/local` kan läsas utan inloggning.
- [x] Bygg vyerna i den ordning designen visar: Hem → Värme → Rum → Familjen → Trygghet → Dagboken → Enheter → Vila. (Även Larm och Samtal.)
- [x] Fristående läge för iPad före HA: riktiga elpriser (SE3) och väder, värmeplanen i skuggläge (TypeScript-port med paritetstest mot Python), dagbok med Ångra, kalender, timers, inköpslista, larmkod, Claude med egen nyckel, installerbar webbapp (manifest, offline, tänd skärm).
- [ ] Publicera panelen över https (t.ex. Netlify/GitHub Pages) och lägg till på iPadens hemskärm. Lägg in API-nyckel och larmkod under Inställningar.
- [ ] Kioskläge på skärmen (iPad: guidad åtkomst + 80 %-gräns eller laddning via smart kontakt; Android: Fully Kiosk).

## Fas 4 – Claude
- [ ] Anthropic-integration med API-nyckel och utgiftstak i Console. (Fristående: nyckeln läggs in i panelens inställningar; sätt utgiftstak i Console.)
- [ ] Morgonbesked: genereras en gång per morgon från fakta i HA (temperaturer, plan, kalender) → visas i serif på Hem. *(kod klar: automation `claude_home_morgonbesked`)*
- [x] Förslag kräver godkännande i panelen innan något ändras.
- [ ] HA:s MCP-server kopplad till Claude-appen för längre samtal.
- [ ] Röst (Voice Preview Edition) – valfritt.

## Fas 5 – Poolen (sommar)
Se `docs/09-pool.md`. Kod klar (`poolplan/`, AppDaemon-appen `poolstyrning`), körs i skuggläge.
- [ ] Elinstallatör: kontaktor (3-polig) efter motorskyddet, Shelly Pro 1 på spolen, manöverbrytare Hand–0–Auto, ev. Shelly Pro 3EM på pumpens faser.
- [ ] Shelly i HA (lokalt), reservschema i Shelly-appen (t.ex. 10–16).
- [ ] Pooltermometer Sonoff SNZB-02LD (sond i skimmern) + Zigbee-stickpropp närmast poolen som router. Teststickor för klor och pH.
- [ ] Lägg in entiteterna i `apps.yaml`, prova brytaren, låt den gå i skuggläge några dygn i maj.
- [ ] `verified: true` och *Poolstyrningen får slå brytaren*. Följ upp i Dagboken och på mätaren.

## Öppna frågor
- Vilken iPad-modell finns? (avgör laddgräns)

## Besvarat (17 dec 2026)
- **Effektavgift:** Jönköping Energi har ingen. Styrningen kapar inte effekttoppar, den följer bara spotpriset.
- **Elelementet i källaren** är en bärbar keramisk värmefläkt på 2000 W med fjärrkontroll (Clas Ohlson 46-1108). Den ska inte slås på automatiskt. Se `docs/01-hus-och-varme.md`.
- **Varmvatten mot billiga timmar:** ja, om det räcker för förbrukningen. Mät först i fas 1 och flytta sedan försiktigt. Se `docs/04-varmestyrning-spec.md`.
