# Resan – navigatorn som en del av hemmet

Navigatorn är byggd för den här familjen och det här huset. Den försöker inte vara Google Maps. Varje del ska följa reglerna nedan, och de går före allt annat.

## 1. Uppmärksamheten hör till vägen

- **Lugnt läge.** Medan bilen rullar (över 12 km/h) visas bara det som behövs för att köra: nästa sväng, fart och gräns, och en kort rad om något händer framåt. Detaljer, val och frågor visas när bilen står still.
- **Ett kort i taget.** Claude först, sedan paus, sedan framme vid ett stopp, sist delning och hemkomst.
- **Rösten är det viktigaste gränssnittet.** Svängar, händelser framåt och Claudes svar läses upp. Fråga Claude startar med ett tryck och lyssnar på svenska.

## 2. Ärlig om det osäkra

- **Ankomsten visas som ett spann** ("16:58–17:06") när osäkerheten är minst fem minuter. Spannet växer med resans längd, med Trafikverkets händelser framåt och med planerade stopp. Panelen hemma visar samma spann.
- Hastighetsgränsen visas bara när den går att hämta. Hellre ingen gräns än fel gräns.
- Claude svarar kort och säger när något är osäkert. Platser kommer från verktygen, inte från minnet.

## 3. Människan bestämmer

- Claude föreslår ett stopp, och det läggs till först när föraren trycker "Kör via …".
- Pausen är ett förslag efter två timmar. "Senare" skjuter den en halvtimme.
- Hemkomsten gör bara det som kryssats i under den här resan. Varje sak skrivs i Dagboken med Ångra.

## 4. Hemmet och resan hänger ihop

- Panelen visar vem som är på väg hem och när, på Hem och på kartan.
- I navigatorn kan man välja vad som ska hända när man kommer hem, till exempel tända ytterbelysningen eller starta laddningen. Valen kommer från knapparna i Hemmet som går att ångra. Lås och larm finns aldrig med, eftersom de alltid kräver kod.
- Panelen gör det när bilen är cirka 700 meter från huset, en gång per resa.

## 5. Integritet

- Delningen frågas en gång och kan stängas av i navigatorn.
- Bara under resan. Raden försvinner när man avslutar. När man är framme städas den bort efter fem minuter, och servern glömmer resor äldre än ett dygn.
- Positionen avrundas till cirka 10 meter och ligger bakom panelens kod.

## 6. Omtanke

- Pauspåminnelse efter två timmars körning, med rastplatser längs vägen. Påminnelsen nollas efter tio minuters stopp.
- Framme vid ett stopp i Claudes plan visas varför stoppet valdes.

## Begränsningar

- Det är en webbsida. Den måste vara öppen med skärmen på. Det finns ingen CarPlay och ingen navigering i bakgrunden.
- Restiderna saknar köer i realtid. Händelser kommer från Trafikverket.
- Rastplatser, mat och hastighetsgränser kommer från OpenStreetMap via Overpass, vars servrar ibland är nere. Då visas felet som text.
