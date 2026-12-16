import os
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..') + '/'
FONTS='<link rel="preconnect" href="https://fonts.googleapis.com">\n<link href="https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,400&family=Inter:wght@300;400;500&display=swap" rel="stylesheet">'
def SP(s=20,c='#D97757'):
    return f'<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="{c}" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" style="flex-shrink: 0"><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/></svg>'
TABS=[('Main.dc.html','Hem'),('Hemmet.dc.html','Rum'),('Varme.dc.html','Värme'),('Familj.dc.html','Familjen'),('Trygghet.dc.html','Trygghet'),('Dagbok.dc.html','Dagboken')]
def header(active):
    tabs=[]
    for f,l in TABS:
        st='color: #F3EFE6; border-bottom: 2px solid #D97757' if f==active else 'color: #C9C4B8'
        tabs.append(f'<a href="{f}" style="min-height: 48px; padding: 0 14px; display: flex; align-items: center; font-size: 17px; {st}">{l}</a>')
    est='color: #F3EFE6; border-bottom: 2px solid #D97757' if active=='Enheter.dc.html' else 'color: #C9C4B8'
    return f'''<header style="display: flex; justify-content: space-between; align-items: center">
    <div style="display: flex; align-items: center; gap: 16px">
      <span style="font-size: 24px; font-weight: 500; font-variant-numeric: tabular-nums">07:20</span>
      <span style="font-size: 16px; color: #C9C4B8">Lör 12 dec · −2° ute</span>
      <span style="padding: 5px 12px; border-radius: 10px; background: #252422; font-size: 15px; color: #C9C4B8">Larm av</span>
    </div>
    <div style="display: flex; align-items: center; gap: 6px">
      <nav aria-label="Huvudmeny" style="display: flex">{''.join(tabs)}</nav>
      <a href="Enheter.dc.html" aria-label="Enheter och inställningar" style="width: 48px; height: 48px; display: flex; align-items: center; justify-content: center; {est}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h10M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg></a>
      <a href="Samtal.dc.html" aria-label="Prata med Claude" style="width: 48px; height: 48px; margin-left: 6px; border-radius: 24px; background: #D97757; display: flex; align-items: center; justify-content: center">{SP(20,'#1C1B19')}</a>
    </div>
  </header>'''
def page(fname,title,body,script):
    html=f'''<!doctype html>
<html lang="sv">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
{FONTS}
<style>
body{{margin:0;font-family:Inter,system-ui,sans-serif;background:#1C1B19;color:#F3EFE6}}
a{{color:#F3EFE6;text-decoration:none}}a:hover{{color:#FFFFFF}}
button{{font-family:inherit}}
</style>
</helmet>
<div style="width: 1280px; height: 800px; box-sizing: border-box; background: #1C1B19; color: #F3EFE6; padding: 28px 48px 32px 56px; display: flex; flex-direction: column; gap: 24px; font-family: Inter, system-ui, sans-serif">
  {header(fname)}
{body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":1280,"height":800}}}}'>
{script}
</script>
</body>
</html>
'''
    open(OUT+fname,'w').write(html)

LABEL='font-size: 15px; font-weight: 500; color: #A39E93'
TILE='background: #252422; border-radius: 22px; padding: 20px 22px; display: flex; flex-direction: column'
SERIF="font-family: 'Source Serif 4', Georgia, serif"
BTN2='min-height: 52px; padding: 0 20px; border-radius: 14px; border: 1px solid #3D3B37; background: transparent; color: #F3EFE6; font-size: 16px; cursor: pointer'
BTN1='min-height: 52px; padding: 0 22px; border-radius: 14px; border: none; background: #F3EFE6; color: #1C1B19; font-size: 16px; font-weight: 500; cursor: pointer'
ROW='min-height: 52px; display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: 1px solid #34322F; font-size: 17px'

# ---------------- HEM ----------------
hem_body=f'''  <section aria-label="Claude" style="background: #252422; border-radius: 24px; padding: 22px 24px; display: flex; align-items: center; gap: 20px">
    {SP(28)}
    <p style="margin: 0; flex-grow: 1; {SERIF}; font-size: 24px; line-height: 1.4">{{{{brief}}}}</p>
    <sc-if value="{{{{asking}}}}" hint-placeholder-val="{{{{ true }}}}">
      <div style="display: flex; gap: 8px; flex-shrink: 0">
        <button onClick="{{{{yes}}}}" style="{BTN1}">Ja, gör det</button>
        <a href="Dagbok.dc.html" style="{BTN2}; display: flex; align-items: center">Varför?</a>
      </div>
    </sc-if>
  </section>

  <div role="group" aria-label="Lägen för hela huset" style="display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px">
    <sc-for list="{{{{scenes}}}}" as="s" hint-placeholder-count="5">
      <button onClick="{{{{s.pick}}}}" style="min-height: 64px; border-radius: 16px; border: 1px solid {{{{s.border}}}}; background: {{{{s.bg}}}}; color: {{{{s.ink}}}}; font-size: 18px; cursor: pointer">{{{{s.label}}}}</button>
    </sc-for>
  </div>

  <div style="flex-grow: 1; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; min-height: 0">
    <a href="Varme.dc.html" style="{TILE}; gap: 4px">
      <span style="{LABEL}">Värme · styrs efter elpriset</span>
      <span style="font-size: 56px; font-weight: 300; line-height: 1.15">21°</span>
      <span style="font-size: 16px; color: #C9C4B8">Kök och vardagsrum</span>
      <div style="flex-grow: 1"></div>
      <div style="{ROW}"><span>Sovrum</span><span style="color: #E8946A">16°</span></div>
      <div style="{ROW}"><span>Källare</span><span style="color: #E8946A">16°</span></div>
    </a>

    <div style="{TILE}; gap: 8px">
      <div style="display: flex; justify-content: space-between"><span style="{LABEL}">Ljus</span><span style="font-size: 15px; color: #A39E93">{{{{litCount}}}}</span></div>
      <sc-for list="{{{{lights}}}}" as="l" hint-placeholder-count="3">
        <button onClick="{{{{l.toggle}}}}" style="min-height: 56px; padding: 0 16px; border-radius: 14px; border: none; background: {{{{l.bg}}}}; color: {{{{l.ink}}}}; display: flex; justify-content: space-between; align-items: center; font-size: 17px; cursor: pointer"><span>{{{{l.name}}}}</span><span style="font-size: 15px">{{{{l.state}}}}</span></button>
      </sc-for>
      <div style="flex-grow: 1"></div>
      <button onClick="{{{{allOff}}}}" style="{BTN2}">Släck allt</button>
    </div>

    <div style="{TILE}; gap: 2px">
      <span style="{LABEL}; margin-bottom: 8px">Pågår nu</span>
      <sc-for list="{{{{now}}}}" as="n" hint-placeholder-count="4">
        <div style="min-height: 58px; display: flex; flex-direction: column; justify-content: center; gap: 2px; border-top: 1px solid #34322F">
          <span style="display: flex; justify-content: space-between; font-size: 17px"><span>{{{{n.name}}}}</span><span style="font-variant-numeric: tabular-nums">{{{{n.value}}}}</span></span>
          <span style="font-size: 15px; color: #A39E93">{{{{n.note}}}}</span>
        </div>
      </sc-for>
    </div>

    <a href="Trygghet.dc.html" style="{TILE}; gap: 4px">
      <span style="{LABEL}">Trygghet</span>
      <span style="font-size: 28px; font-weight: 300; margin: 6px 0 4px">Larm av</span>
      <div style="{ROW}"><span>Ytterdörren</span><span style="color: #C9C4B8">Låst</span></div>
      <div style="{ROW}"><span>Altandörren</span><span style="color: #E8946A">Olåst</span></div>
      <div style="{ROW}"><span>Sovrumsfönster</span><span style="color: #E8946A">På glänt</span></div>
      <div style="flex-grow: 1"></div>
      <span style="font-size: 15px; color: #A39E93">Rök och vatten: allt lugnt</span>
    </a>
  </div>'''
