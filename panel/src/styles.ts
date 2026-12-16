import { css } from 'lit';

// Designsystemet (docs/05-designsystem.md) som CSS-variabler och gemensamma klasser.
export const tokens = css`
  :host {
    --bg: var(--theme-bg, #1c1b19);
    --surface: var(--theme-surface, #252422);
    --surface2: var(--theme-surface2, #2e2d2a);
    --line: var(--theme-line, #3d3b37);
    --divider: var(--theme-divider, #34322f);
    --text: #f3efe6;
    --text2: #c9c4b8;
    --text3: #a39e93;
    --accent: var(--theme-accent, #d97757);
    --accent-text: var(--theme-accent-text, #e8946a);
    --accent-deep: #c6613f;
    --ok: #8fd1a8;
    --savings: #7e9cc4;
    --cheap: #7fa08a;
    --normal: #6e6a62;
    --hotwater: #e8d9b0;
    --plain: #4a4743;
    --serif: 'Source Serif 4', Georgia, serif;
    --sans: Inter, system-ui, sans-serif;
    font-family: var(--sans);
    color: var(--text);
  }
`;

export const shared = css`
  * { box-sizing: border-box; }
  a { color: var(--text); text-decoration: none; }
  button { font-family: inherit; -webkit-tap-highlight-color: transparent; }
  button:active { transform: scale(0.985); }
  h1 { margin: 0; font-weight: 500; }
  p { margin: 0; }

  .screen {
    width: 1280px; height: 800px; background: var(--bg); color: var(--text);
    padding: 28px 48px 32px 56px; display: flex; flex-direction: column; gap: 24px;
  }
  .body { flex-grow: 1; min-height: 0; }
  .tile { background: var(--surface); border-radius: 22px; padding: 20px 22px; display: flex; flex-direction: column; }
  .label { font-size: 15px; font-weight: 500; color: var(--text3); }
  .muted { font-size: 15px; color: var(--text3); }
  .serif { font-family: var(--serif); font-weight: 400; }
  .row {
    min-height: 52px; display: flex; align-items: center; justify-content: space-between; gap: 12px;
    border-top: 1px solid var(--divider); font-size: 17px;
  }
  .warm { color: var(--accent-text); }
  .soft { color: var(--text2); }
  .grow { flex-grow: 1; }
  .tabnum { font-variant-numeric: tabular-nums; }

  /* Symbol i en rund platta; .on = igång. */
  .ico {
    width: 44px; height: 44px; border-radius: 22px; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center;
    background: var(--surface2); color: var(--text2);
  }
  .ico.on { background: rgba(143, 209, 168, 0.16); color: var(--ok); box-shadow: 0 0 0 1px rgba(143, 209, 168, 0.35); }
  .ico.warn { background: rgba(232, 148, 106, 0.14); color: var(--accent-text); }
  /* Mätare: tunn stapel med etikett. */
  .meter { display: flex; flex-direction: column; gap: 5px; }
  .meter .bar { height: 8px; border-radius: 4px; background: var(--surface2); overflow: hidden; }
  .meter .bar i { display: block; height: 100%; border-radius: 4px; background: var(--ok); }
  .meter .lbl { font-size: 15px; color: var(--text2); font-variant-numeric: tabular-nums; }

  .btn1, .btn2 {
    min-height: 52px; padding: 0 22px; border-radius: 14px; font-size: 16px; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; white-space: nowrap;
  }
  .btn1 { border: none; background: var(--text); color: var(--bg); font-weight: 500; }
  .btn2 { padding: 0 20px; border: 1px solid var(--line); background: transparent; color: var(--text); }
  .btn2:disabled, .btn1:disabled { opacity: 0.5; cursor: default; }

  /* Valbar knapp (lägen, ljusnivåer). Vald = ljus yta. */
  .choice {
    border-radius: 16px; border: 1px solid var(--line); background: transparent; color: var(--text);
    cursor: pointer; font-size: 18px;
  }
  .choice[aria-pressed='true'] { background: var(--text); color: var(--bg); border-color: var(--text); }
  .choice[aria-pressed='true'] .sub { color: var(--plain); }
  .choice .sub { color: var(--text3); }

  .claude-line { display: flex; gap: 14px; align-items: flex-start; }
  .claude-line .serif { line-height: 1.45; }
`;
