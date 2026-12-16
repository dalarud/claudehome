# Värmestyrning mot spotpris – specifikation

## Mål
Minimera elkostnaden för värme och varmvatten utan att bryta familjens komfortregler. När priset är mycket högt får det bli svalare en begränsad tid; huset förvärms före dyra timmar och återhämtar sig efter.

## Indata
- Spotpris per timme (eller kvart) för i dag och i morgon: Nord Pool, SE3, SEK inkl. moms + nätavgift/energiskatt om känt.
- Rumstemperaturer per rum (TIMMERFLOTTE m.fl.).
- Utetemperatur och prognos.
- Pumpens tillstånd via Modbus: framledning, börvärde, kompressor, varmvattenladdning, intern tillsats.
- Kalenderhändelser som påverkar (t.ex. "hantverkaren 08–12" → vardagsrum 21°).

## Utdata
- Tillfällig förskjutning av rumstemperaturinställningen (eller kurvan) – verifierat register.
- Ev. blockering/flytt av varmvattenladdning till billiga timmar (om register finns).
- Elelementet i källaren via smart kontakt endast under billiga timmar (kontrollera kontaktens maxlast).

## Lägen (väljs av familjen i panelen)
| Läge | Max sänkning | Max tid i följd | Kommentar |
|---|---|---|---|
| Komfort | 0° | – | Flyttar bara förvärmning, aldrig svalare |
| Balans | 1° | 3 h | Standard |
| Sparsam | 2° | 4 h | |

## Rumsregler (hårda gränser, vinner alltid)
- Kök/vardagsrum: mål 21°.
- Sovrum: 19° nattetid.
- Barnens rum: **aldrig under 20°**.
- Källare: elelement bara billiga timmar.

## Algoritm (första version)
1. Varje dygn när morgondagens priser publiceras: klassa timmar som billig / normal / dyr / topp (percentiler mot dygnets fördelning + absoluta trösklar).
2. Planera per timme: n = normal, p = förvärm (+0,5–1° före dyra block), s = sänk (inom lägets gränser), v = varmvatten.
3. Förvärm i timmarna närmast före ett dyrt block, aldrig så kraftigt att intern tillsats startar.
4. Avbryt sänkning direkt om ett rum med hård gräns närmar sig gränsen.
5. Kör om planen varje timme med faktiska temperaturer.
6. Logga varje ändring i Dagboken (vad, varför, beräknad besparing) med Ångra.

## Mått att följa
- Kronor jämfört med "ingen styrning" (samma förbrukningsprofil till dygnsmedelpris).
- Intern tillsats ska vara 0 kWh.
- Tid under komfortgräns per rum.
- COP per dygn för värme respektive varmvatten.

## Fail-safe
Om HA eller Modbus slutar svara återställs inget aktivt; pumpens egna inställningar (kurva 37, rumstemp 22) gäller. Därför ska alla skrivningar vara tillfälliga avvikelser som återställs automatiskt efter en timeout.