hem_script='''class Component extends DCLogic {
  constructor(props) { super(props); this.state = { scene: -1, on: { 0: true, 1: true }, done: false }; }
  renderVals() {
    const sc = this.state.scene, on = this.state.on, d = this.state.done;
    const lights = [['Kök', '70 %'], ['Hall', '30 %'], ['Vardagsrum', '70 %']];
    const lit = lights.filter((x, i) => on[i]).length;
    return {
      brief: d ? 'Klart, kurvan är nu 39. Jag mäter sovrummet och källaren och säger till på tisdag om det hjälpte.' : 'God morgon, Erik. Sovrummet och källaren höll bara 16° i natt. Ska jag höja värmekurvan till 39 och följa upp i tre dygn?',
      asking: !d, yes: () => this.setState({ done: true }),
      scenes: ['God morgon', 'Borta', 'Middag', 'Film', 'God natt'].map((label, i) => ({ label,
        bg: i === sc ? '#F3EFE6' : 'transparent', ink: i === sc ? '#1C1B19' : '#F3EFE6',
        border: i === sc ? '#F3EFE6' : '#3D3B37', pick: () => this.setState({ scene: i === sc ? -1 : i }) })),
      litCount: lit === 0 ? 'Allt släckt' : lit + ' tända',
      lights: lights.map((l, i) => ({ name: l[0], state: on[i] ? l[1] : 'Av',
        bg: on[i] ? '#F3EFE6' : '#2E2D2A', ink: on[i] ? '#1C1B19' : '#F3EFE6',
        toggle: () => this.setState({ on: { ...on, [i]: !on[i] } }) })),
      allOff: () => this.setState({ on: {} }),
      now: [
        { name: 'Tvätten', value: '42 min', note: 'Torktumlaren tar vid sedan' },
        { name: 'Ugnen', value: '12:40', note: 'Timer i köket' },
        { name: 'Musik i köket', value: 'P2', note: 'Låg volym' },
        { name: 'Disken', value: '02:00', note: 'Billigaste timmen i natt' }
      ]
    };
  }
}'''
page('Main.dc.html','Claude Home – Hem',hem_body,hem_script)

