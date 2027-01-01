# Poolen: cirkulationspumpen mot spotpriset

Poolens cirkulationspump (trefas, matas från ett elskåp) styrs på samma sätt som värmen: en deterministisk planerare väljer timmarna, Home Assistant slår brytaren, och varje ändring loggas i Dagboken med Ångra. Skillnaden är säsongen. Värmen arbetar mest på vintern. Poolen går bara på sommaren, och på vintern gör den ingenting utom att skydda rören om det fryser.

Läget i dag (januari 2027): pumpen sitter på en vanlig brytare utan wifi. Koden är klar och körs i **skuggläge** tills brytaren är utbytt och provad (steg 1–4 nedan).

## 1. Hårdvaran i elskåpet

Trefas kan inte styras med en vanlig smart kontakt. Det som krävs är en **kontaktor** som bryter de tre faserna, och ett **smart relä** som styr kontaktorns spole.

| Del | Förslag | Varför |
|---|---|---|
| Kontaktor, 3-polig, 230 V spole | t.ex. ABB ESB/AF eller Schneider TeSys, dimensionerad efter pumpens ström (typskylten) | Bryter pumpens tre faser. Motorskyddet i skåpet sitter kvar före kontaktorn. |
| Smart relä | **Shelly 1 Gen3** (billigast, ca 250 kr, wifi, i en kapsling bredvid skåpet eller på DIN-adapter) eller **Shelly Pro 1** (DIN, Ethernet) | Styr kontaktorns spole. Ethernet i elskåpet, lokalt API, ingen molntjänst. Har ett eget schema som fungerar utan Home Assistant. |
| Manöverbrytare Hand–0–Auto | DIN-modul med tre lägen | Familjen kan alltid köra pumpen för hand (Hand) eller stänga av den (0), oavsett Home Assistant. |
| Energimätare (valfri, kan hoppas över) | **Shelly Pro 3EM** med strömtänger på pumpens faser | Visar att pumpen faktiskt går och vad den drar. Styrningen varnar om brytaren är på men pumpen inte drar ström (motorskyddet har löst ut). |
| Vattengivare (om ingen analysator köps) | Vattentät DS18B20 i en dykficka på returröret, via **Shelly Plus Add-on** på en egen **Shelly 1 Gen3/Plus 1** (Pro-reläerna tar inte Add-on), eller en flytande termometer via Zigbee/Thread | Behovet räknas ur vattnets temperatur. Utan givare räknas med 20°. |

**Installationen i elskåpet får bara göras av en behörig elinstallatör** (elsäkerhetslagen). Be om att:
- kontaktorn kopplas efter motorskyddet, med spolen via Shelly-reläet och manöverbrytaren,
- kontaktorn är *normalt öppen*: utan spänning på spolen står pumpen (säkert läge),
- energimätarens tänger sätts på pumpens tre faser,
- Shelly-enheterna får fast IP-adress och nätverkskabel (eller wifi om kabel inte går att dra).

## 1b. Pumpen och vattenkvaliteten

**Pumpen är en Hayward Max-Flo XL (trefas 400 V).** Den har ett varvtal. Trefasversionerna drar ungefär 0,55–0,75 kW och 2–3 A per fas beroende på storlek (0,75 eller 1 hk), så kontaktorn blir liten. Läs av typskylten och sätt `pump_kw` i `apps.yaml`. Tills dess räknas med 0,75 kW.

**Vattenanalysator (temperatur, pH, redox/ORP).** Ingen flytande givare för hemmapooler mäter fritt klor direkt. Redox (ORP, mV) är måttet på hur väl kloret verkar, och tillsammans med pH visar det om vattnet är i ordning. Fritt klor kontrolleras fortfarande med teststickor eller en fotometer då och då.

