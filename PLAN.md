# Byggplan

Bocka av i ordning. Varje fas ska fungera på egen hand innan nästa börjar.

## Fas 0 – Hårdvara och grund
- [ ] Köp enligt `docs/02-hardvara.md`.
- [ ] Installera Home Assistant Green vid routern, skapa konto, uppdatera.
- [ ] Lägg till Nord Pool (SE3, SEK) och Google Calendar.
- [ ] Koppla in Connect ZBT-2 (Thread för IKEA TIMMERFLOTTE m.fl.).
- [ ] Sätt upp sensorer: minst vardagsrum, sovrum, barnens rum, källare.

## Fas 1 – Värmepumpen in i HA (bara läsning)
- [ ] Följ `docs/03-thermia-modbus.md`: BMS → Modbus TCP/IP, nätverk, fast IP.
- [ ] Installera Thermia-integration via HACS. Verifiera att avlästa värden stämmer med pumpens display (framledning, börvärde, utetemp, kompressor, varmvatten, tillsats).
- [ ] Logga en vecka: el, levererad värme, COP, rumstemperaturer, spotpris.

## Fas 2 – Värmestyrning (skrivning, försiktigt)
- [ ] Identifiera och verifiera de register som behövs (rumstemp-inställning/offset, ev. varmvattenblockering). En skrivning i taget, med loggning.
- [ ] Implementera algoritmen i `docs/04-varmestyrning-spec.md` som en HA-integration eller AppDaemon/pyscript-app (välj och motivera).
- [ ] Simulera först mot loggad data ("vad hade hänt i förra veckan?") innan styrning slås på.
- [ ] Slå på i läge Komfort, sedan Balans. Följ upp tillsatsen = 0.

## Fas 3 – Panelen
- [ ] Webbapp (förslag: Vite + TypeScript, Lit eller Preact) som serveras från HA (`/local` eller som custom panel).
- [ ] Anslut via `home-assistant-js-websocket` med långlivad token för en dedikerad panelanvändare.
- [ ] Bygg vyerna i den ordning designen visar: Hem → Värme → Rum → Familjen → Trygghet → Dagboken → Enheter → Vila.
- [ ] Kioskläge på skärmen (iPad: guidad åtkomst + 80 %-gräns eller laddning via smart kontakt; Android: Fully Kiosk).

## Fas 4 – Claude
- [ ] Anthropic-integration med API-nyckel och utgiftstak i Console.
- [ ] Morgonbesked: genereras en gång per morgon från fakta i HA (temperaturer, plan, kalender) → visas i serif på Hem.
- [ ] Förslag kräver godkännande i panelen innan något ändras.
- [ ] HA:s MCP-server kopplad till Claude-appen för längre samtal.
- [ ] Röst (Voice Preview Edition) – valfritt.

## Öppna frågor
- Vilken iPad-modell finns? (avgör laddgräns)
- Har elnätet (Jönköping Energi) effektavgift? Påverkar om styrningen även ska kapa effekttoppar.
- Elelementet i källaren: effekt och om det tål att styras via smart kontakt (GRILLPLATS max-last måste kontrolleras).
- Ska varmvatten laddas mot billiga timmar? Kräver ett skrivbart register eller annan lösning.