# ---------------- RUM ----------------
rum_body=f'''  <div style="flex-grow: 1; display: flex; gap: 28px; min-height: 0">
    <div style="width: 300px; flex-shrink: 0; display: flex; flex-direction: column; gap: 4px">
      <sc-for list="{{{{rooms}}}}" as="r" hint-placeholder-count="7">
        <button onClick="{{{{r.pick}}}}" style="min-height: 64px; padding: 0 18px; border-radius: 16px; border: none; background: {{{{r.bg}}}}; display: flex; justify-content: space-between; align-items: center; gap: 10px; text-align: left; color: #F3EFE6; cursor: pointer">
          <span style="font-size: 18px">{{{{r.name}}}}</span>
          <span style="font-size: 16px; color: {{{{r.tone}}}}">{{{{r.sum}}}}</span>
        </button>
      </sc-for>
    </div>

    <main style="flex-grow: 1; background: #252422; border-radius: 24px; padding: 26px 28px; display: flex; flex-direction: column; gap: 18px; min-width: 0">
      <div style="display: flex; justify-content: space-between; align-items: baseline">
        <h1 style="margin: 0; font-size: 32px; font-weight: 500">{{{{room.name}}}}</h1>
        <span style="font-size: 16px; color: #C9C4B8">{{{{room.status}}}}</span>
      </div>

      <sc-if value="{{{{isRoom}}}}" hint-placeholder-val="{{{{ true }}}}">
        <div style="display: flex; flex-direction: column; gap: 10px">
          <div style="display: flex; justify-content: space-between"><span style="{LABEL}">Ljus</span><span style="font-size: 15px; color: #A39E93">{{{{room.lamps}}}}</span></div>
          <div role="group" aria-label="Ljusnivå" style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px">
            <sc-for list="{{{{levels}}}}" as="l" hint-placeholder-count="4">
              <button onClick="{{{{l.pick}}}}" style="min-height: 60px; border-radius: 14px; border: 1px solid {{{{l.border}}}}; background: {{{{l.bg}}}}; color: {{{{l.ink}}}}; font-size: 18px; cursor: pointer">{{{{l.label}}}}</button>
            </sc-for>
          </div>
        </div>
        <div style="min-height: 84px; padding: 0 20px; border-radius: 18px; background: #2E2D2A; display: flex; align-items: center; gap: 16px">
          <span style="flex-grow: 1; display: flex; flex-direction: column; gap: 4px"><span style="{LABEL}">Klimat</span><span style="font-size: 17px">{{{{room.climate}}}}</span></span>
          <button onClick="{{{{down}}}}" aria-label="Sänk önskad temperatur" style="width: 52px; height: 52px; border-radius: 26px; border: 1px solid #3D3B37; background: transparent; color: #F3EFE6; font-size: 24px; cursor: pointer">−</button>
          <span style="min-width: 84px; text-align: center; display: flex; flex-direction: column"><span style="font-size: 34px; font-weight: 300; color: {{{{room.tone}}}}">{{{{room.temp}}}}</span><span style="font-size: 15px; color: #A39E93">önskat {{{{target}}}}°</span></span>
          <button onClick="{{{{up}}}}" aria-label="Höj önskad temperatur" style="width: 52px; height: 52px; border-radius: 26px; border: 1px solid #3D3B37; background: transparent; color: #F3EFE6; font-size: 24px; cursor: pointer">+</button>
        </div>
        <div style="min-height: 84px; padding: 0 20px; border-radius: 18px; background: #2E2D2A; display: flex; align-items: center; gap: 16px">
          <span style="flex-grow: 1; display: flex; flex-direction: column; gap: 4px"><span style="{LABEL}">Musik och tv</span><span style="font-size: 17px">{{{{room.media}}}}</span></span>
          <button onClick="{{{{togglePlay}}}}" style="{BTN2}">{{{{playLabel}}}}</button>
        </div>
      </sc-if>

      <sc-if value="{{{{isMachines}}}}" hint-placeholder-val="{{{{ false }}}}">
        <sc-for list="{{{{machines}}}}" as="m" hint-placeholder-count="4">
          <div style="min-height: 76px; padding: 0 20px; border-radius: 18px; background: #2E2D2A; display: flex; align-items: center; gap: 16px">
            <span style="flex-grow: 1; display: flex; flex-direction: column; gap: 4px"><span style="{LABEL}">{{{{m.name}}}}</span><span style="font-size: 18px">{{{{m.state}}}}</span></span>
            <span style="font-size: 15px; color: #A39E93; text-align: right; max-width: 260px">{{{{m.note}}}}</span>
          </div>
        </sc-for>
      </sc-if>

      <div style="flex-grow: 1"></div>
      <sc-if value="{{{{room.hasHint}}}}" hint-placeholder-val="{{{{ false }}}}">
        <div style="display: flex; gap: 14px; align-items: center; border-top: 1px solid #34322F; padding-top: 16px">
          {SP(20)}
          <span style="flex-grow: 1; {SERIF}; font-size: 20px; line-height: 1.4">{{{{room.hint}}}}</span>
          <a href="Dagbok.dc.html" style="{BTN2}; display: flex; align-items: center">Varför?</a>
        </div>
      </sc-if>
    </main>
  </div>'''
rum_script='''class Component extends DCLogic {
  constructor(props) { super(props); this.state = { room: 2, level: { 0: 2, 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 }, target: { 0: 21, 1: 21, 2: 19, 3: 20, 4: 18, 5: 0 }, playing: true }; }
  renderVals() {
    const warm = '#E8946A', soft = '#C9C4B8';
    const rooms = [
      { name: 'Kök', sum: '21° · tänt', lamps: 'Tak, bänk, matbord', media: 'P2 · låg volym', climate: 'Golvvärme och element', temp: '21°', status: 'Någon är här' },
      { name: 'Vardagsrum', sum: '21°', lamps: 'Taklampa, golvlampa', media: 'Frame-tv · konstläge', climate: 'Element', temp: '21°', status: 'Tomt' },
      { name: 'Sovrum', sum: '16°', warm: true, lamps: 'Taklampa, sänglampor', media: 'Inget spelas', climate: 'Element · övervåningen', temp: '16°', status: 'Väckning 06:15', hint: 'Kallast på morgonen. Lufta elementet här först, luft samlas högst upp.' },
      { name: 'Barnens rum', sum: '20°', lamps: 'Taklampa, nattlampa', media: 'Sagor kan startas härifrån', climate: 'Element', temp: '20°', status: 'Tomt' },
      { name: 'Källare', sum: '16°', warm: true, lamps: 'Taklampa', media: 'Ingen högtalare', climate: 'Element och elelement · fukt 58 %', temp: '16°', status: 'Tomt', hint: 'Elementet räcker inte här. Ska elelementet hålla 18° när någon är i källaren?' },
      { name: 'Ute', sum: '−2°', lamps: 'Entré och uppfart', media: 'Dörrklocka · ingen rörelse', climate: 'Värmepumpens utegivare', temp: '−2°', status: 'Mörkt till 08:30' },
      { name: 'Maskiner', sum: 'Tvätt 42 min', machines: true, status: 'Går när elen är billig', hint: 'Disken startar 02:00, då är elen billigast i natt.' }
    ];
    const ri = this.state.room, r = rooms[ri], lv = this.state.level[ri] ?? 0, p = this.state.playing;
    const tg = this.state.target[ri] ?? 20;
    const setT = (v) => this.setState({ target: { ...this.state.target, [ri]: v } });
    return {
      rooms: rooms.map((x, i) => ({ name: x.name, sum: x.sum, tone: x.warm ? warm : soft,
        bg: i === ri ? '#252422' : 'transparent', pick: () => this.setState({ room: i }) })),
      room: { name: r.name, status: r.status, lamps: r.lamps || '', media: r.media || '', climate: r.climate || '', temp: r.temp || '', tone: r.warm ? warm : '#F3EFE6', hint: r.hint || '', hasHint: !!r.hint },
      isRoom: !r.machines, isMachines: !!r.machines,
      target: tg, up: () => setT(tg + 1), down: () => setT(tg - 1),
      levels: ['Av', '30 %', '70 %', '100 %'].map((label, i) => ({ label,
        bg: i === lv ? '#F3EFE6' : 'transparent', ink: i === lv ? '#1C1B19' : '#F3EFE6',
        border: i === lv ? '#F3EFE6' : '#3D3B37',
        pick: () => this.setState({ level: { ...this.state.level, [ri]: i } }) })),
      playLabel: p ? 'Pausa' : 'Spela', togglePlay: () => this.setState({ playing: !p }),
      machines: [
        { name: 'Tvättmaskinen', state: '42 minuter kvar', note: 'Säger till i rummet där ni är' },
        { name: 'Torktumlaren', state: 'Väntar på tvätten', note: 'Startar när tvätten är klar' },
        { name: 'Diskmaskinen', state: 'Fylld', note: 'Startar 02:00, billigast i natt' },
        { name: 'Bergvärmen', state: 'Går som den ska', note: 'Kurva 37 · varmvatten 56°' }
      ]
    };
  }
}'''
page('Hemmet.dc.html','Claude Home – Rum',rum_body,rum_script)

