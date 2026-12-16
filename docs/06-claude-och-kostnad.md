# Claude i systemet och vad det kostar

- **Styrningen använder ingen AI.** Värmeplanen räknas deterministiskt i HA. Fungerar utan internet.
- **Panelens Claude** (morgonbesked, frågor, röst): HA:s Anthropic-integration med API-nyckel. Betalas per anrop, separat från Claude-prenumerationen. Låg volym + billig modell → troligen några tior i månaden. Sätt utgiftstak i Console.
- **Längre samtal**: Claude-appen kopplad till HA:s MCP-server. Räknas mot användarens prenumeration, men bara när användaren själv skriver.
- Inofficiella tillägg som använder prenumerationens inloggning i HA väljs bort (inte från Anthropic, kan sluta fungera, oklart om tillåtet).
- Claude får bara föreslå ändringar; panelen kräver ett tryck på "Ja" innan något ändras.
