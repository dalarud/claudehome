# Claude Home

Hemmahubb för huset i Norrahammar: väggpanel, smart bergvärme mot spotpris och Claude som förklarar och föreslår.

## Vad som finns

| Del | Var | Status |
|---|---|---|
| **Värmestyrningen** – deterministisk planering mot spotpris, rumsvakt, husmodell, besparing, dagbok med Ångra | `heatplan/` | Klar och testad. Kör i **skuggläge** tills pumpens register är verifierat. |
| **Simulator** – "vad hade hänt förra veckan?" | `python -m heatplan.simulate` | Klar |
| **Home Assistant** – elpris från Nord Pool, hjälpare, morgonbesked via Claude, skript för panelen, vakthund | `ha/packages/` | Klar, kräver ifyllda id |
| **AppDaemon-app** som kör styrningen varje timme | `ha/appdaemon/` | Klar |
| **Panelen** – alla vyer från designen, demoläge och HA-läge | `panel/` | Klar |
| Thermia Modbus-register för skrivning | `ha/packages/thermia_modbus.yaml.example` | **Ej verifierat** – fas 1/2 på plats |

## Snabbstart

```bash
# Värmestyrningen
python3 -m pytest -q
python3 -m heatplan.simulate data/exempelvecka-syntetisk.csv

# Panelen i demoläge
cd panel && npm install && npm run dev   # öppna http://localhost:5173/?demo
```

Installation i huset: `ha/README.md` och `panel/README.md`.

## Innehåll
- `CLAUDE.md` – bakgrund och regler för arbetet (läses automatiskt av Claude Code)
- `PLAN.md` – byggordning i faser
- `docs/` – huset, hårdvara, Modbus, värmestyrningens spec, designsystem, kostnad för Claude, programvarans uppbyggnad
- `design/` – de 11 skärmarna från designen (1280×800) + generatorskript
- `heatplan/` – värmestyrningen (Python, inga beroenden)
- `tests/` – tester för värmestyrningen
- `ha/` – Home Assistant-konfiguration, AppDaemon-app och verktyg
- `panel/` – panelens webbapp
- `data/` – exempeldata för simulatorn (syntetisk)

## Säkerhet i korthet
- Styrningen skriver aldrig till pumpen förrän registret är verifierat och skrivning är påslagen. Fram till dess loggas bara vad den *skulle* ha gjort.
- Avvikelser är små (högst ±2°), rampas långsamt för att undvika elpatronen och återställs vid fel, ångra och avstängning.
- Barnens rum: aldrig under 20°. Sänkning avbryts om temperaturen där är okänd.
- Lås och larm kräver alltid kod i panelen. Ingen token i panelens filer.