# ---------------- FAMILJEN ----------------
fam_body=f'''  <div style="flex-grow: 1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; min-height: 0">
    <section style="{TILE}; gap: 4px">
      <h1 style="margin: 0 0 10px; font-size: 26px; font-weight: 500">Kalendern</h1>
      <span style="{LABEL}; margin-top: 4px">I dag</span>
      <div style="{ROW}; justify-content: flex-start; gap: 16px"><span style="width: 56px; color: #C9C4B8">10:00</span><span>Simskola</span></div>
      <div style="{ROW}; justify-content: flex-start; gap: 16px"><span style="width: 56px; color: #C9C4B8">16:00</span><span>Middag hos farmor</span></div>
      <span style="{LABEL}; margin-top: 14px">I morgon</span>
      <div style="{ROW}; justify-content: flex-start; gap: 16px"><span style="width: 56px; color: #C9C4B8">08:30</span><span>Hantverkaren kommer</span></div>
      <div style="flex-grow: 1"></div>
      <div style="display: flex; gap: 12px; align-items: flex-start; border-top: 1px solid #34322F; padding-top: 16px">
        {SP(18)}
        <span style="{SERIF}; font-size: 19px; line-height: 1.45">Hantverkaren får en dörrkod som bara gäller i morgon 08–12.</span>
      </div>
    </section>

    <section style="{TILE}; gap: 12px">
      <h1 style="margin: 0 0 2px; font-size: 26px; font-weight: 500">Köket</h1>
      <sc-for list="{{{{timers}}}}" as="t" hint-placeholder-count="2">
        <div style="min-height: 84px; padding: 0 18px; border-radius: 18px; background: #2E2D2A; display: flex; align-items: center; justify-content: space-between">
          <span style="display: flex; flex-direction: column; gap: 2px"><span style="{LABEL}">{{{{t.name}}}}</span><span style="font-size: 34px; font-weight: 300; font-variant-numeric: tabular-nums">{{{{t.time}}}}</span></span>
          <button onClick="{{{{t.toggle}}}}" style="{BTN2}">{{{{t.label}}}}</button>
        </div>
      </sc-for>
      <div style="flex-grow: 1"></div>
      <a href="Samtal.dc.html" style="min-height: 84px; padding: 0 18px; border-radius: 18px; border: 1px solid #3D3B37; display: flex; align-items: center; gap: 14px">
        {SP(22)}
        <span style="display: flex; flex-direction: column; gap: 3px"><span style="font-size: 18px">Laga mat med Claude</span><span style="font-size: 15px; color: #A39E93">Ett steg i taget, timers startar själva</span></span>
      </a>
    </section>

    <section style="{TILE}; gap: 2px">
      <h1 style="margin: 0 0 10px; font-size: 26px; font-weight: 500">Inköpslistan</h1>
      <sc-for list="{{{{shop}}}}" as="s" hint-placeholder-count="5">
        <button onClick="{{{{s.toggle}}}}" style="min-height: 54px; padding: 0 2px; border: none; border-top: 1px solid #34322F; background: transparent; display: flex; gap: 14px; align-items: center; text-align: left; font-size: 17px; color: {{{{s.color}}}}; text-decoration: {{{{s.line}}}}; cursor: pointer">
          <span style="width: 24px; height: 24px; border-radius: 7px; border: 2px solid #D97757; background: {{{{s.box}}}}; flex-shrink: 0"></span>{{{{s.name}}}}
        </button>
      </sc-for>
      <div style="flex-grow: 1"></div>
      <span style="font-size: 15px; color: #A39E93">Synkas till allas mobiler</span>
    </section>
  </div>

  <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px">
    <sc-for list="{{{{actions}}}}" as="a" hint-placeholder-count="4">
      <button style="min-height: 72px; padding: 0 20px; border-radius: 18px; border: 1px solid #3D3B37; background: transparent; color: #F3EFE6; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 3px; text-align: left; cursor: pointer">
        <span style="font-size: 18px">{{{{a.label}}}}</span>
        <span style="font-size: 15px; color: #A39E93">{{{{a.hint}}}}</span>
      </button>
    </sc-for>
  </div>'''
fam_script='''class Component extends DCLogic {
  constructor(props) { super(props); this.state = { paused: {}, done: { 4: true } }; }
  renderVals() {
    const pz = this.state.paused, dn = this.state.done;
    const items = ['Mjölk', 'Kaffe', 'AAA-batterier', 'Havregryn', 'Diskmedel'];
    return {
      timers: [['Ugnen', '12:40'], ['Ägg', '03:05']].map((t, i) => ({ name: t[0], time: t[1],
        label: pz[i] ? 'Fortsätt' : 'Pausa', toggle: () => this.setState({ paused: { ...pz, [i]: !pz[i] } }) })),
      shop: items.map((name, i) => {
        const d = !!dn[i];
        return { name, color: d ? '#A39E93' : '#F3EFE6', line: d ? 'line-through' : 'none', box: d ? '#C6613F' : 'transparent',
          toggle: () => this.setState({ done: { ...dn, [i]: !d } }) };
      }),
      actions: [
        { label: 'Utrop', hint: 'Till alla rum eller ett' },
        { label: 'Röstlapp', hint: 'Till den som kommer hem' },
        { label: 'Ring', hint: 'Röstsamtal' },
        { label: 'Hitta mobilen', hint: 'Ringer även på ljudlöst' }
      ]
    };
  }
}'''
page('Familj.dc.html','Claude Home – Familjen',fam_body,fam_script)

