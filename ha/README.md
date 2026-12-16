# Home Assistant-konfiguration

Allt som måste fungera dygnet runt körs här, även när panelen är av eller internet ligger nere.

| Fil | Vad |
|---|---|
| `packages/claude_home.yaml` | Hjälpare (värmeläge, behörigheter), elprissensor från Nord Pool, morgonbesked, skript som panelen anropar, vakthund |
| `packages/thermia_modbus.yaml.example` | Reserv om egna Modbus-register behövs. **Inga adresser är verifierade.** |
| `appdaemon/apps/claude_home/varmestyrning.py` | AppDaemon-appen som kör värmeplanen varje timme |
| `appdaemon/apps/apps.yaml` | Appens konfiguration: entiteter, rum och gränser, skrivregister |
| `tools/deploy_appdaemon.sh` | Kopierar `heatplan/` och appen till AppDaemon |
| `tools/export_history.py` | Exporterar elpris och utetemperatur till CSV för simulatorn |

## Installation

### 1. Paketet
1. Kopiera `packages/claude_home.yaml` till `/config/packages/`.
2. I `configuration.yaml`:
   ```yaml
   homeassistant:
     packages: !include_dir_named packages
   ```
3. Byt ut `<NORDPOOL_CONFIG_ENTRY_ID>` och `<AI_TASK_ENTITY>`.
4. Kontrollera entitets-id för rumsgivare, Thermia och kalender i morgonbeskedets text.
5. Utvecklarverktyg → YAML → Kontrollera konfiguration → Starta om.
6. Jämför `sensor.claude_home_elpris` med Nord Pools egen sensor. Om värdet är 10 gånger fel: svaret är inte i SEK/MWh. Justera faktorn 0.1.

### 2. Värmestyrningen (AppDaemon)
Varför AppDaemon: vanlig Python som testas utan HA (`pytest`), körs i egen process så ett fel inte fäller HA, och återställer pumpen när appen stoppas.

1. Installera tillägget **AppDaemon** (Inställningar → Tillägg).
2. Kör från repot (via Samba-tillägget eller SSH):
   ```bash
   ha/tools/deploy_appdaemon.sh /addon_configs/a0d7b954_appdaemon/apps
   ```
3. Lägg in `apps.yaml` och justera entitets-id.
4. I `appdaemon.yaml`, så att AppDaemon inte försöker läsa paketet som egna appar:
   ```yaml
   appdaemon:
     exclude_dirs:
       - heatplan
   ```
5. Slå på `input_boolean.claude_home_varmestyrning`. Styrningen kör nu i **skuggläge**: den räknar, visar planen i panelen och skriver "Skuggläge: …" i Dagboken, men skickar ingenting till pumpen.

### 3. Från skuggläge till riktig styrning (fas 2)
Gör det här i ordning, ett steg i taget, och skriv ner före/efter:

1. Läs i minst en vecka (fas 1). Kör simulatorn mot den veckan:
   ```bash
   python3 ha/tools/export_history.py --days 7 > data/forra-veckan.csv
   python3 -m heatplan.simulate data/forra-veckan.csv
   ```
2. Hämta Thermias Modbus-dokumentation för Genesis. Identifiera holding-registret för rumstemperaturinställningen, skala och tillåtna gränser.
3. Läs registret och jämför med displayen (22,0°).
4. Fyll i `write:` i `apps.yaml` (address, baseline_raw, raw_per_degree, min_raw, max_raw). Lämna `verified: false`.
5. Prova **en** skrivning för hand (Utvecklarverktyg → Åtgärder → `modbus.write_register`) med grundvärdet + 0,5°. Kontrollera displayen. Skriv tillbaka grundvärdet. Kontrollera tillsatsens energi.
6. Sätt `verified: true`, fyll i samma register i skriptet `claude_home_aterstall_pumpen` och ta bort raden `value_template: "{{ false }}"`.
7. Slå på `input_boolean.claude_home_skriv_till_pumpen`. Börja i läge Komfort, sedan Balans. Följ upp att intern tillsats är 0 kWh.

Om skrivningen slås av medan en avvikelse ligger i pumpen skriver appen tillbaka grundvärdet direkt. Vakthunden gör samma sak om appen tystnar i 90 minuter.

> **Begränsning:** Om hela HA-lådan dör medan en sänkning pågår ligger avvikelsen kvar i pumpen tills HA är tillbaka. Därför är avvikelserna små (högst ±2°, standard −1°) och korta. Undersök i Thermias dokumentation om Genesis har en BMS-timeout som återställer värden automatiskt – i så fall är det den bästa fail-safen.

### 4. Panelen
Se `panel/README.md`. Bygg och kopiera `panel/dist/` till `/config/www/claude-home/`.

## Händelser och skript

Panelen anropar **skript** (inte händelser), eftersom bara administratörer får avfyra händelser via websocket och panelen ska ha en egen, begränsad användare.

| Skript | Gör |
|---|---|
| `script.claude_home_angra` (`id`) | Ångrar en dagbokspost |
| `script.claude_home_godkann_plan` | Godkänner dagens värmeplan |
| `script.claude_home_forslag_svar` (`svar`, `forslag`) | Ja/nej på Claudes förslag; ja → läggs i `todo.claude_home` |
| `script.claude_home_dagbok` (`text`, `who`) | Skriver i dagboken (använd från egna automationer) |
| `script.claude_home_hemlage` (`lage`) | Väljer hemläge och aktiverar scen med samma namn |

## Entiteter som skapas

| Entitet | Från | Innehåll |
|---|---|---|
| `sensor.claude_home_elpris` | paketet | Pris nu; attribut `today`, `tomorrow` (öre/kWh) |
| `sensor.claude_home_varmeplan` | AppDaemon | Gällande förskjutning; attribut `codes`, `offsets`, `today_prices`, `text`, `low`, `cost_kr`, `baseline_kr`, `saved_kr`, `status`, `rooms`, `guard` |
| `sensor.claude_home_dagbok` | AppDaemon | Antal poster i dag; attribut `entries` |
| `sensor.claude_home_morgonbesked` | paketet | Attribut `text`, `forslag` |

## Säkerhet
- Port 502 och HA får aldrig öppnas direkt mot internet. Använd Nabu Casa eller motsvarande för fjärråtkomst.
- Panelanvändaren ska **inte** vara administratör.
- Lås och larm kräver kod i panelen. Röstassistenten ska inte få exponerade lås eller larm (Inställningar → Röstassistenter → Exponera).