| Alternativ | Mäter | Till Home Assistant | Bedömning |
|---|---|---|---|
| **Ondilo ICO Pool** (klor- eller saltversion) | temperatur, pH, redox, salthalt/TDS (saltversionen), en gång i timmen | Officiell integration *Ondilo ICO* (via Ondilos moln) | Enklast och stabilast. Flyter i poolen, wifi, batteri. Ca 4 000–5 000 kr. |
| **Blue Connect Go / Plus** | temperatur, pH, redox (Plus även ledningsförmåga/salt) | Community-integration *Blue Connect Local* via Bluetooth, helt lokalt | Inget moln, men inofficiellt. Kräver en Bluetooth-proxy (ESP32) nära poolen. |
| **Mätstation i rörledningen** (t.ex. SEKO PoolDose) | pH, redox, temperatur, och doserar klor och pH själv | Integration *SEKO PoolDose* (lokalt) | Bäst vattenkvalitet, men dyrare och kräver installation. Mäter bara när pumpen går. |

**Budgetvägen (rekommenderas):** en flytande **Zigbee 7-i-1-mätare** (Yieryi BLE-YL01 och liknande, ca 700–1 200 kr) som mäter temperatur, pH, redox, fritt klor (räknat ur redox och pH), TDS, EC och salthalt. Den kopplas via Zigbee (Connect ZBT-2, ZHA eller Zigbee2MQTT), helt lokalt. Köp den som uttryckligen säger Zigbee; wifi-varianterna (Tuya) kräver Tuya Local och tappar ofta uppkopplingen. Värdena är ungefärliga och sonderna behöver kalibreras, så se dem som larmsignaler och kontrollera med teststickor. Ännu billigare, och det vi valt: en **Zigbee-pooltermometer** för temperaturen och teststickor för klor och pH.

**Pooltermometern: Sonoff SNZB-02LD** (versionen med sond, ca 200–300 kr). Zigbee, fungerar lokalt med ZHA och Zigbee2MQTT, vattentät sond på 1,5 m kabel, displayen är IP65 (tål stänk, inte att ligga i vatten). Batteri CR2450.
- Sonden läggs i skimmern (mäter vattnet som cirkulerar) eller hänger ner i poolen. Enheten sitter torrt och i skugga, t.ex. under skimmerlocket.
- Räckvidd: sätt en Zigbee-stickpropp (router, ca 100–150 kr) i ett uttag närmast poolen. Batterigivare förstärker inte nätet.
- I `apps.yaml`: `water_temp_entity` och `water_battery_entity`.
- Styrningen tål att givaren tappar kontakten: senaste rimliga värdet gäller i 12 timmar, sedan räknas med 20°. Värden under 0,5° eller över 40° räknas som fel (sonden ligger i luften) och ger ett besked i Dagboken. Lågt batteri (under 15 %) ger ett besked en gång i veckan under säsongen.

Dyrare alternativ: **Ondilo ICO** om ni vill ha det enkelt, Blue Connect med lokal integration om ni inte vill vara beroende av ett moln. Analysatorns temperatur blir `water_temp_entity`, så behövs ingen separat givare i röret.

Vattenvärden som styrningen ska reagera på (kommande steg): pH utanför 7,0–7,6 eller redox under 650 mV ger ett besked i Dagboken och på panelen, och låg redox ger 2 extra filtertimmar samma dag så att kloret sprids.

## 2. Nätverk och säkerhet

- Shelly-enheterna läggs till i Home Assistant med **Shelly-integrationen** (lokalt). Stäng av Shellys molntjänst i appen om den inte behövs.
- Exponera aldrig enheterna mot internet. Fjärråtkomst går via Home Assistant (Nabu Casa eller motsvarande), som för resten av huset.

## 3. Fail-safe: brytarens eget schema

Ställ in ett schema i Shelly-appen, t.ex. **på 10:00, av 16:00** varje dag under säsongen (samma som `fallback_start` i `apps.yaml`). Det är reserven, motsvarigheten till värmepumpens egen kurva:
- Slutar Home Assistant svara kör reläet sitt eget schema, och poolen får ändå sina timmar.
- Medan Home Assistant fungerar rättar styrningen reläet varje timme (strax efter hel timme), så schemat kan som mest avvika någon minut.
- Stoppas appen lämnas brytaren åt schemat. Manöverbrytaren i skåpet går alltid före.

## 4. Provning innan styrningen får slå brytaren