# ---------------- TRYGGHET ----------------
try_body=f'''  <div style="flex-grow: 1; display: flex; gap: 28px; min-height: 0">
    <div style="flex-grow: 1; display: flex; flex-direction: column; gap: 16px; min-width: 0">
      <div role="group" aria-label="Larmläge" style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px">
        <sc-for list="{{{{modes}}}}" as="m" hint-placeholder-count="3">
          <button onClick="{{{{m.pick}}}}" style="min-height: 80px; border-radius: 18px; border: 1px solid {{{{m.border}}}}; background: {{{{m.bg}}}}; color: {{{{m.ink}}}}; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; cursor: pointer">
            <span style="font-size: 20px; font-weight: 500">{{{{m.label}}}}</span>
            <span style="font-size: 15px; color: {{{{m.sub}}}}">{{{{m.hint}}}}</span>
          </button>
        </sc-for>
      </div>
      <span style="font-size: 15px; color: #A39E93">Avlarmning och upplåsning kräver kod eller telefon, aldrig bara rösten.</span>

      <section aria-label="Claude kontrollerar huset" style="{TILE}; gap: 4px">
        <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 8px">{SP(22)}<span style="{SERIF}; font-size: 22px">{{{{checkTitle}}}}</span></div>
        <sc-for list="{{{{checks}}}}" as="c" hint-placeholder-count="3">
          <div style="min-height: 60px; display: flex; align-items: center; gap: 14px; border-top: 1px solid #34322F">
            <span style="width: 12px; height: 12px; border-radius: 6px; background: {{{{c.dot}}}}; flex-shrink: 0"></span>
            <span style="flex-grow: 1; font-size: 18px">{{{{c.text}}}}</span>
            <sc-if value="{{{{c.hasFix}}}}" hint-placeholder-val="{{{{ true }}}}"><button onClick="{{{{c.fix}}}}" style="{BTN2}">{{{{c.action}}}}</button></sc-if>
          </div>
        </sc-for>
      </section>

      <section style="{TILE}; flex-direction: row; align-items: center; gap: 16px">
        <span style="flex-grow: 1; display: flex; flex-direction: column; gap: 4px">
          <span style="{LABEL}">Gästkod</span>
          <span style="font-size: 18px">Hantverkaren · i morgon 08–12</span>
          <span style="font-size: 15px; color: #A39E93">Skapad med rösten från kalenderhändelsen</span>
        </span>
        <button style="{BTN2}">Ändra</button>
      </section>
    </div>

    <aside style="width: 380px; flex-shrink: 0; display: flex; flex-direction: column; gap: 6px">
      <sc-for list="{{{{groups}}}}" as="g" hint-placeholder-count="7">
        <div style="min-height: 66px; padding: 0 18px; border-radius: 16px; background: #252422; display: flex; flex-direction: column; justify-content: center; gap: 3px">
          <span style="{LABEL}">{{{{g.label}}}}</span>
          <span style="font-size: 17px; color: {{{{g.tone}}}}">{{{{g.value}}}}</span>
        </div>
      </sc-for>
      <div style="flex-grow: 1"></div>
      <a href="Larm.dc.html" style="min-height: 48px; padding: 0 8px; display: flex; align-items: center; justify-content: space-between; font-size: 16px; color: #C9C4B8">Så hanterar Claude ett larm <span style="color: #D97757">→</span></a>
    </aside>
  </div>'''
try_script='''class Component extends DCLogic {
  constructor(props) { super(props); this.state = { mode: 0, fixed: {} }; }
  renderVals() {
    const mi = this.state.mode, f = this.state.fixed;
    const modes = [['Av', 'Vi är hemma'], ['Natt', 'Dörrar och fönster'], ['Borta', 'Hela huset']];
    const items = [
      { id: 'w', text: f.w ? 'Sovrumsfönstret är stängt' : 'Sovrumsfönstret står på glänt', action: 'Påminn mig', ok: !!f.w },
      { id: 'd', text: f.d ? 'Altandörren är låst' : 'Altandörren är olåst', action: 'Lås', ok: !!f.d },
      { id: 'o', text: 'Spisen och ugnen är av', ok: true }
    ];
    const open = items.filter((x) => !x.ok).length;
    return {
      modes: modes.map((m, i) => ({ label: m[0], hint: m[1],
        bg: i === mi ? '#F3EFE6' : 'transparent', ink: i === mi ? '#1C1B19' : '#F3EFE6',
        sub: i === mi ? '#4A4743' : '#A39E93', border: i === mi ? '#F3EFE6' : '#3D3B37',
        pick: () => this.setState({ mode: i }) })),
      checkTitle: open === 0 ? 'Allt är stängt och låst. Ni kan larma.' : (open === 1 ? 'En sak att se över innan ni larmar.' : 'Två saker att se över innan ni larmar.'),
      checks: items.map((x) => ({ text: x.text, action: x.action || '', hasFix: !x.ok, dot: x.ok ? '#8FD1A8' : '#E8946A',
        fix: () => this.setState({ fixed: { ...f, [x.id]: true } }) })),
      groups: [
        { label: 'Ytterdörr', value: 'Låst · av Erik 07:02', tone: '#F3EFE6' },
        { label: 'Altandörr', value: f.d ? 'Låst' : 'Stängd, olåst', tone: f.d ? '#F3EFE6' : '#E8946A' },
        { label: 'Fönster', value: f.w ? 'Alla 11 stängda' : '10 stängda · sovrum på glänt', tone: f.w ? '#F3EFE6' : '#E8946A' },
        { label: 'Rörelse', value: 'Köket just nu', tone: '#F3EFE6' },
        { label: 'Rök och kolmonoxid', value: 'Alla fungerar · ett batteri lågt', tone: '#F3EFE6' },
        { label: 'Vattenläckage', value: 'Torrt', tone: '#F3EFE6' },
        { label: 'Dörrklocka', value: 'Ingen vid dörren', tone: '#F3EFE6' }
      ]
    };
  }
}'''
page('Trygghet.dc.html','Claude Home – Trygghet',try_body,try_script)

