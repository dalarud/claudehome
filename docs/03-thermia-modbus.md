# Thermia Genesis via Modbus TCP

## Slå på i pumpen
1. Settings → BMS → Modbus mode → **TCP/IP** (kan kräva installatörsnivå).
2. Anslut RJ45-porten på displayenheten till nätverket.
3. Hitta IP i routern, reservera den. Port 502. Notera unit ID.

## Integrationer att utvärdera (HACS)
- Inofficiell integration för Thermia Calibra Cool 7 BW / Genesis via HA:s inbyggda Modbus-lager (kräver HA 2026.9+). Testad på Calibra Cool – andra modeller kan ha andra register. Rapportera resultat från Calibra 12 till utvecklaren.
- CJNE/thermiagenesis – äldre, 300+ entiteter, byggd för Diplomat Inverter/Mega.
- Python-biblioteket `aiothermiagenesis` (Genesis 17.1: Atlas, Calibra, Calibra E, Calibra Cool, Calibra RXT, Diplomat Inverter) om egen kod behövs.
- Referens: Homey-appen "Thermia Heat Pump" (Genesis 16) och igordockx/HA-Thermia-Genesis-Monitoring (dashboard).

## Arbetsordning
1. Bara läsning i minst en vecka. Jämför med displayen.
2. Hämta Thermias Modbus-manual för Genesis och lista exakt vilka holding registers som ska skrivas.
3. Skriv ett register i taget, logga före/efter, ha en manuell återställning redo.

## Säkerhet
Modbus TCP har ingen autentisering eller kryptering. Pumpen ska bara nås i hemnätet. Öppna aldrig port 502 i routern.