1. Lägg in `switch_entity` (och `power_entity` och `water_temp_entity` om de finns) i `ha/appdaemon/apps/apps.yaml`.
2. Slå reläet av och på från Home Assistant med manöverbrytaren i Auto. Kontrollera att kontaktorn drar, pumpen går och mätaren visar effekt.
3. Låt styrningen gå i skuggläge några dygn under säsongen. Jämför Dagbokens ”skulle ha startat” med planen.
4. Sätt `verified: true` och slå på **Poolstyrningen får slå brytaren**. Kontrollera i Dagboken och på mätaren att pumpen startar och stannar som planen säger.

## 5. Algoritmen (`poolplan/`)

Ren Python utan beroenden, testad i `tests/test_poolplan.py` och `tests/test_poolcontroller.py`. Panelens port `panel/src/heat/poolplan.ts` testas mot samma svar (`python3 tools/gen_pool_fixtures.py`, `npm test`).

**Säsong.** Poolen räknas som öppen om familjen slagit på *Poolen är öppen för säsongen*. Annars gäller datumen (15 maj–15 september). Utanför säsongen står pumpen.

**Frostskydd.** Om det är 1° eller kallare ute och poolen inte är *vinterstängd* (rören tömda) går pumpen hela tiden, oavsett pris och säsong. Det går före allt annat och kan inte ångras. Värmen arbetar tvärtom: där är kyla skäl att spara försiktigt, här är kyla skäl att köra.

**Behov.** Tumregeln är vattnets temperatur delat med två, i filtertimmar per dygn: 20° ger 10 h, 26° ger 12 h (taket), 12° ger 6 h, och under 8° gäller golvet 4 h. Efter bad, regn eller en chockklorering läggs *Extra filtertimmar i dag* till. De nollställs vid midnatt.

**Timmarna.** Det som återstår av dygnets behov läggs i de billigaste timmarna som är kvar i dag, med villkor som tar hänsyn till motorn och vattnet:
- minst **2 timmar per start** och högst **3 starter per dygn** (en trefasmotor mår inte bra av många starter),
- vattnet står aldrig still mer än **10 timmar** i följd,
- är vattnet **24° eller varmare** går pumpen minst 2 timmar mellan 10 och 18, när sol och bad belastar vattnet mest.

Går villkoren inte att uppfylla släpps de ett i taget (stillestånd, dagtimmar, starter, blocklängd), och planen säger vilket. Behovet släpps aldrig. Lösningen är en dynamisk programmering över timmarna. Kostnaden räknas i heltal, så att Python och panelen ger exakt samma plan.

**Räkningen.** Appen räknar timmarna som faktiskt gått i dag: brytaren när styrningen får slå den, annars planen. Ett block som pågår får inte brytas förrän det gått två timmar. Efter ett långt stillestånd startar pumpen direkt.

**Jämförelsen.** Kostnaden jämförs med samma antal timmar från klockan tio, som en vanlig timer. Med pumpens effekt (typskylten, `pump_kw`) blir det kronor. Ett vanligt sommardygn sparar planen några kronor. Under en säsong blir det några hundralappar, mer när elen är dyr mitt på dagen.

## 6. I Home Assistant

- `ha/packages/claude_home_pool.yaml`: reglagen (*Poolstyrning på*, *får slå brytaren*, *öppen*, *vinterstängd*, *extra timmar*).
- `ha/appdaemon/apps/claude_home/poolstyrning.py`: appen. Den kör varje timme, strax efter värmen.
- `sensor.claude_home_poolplan`: planen för panelen (koder per timme, text, kostnad, status).
- Dagboken: samma fil som värmen. Poolens rader har `kind: pool` och ångras av poolstyrningen (Ångra håller brytaren i det läge den hade i 3 timmar).

## Öppna frågor

- Pumpens exakta effekt (typskylten). Max-Flo XL har ett varvtal; Med varvtalsstyrning kan den gå långsamt längre i stället, och det sparar mer.
- Finns poolvärme (värmepump, solfångare eller elvärmare)? Då ska den planeras ihop med pumpen, eftersom värmen bara får gå när vattnet cirkulerar.
- Klordosering eller saltklorinator som ska följa pumpen?