# ---------------- DAGBOKEN ----------------
dag_body=f'''  <div style="flex-grow: 1; display: flex; gap: 48px; min-height: 0">
    <main style="flex-grow: 1; display: flex; flex-direction: column; gap: 4px; min-width: 0">
      <h1 style="margin: 0 0 12px; font-size: 32px; font-weight: 500">I dag</h1>
      <sc-for list="{{{{entries}}}}" as="e" hint-placeholder-count="5">
        <div style="min-height: 64px; display: flex; gap: 22px; align-items: center; border-top: 1px solid #34322F; padding: 8px 0">
          <span style="width: 56px; flex-shrink: 0; font-size: 16px; color: #A39E93; font-variant-numeric: tabular-nums">{{{{e.t}}}}</span>
          <span style="flex-grow: 1; display: flex; flex-direction: column; gap: 3px"><span style="font-size: 18px; line-height: 1.4">{{{{e.text}}}}</span><span style="font-size: 15px; color: #A39E93">{{{{e.who}}}}</span></span>
          <sc-if value="{{{{e.canUndo}}}}" hint-placeholder-val="{{{{ false }}}}"><button style="{BTN2}">Ångra</button></sc-if>
        </div>
      </sc-for>
    </main>

    <aside style="width: 380px; flex-shrink: 0; display: flex; flex-direction: column; gap: 24px">
      <section style="{TILE}; gap: 14px">
        <div style="display: flex; align-items: center; gap: 10px">{SP(20)}<span style="{LABEL}">Claude har märkt</span></div>
        <p style="margin: 0; {SERIF}; font-size: 21px; line-height: 1.45">{{{{lesson.text}}}}</p>
        <div style="display: flex; gap: 10px">
          <button onClick="{{{{next}}}}" style="{BTN1}">{{{{lesson.yes}}}}</button>
          <button onClick="{{{{next}}}}" style="{BTN2}">Nej tack</button>
        </div>
      </section>
      <section style="display: flex; flex-direction: column">
        <span style="{LABEL}; margin-bottom: 8px">Claude gör själv</span>
        <sc-for list="{{{{perms}}}}" as="p" hint-placeholder-count="4">
          <button onClick="{{{{p.toggle}}}}" style="min-height: 58px; padding: 0; border: none; border-top: 1px solid #34322F; background: transparent; display: flex; justify-content: space-between; align-items: center; gap: 12px; text-align: left; font-size: 17px; color: #F3EFE6; cursor: pointer">
            <span>{{{{p.name}}}}</span>
            <span style="width: 50px; height: 30px; flex-shrink: 0; border-radius: 15px; background: {{{{p.track}}}}; display: flex; align-items: center; padding: 3px; box-sizing: border-box; justify-content: {{{{p.align}}}}"><span style="width: 24px; height: 24px; border-radius: 12px; background: #F3EFE6"></span></span>
          </button>
        </sc-for>
        <span style="font-size: 15px; color: #A39E93; margin-top: 10px">Allt annat frågar Claude om först.</span>
      </section>
    </aside>
  </div>'''
dag_script='''class Component extends DCLogic {
  constructor(props) { super(props); this.state = { lesson: 0, on: { 0: true, 1: true } }; }
  renderVals() {
    const lessons = [
      { text: 'Tvätten blir ofta liggande i maskinen. Ska jag säga till i rummet där ni är när den är klar?', yes: 'Ja, säg till' },
      { text: 'Ni släcker i vardagsrummet runt 23 nästan varje kväll. Ska jag göra det om ingen är kvar där?', yes: 'Ja, gör det' },
      { text: 'Inget nytt just nu. Jag säger till när jag ser ett mönster.', yes: 'Okej' }
    ];
    const li = Math.min(this.state.lesson, lessons.length - 1);
    const perms = ['Köra maskiner när elen är billig', 'Ladda varmvatten nattetid', 'Ändra värmekurvan', 'Slå på elelementet'];
    return {
      entries: [
        { t: '02:00', text: 'Diskmaskinen startade.', who: 'Claude · billigaste timmen', canUndo: false },
        { t: '06:15', text: 'Gryningsljuset tändes i sovrummet.', who: 'Väckningen', canUndo: false },
        { t: '06:50', text: 'Värmekurvan sänktes från 39 till 37.', who: 'Erik, på värmepumpen', canUndo: true },
        { t: '07:02', text: 'Ytterdörren låstes upp och låstes igen.', who: 'Erik, med telefonen', canUndo: false },
        { t: '07:16', text: 'Sovrummet och källaren mätte 16°. Förslag: kurva 39 i tre dygn.', who: 'Claude · väntar på svar', canUndo: false }
      ],
      lesson: lessons[li], next: () => this.setState({ lesson: li + 1 }),
      perms: perms.map((name, i) => { const on = !!this.state.on[i];
        return { name, track: on ? '#C6613F' : '#3D3B37', align: on ? 'flex-end' : 'flex-start',
          toggle: () => this.setState({ on: { ...this.state.on, [i]: !on } }) }; })
    };
  }
}'''
page('Dagbok.dc.html','Claude Home – Dagboken',dag_body,dag_script)

# ---------------- ENHETER ----------------
enh_body=f'''  <div style="flex-grow: 1; display: flex; gap: 28px; min-height: 0">
    <main style="flex-grow: 1; display: flex; flex-direction: column; gap: 14px; min-width: 0">
      <section aria-label="Husets hälsa" style="{TILE}; gap: 2px; border: 1px solid #4A3A32">
        <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 6px">{SP(20)}<span style="{SERIF}; font-size: 21px">Två saker behöver dig. Resten fungerar.</span></div>
        <div style="{ROW}"><span>Rökdetektorn i hallen har lite batteri</span><button style="{BTN2}">Lägg på listan</button></div>
        <div style="{ROW}"><span>Fönstersensorn i källaren svarar inte</span><button style="{BTN2}">Visa hur</button></div>
      </section>
      <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px">
        <sc-for list="{{{{cats}}}}" as="c" hint-placeholder-count="12">
          <div style="min-height: 64px; padding: 0 16px; border-radius: 14px; background: #252422; display: flex; flex-direction: column; justify-content: center; gap: 2px">
            <span style="font-size: 17px">{{{{c.name}}}}</span>
            <span style="font-size: 15px; color: #A39E93">{{{{c.state}}}}</span>
          </div>
        </sc-for>
      </div>
      <button style="min-height: 60px; border-radius: 16px; border: 1px dashed #5A5752; background: transparent; color: #F3EFE6; font-size: 17px; display: flex; align-items: center; justify-content: center; gap: 10px; cursor: pointer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#D97757" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Lägg till enhet – säg vad det är, eller håll upp förpackningen</button>
    </main>

    <aside style="width: 360px; flex-shrink: 0; display: flex; flex-direction: column; gap: 22px">
      <section style="display: flex; flex-direction: column">
        <span style="{LABEL}; margin-bottom: 8px">Integritet</span>
        <sc-for list="{{{{privacy}}}}" as="p" hint-placeholder-count="4">
          <div style="min-height: 52px; display: flex; align-items: center; gap: 12px; border-top: 1px solid #34322F; font-size: 16px">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8FD1A8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink: 0"><path d="M5 12l5 5 9-10"/></svg>{{{{p.text}}}}
          </div>
        </sc-for>
      </section>
      <section style="display: flex; flex-direction: column; gap: 8px">
        <span style="{LABEL}">Familjen</span>
        <span style="font-size: 16px; line-height: 1.5">Vuxna och barn har egna profiler. Barn får enklare svar och kan inte låsa upp, larma av eller ändra värmen.</span>
      </section>
      <section style="display: flex; flex-direction: column; gap: 8px">
        <span style="{LABEL}">Anslutning</span>
        <span style="font-size: 16px; line-height: 1.5">Matter, Thread, Zigbee, wifi och Bluetooth är inbyggt. Fungerar med Google Home, Apple Hem och Alexa.</span>
      </section>
    </aside>
  </div>'''
enh_script='''class Component extends DCLogic {
  renderVals() {
    const cats = [
      ['Ljus', '14 lampor'], ['Lås', '2 dörrar'], ['Dörrar och fönster', '13 sensorer'],
      ['Larm', 'Siren och knappsats'], ['Rörelse', '5 sensorer'], ['Rök och kolmonoxid', '4 larm'],
      ['Vattenläckage', '2 sensorer'], ['Klimat', 'Bergvärme, 6 givare'], ['Musik och tv', '3 högtalare, 1 tv'],
      ['Vitvaror', 'Tvätt, tork, disk'], ['Energi', 'Elmätare, spotpris'], ['Dörrklocka', 'Entrén']
    ];
    return {
      cats: cats.map((c) => ({ name: c[0], state: c[1] })),
      privacy: [
        { text: 'Huset fungerar utan internet' },
        { text: 'Ljud sparas aldrig' },
        { text: 'Ingen kamera i hubben' },
        { text: 'Ingen reklam, ingen dataförsäljning' }
      ]
    };
  }
}'''
page('Enheter.dc.html','Claude Home – Enheter och husets hälsa',enh_body,enh_script)

# ---------------- VÄRME ----------------
var_body=f"""  <div style="flex-grow: 1; display: flex; gap: 28px; min-height: 0">
    <main style="flex-grow: 1; display: flex; flex-direction: column; gap: 14px; min-width: 0">
      <section aria-label="Claudes plan för i dag" style="{TILE}; gap: 14px">
        <div style="display: flex; gap: 14px; align-items: flex-start">
          {SP(24)}
          <p style="margin: 0; {SERIF}; font-size: 22px; line-height: 1.42">{{{{plan.text}}}}</p>
        </div>
        <div style="display: flex; gap: 10px; padding-left: 38px">
          <button onClick="{{{{approve}}}}" style="{BTN1}">{{{{approveLabel}}}}</button>
          <a href="Dagbok.dc.html" style="{BTN2}; display: flex; align-items: center">Hur räknar du?</a>
        </div>
      </section>

      <section aria-label="Elpris och värmeplan i dag" style="{TILE}; gap: 8px">
        <div style="display: flex; justify-content: space-between; align-items: baseline">
          <span style="{LABEL}">Elpris i dag, öre/kWh</span>
          <span style="font-size: 15px; color: #C9C4B8">Nu {{{{nowPrice}}}} öre · dyrast 18–19</span>
        </div>
        <div style="height: 130px; display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 4px; align-items: end; margin-top: 6px">
          <sc-for list="{{{{bars}}}}" as="b" hint-placeholder-count="24">
            <div style="height: {{{{b.h}}}}px; border-radius: 4px 4px 0 0; background: {{{{b.color}}}}; outline: {{{{b.ring}}}}; outline-offset: 2px"></div>
          </sc-for>
        </div>
        <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); font-size: 14px; color: #A39E93"><span>00</span><span>06</span><span>12</span><span>18</span></div>
        <div role="img" aria-label="{{{{planAria}}}}" style="display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 4px; margin-top: 4px">
          <sc-for list="{{{{cells}}}}" as="c" hint-placeholder-count="24">
            <div style="height: 22px; border-radius: 4px; background: {{{{c.color}}}}"></div>
          </sc-for>
        </div>
        <div style="display: flex; gap: 20px; flex-wrap: wrap; font-size: 15px; color: #C9C4B8; margin-top: 4px">
          <span style="display: flex; align-items: center; gap: 8px"><span style="width: 14px; height: 14px; border-radius: 3px; background: #D97757"></span>Förvärmer</span>
          <span style="display: flex; align-items: center; gap: 8px"><span style="width: 14px; height: 14px; border-radius: 3px; background: #7E9CC4"></span>Sparar</span>
          <span style="display: flex; align-items: center; gap: 8px"><span style="width: 14px; height: 14px; border-radius: 3px; background: #E8D9B0"></span>Varmvatten</span>
          <span style="display: flex; align-items: center; gap: 8px"><span style="width: 14px; height: 14px; border-radius: 3px; background: #4A4743"></span>Vanlig drift</span>
          <span style="margin-left: auto">Vardagsrum lägst {{{{plan.low}}}}</span>
        </div>
      </section>

      <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px">
        <div style="{TILE}; padding: 16px 20px; gap: 2px"><span style="{LABEL}">Kostnad i dag</span><span style="font-size: 28px; font-weight: 300">{{{{plan.cost}}}} kr</span></div>
        <div style="{TILE}; padding: 16px 20px; gap: 2px"><span style="{LABEL}">Utan smart styrning</span><span style="font-size: 28px; font-weight: 300; color: #C9C4B8">64 kr</span></div>
        <div style="{TILE}; padding: 16px 20px; gap: 2px"><span style="{LABEL}">Sparat i december</span><span style="font-size: 28px; font-weight: 300; color: #8FD1A8">186 kr</span></div>
      </div>
    </main>

    <aside style="width: 380px; flex-shrink: 0; display: flex; flex-direction: column; gap: 18px">
      <section style="display: flex; flex-direction: column; gap: 8px">
        <span style="{LABEL}; margin-bottom: 2px">Hur mycket får det svalna?</span>
        <sc-for list="{{{{modes}}}}" as="m" hint-placeholder-count="3">
          <button onClick="{{{{m.pick}}}}" style="min-height: 64px; padding: 0 18px; border-radius: 16px; border: 1px solid {{{{m.border}}}}; background: {{{{m.bg}}}}; color: {{{{m.ink}}}}; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 2px; text-align: left; cursor: pointer">
            <span style="font-size: 18px; font-weight: 500">{{{{m.label}}}}</span>
            <span style="font-size: 15px; color: {{{{m.sub}}}}">{{{{m.hint}}}}</span>
          </button>
        </sc-for>
      </section>

      <section style="display: flex; flex-direction: column">
        <span style="{LABEL}; margin-bottom: 8px">Rum och gränser</span>
        <sc-for list="{{{{rooms}}}}" as="r" hint-placeholder-count="4">
          <div style="min-height: 60px; display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: 1px solid #34322F">
            <span style="display: flex; flex-direction: column; gap: 2px"><span style="font-size: 17px">{{{{r.name}}}}</span><span style="font-size: 15px; color: #A39E93">{{{{r.rule}}}}</span></span>
            <span style="font-size: 22px; font-weight: 300; color: {{{{r.tone}}}}">{{{{r.now}}}}</span>
          </div>
        </sc-for>
      </section>

      <div style="flex-grow: 1"></div>
      <div style="display: flex; gap: 12px; align-items: flex-start; border-top: 1px solid #34322F; padding-top: 14px">
        {SP(18)}
        <span style="{SERIF}; font-size: 18px; line-height: 1.45">I morgon 08–12 är hantverkaren här. Då håller jag vardagsrummet på 21° oavsett pris.</span>
      </div>
    </aside>
  </div>"""
var_script="""class Component extends DCLogic {
  constructor(props) { super(props); this.state = { mode: 1, ok: false }; }
  renderVals() {
    const prices = [42, 38, 35, 34, 36, 52, 118, 186, 174, 132, 108, 96, 90, 88, 94, 120, 210, 318, 342, 296, 184, 122, 86, 64];
    const now = 11, max = 342;
    const plans = [
      { label: 'Komfort', hint: 'Aldrig svalare än inställt', code: 'nnvvvnnnnnnnnnnpppnnnnnnn'.slice(0, 24), low: '21,0°', cost: 58,
        text: 'Jag håller 21° hela dagen och flyttar bara varmvattnet till natten, då elen är billigast. Det sparar ungefär 6 kr i dag.' },
      { label: 'Balans', hint: 'Högst 1° svalare, högst 3 timmar', code: 'nnvvvpnssnnnnppppsssnnnn', low: '20,0° kl 19', cost: 49,
        text: 'Elen kostar över 3 kr/kWh i kväll 17–20. Jag värmer upp huset i eftermiddag och låter det svalna till 20° under toppen. Barnens rum hålls på 20° hela tiden.' },
      { label: 'Sparsam', hint: 'Högst 2° svalare, högst 4 timmar', code: 'nnvvvpsssnnnnppppssssnnn', low: '19,0° kl 20', cost: 44,
        text: 'Elen är dyr i kväll. Jag värmer upp i eftermiddag och låter vardagsrummet gå ner till 19° mellan 17 och 21. Barnens rum och sovrummen påverkas inte.' }
    ];
    const col = { n: '#4A4743', p: '#D97757', s: '#7E9CC4', v: '#E8D9B0' };
    const name = { n: 'vanlig drift', p: 'förvärmer', s: 'sparar', v: 'varmvatten' };
    const mi = this.state.mode, pl = plans[mi], ok = this.state.ok;
    const code = pl.code.padEnd(24, 'n');
    const segs = [];
    for (let h = 0; h < 24; h++) { const c = code[h]; if (!segs.length || segs[segs.length - 1].c !== c) segs.push({ c, from: h, to: h + 1 }); else segs[segs.length - 1].to = h + 1; }
    return {
      nowPrice: prices[now],
      bars: prices.map((p, h) => ({ h: Math.max(4, Math.round(p / max * 130)),
        color: p >= 200 ? '#E8946A' : (p < 80 ? '#7FA08A' : '#6E6A62'),
        ring: h === now ? '2px solid #F3EFE6' : 'none' })),
      cells: code.split('').map((c) => ({ color: col[c] })),
      planAria: 'Värmeplan: ' + segs.map((s) => s.from + '–' + s.to + ' ' + name[s.c]).join(', '),
      plan: { text: pl.text, low: pl.low, cost: pl.cost },
      approveLabel: ok ? 'Planen gäller i dag' : 'Kör den här planen',
      approve: () => this.setState({ ok: true }),
      modes: plans.map((m, i) => ({ label: m.label, hint: m.hint,
        bg: i === mi ? '#F3EFE6' : 'transparent', ink: i === mi ? '#1C1B19' : '#F3EFE6',
        sub: i === mi ? '#4A4743' : '#A39E93', border: i === mi ? '#F3EFE6' : '#3D3B37',
        pick: () => this.setState({ mode: i, ok: false }) })),
      rooms: [
        { name: 'Kök och vardagsrum', rule: mi === 0 ? 'Mål 21°' : (mi === 1 ? 'Mål 21°, lägst 20°' : 'Mål 21°, lägst 19°'), now: '21°', tone: '#F3EFE6' },
        { name: 'Sovrum', rule: 'Mål 19° på natten', now: '18°', tone: '#E8946A' },
        { name: 'Barnens rum', rule: 'Aldrig under 20°', now: '20°', tone: '#F3EFE6' },
        { name: 'Källare', rule: 'Elelement bara billiga timmar', now: '17°', tone: '#E8946A' }
      ]
    };
  }
}"""
page('Varme.dc.html','Claude Home – Värme och elpris',var_body,var_script)
print('ok')
