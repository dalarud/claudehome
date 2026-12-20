import { svg } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';

/** Claudes tecken. Visas alltid där Claude talar. */
export const spark = (size = 20, color = '#D97757') => svg`
  <svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke=${color} stroke-width="2.2"
    stroke-linecap="round" aria-hidden="true" style="flex-shrink:0">
    <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/>
  </svg>`;

export const sliders = svg`
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" aria-hidden="true">
    <path d="M4 6h10M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>
  </svg>`;

export const moon = svg`
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>`;

export const mapPin = svg`
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/></svg>`;

export const note = svg`
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>`;

export const back = svg`
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>`;

export const check = svg`
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8FD1A8" stroke-width="2.4"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0"><path d="M5 12l5 5 9-10"/></svg>`;

export const plus = svg`
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#D97757" stroke-width="2.2"
    stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;

/** Symbol för varje sorts enhet. Tunna linjer i textfärgen, som resten av panelen. */
const KIND_PATHS: Record<string, string> = {
  tvatt: '<rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="12" cy="13" r="4.5"/><path d="M7 6.5h2M15.5 6.5h1"/>',
  tork: '<rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="12" cy="13" r="4.5"/><path d="M10 12.2c.7-.6 1.3.6 2 0s1.3-.6 2 0M10 14.4c.7-.6 1.3.6 2 0s1.3-.6 2 0M7 6.5h2"/>',
  disk: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M4 8h16M8 5.5h2M9 12v5M12 12v5M15 12v5"/>',
  dammsugare: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.2"/><path d="M6.5 8.2A7 7 0 0 1 12 5.5"/>',
  grasklippare: '<path d="M4 16.5c0-4 3.6-7 8-7s8 3 8 7z"/><circle cx="8" cy="18.5" r="1.6"/><circle cx="16" cy="18.5" r="1.6"/><path d="M12 9.5V6M3 21l1-2.5M21 21l-1-2.5"/>',
  hogtalare: '<rect x="6" y="3" width="12" height="18" rx="4"/><circle cx="12" cy="14" r="3.2"/><circle cx="12" cy="7.5" r="1"/>',
  tv: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  laddare: '<rect x="5" y="3" width="11" height="16" rx="2.5"/><path d="M11 7l-2.5 4h3L9 15"/><path d="M16 12h2a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-1"/>',
  bil: '<path d="M4 16.5V12l2-5h12l2 5v4.5"/><path d="M4 12h16"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/><path d="M9.3 16.5h5.4"/>',
  spelkonsol: '<path d="M7.5 8h9a4.5 4.5 0 0 1 4.4 5.5l-.8 3.6a2.2 2.2 0 0 1-3.8 1L14.4 16H9.6l-1.9 2.1a2.2 2.2 0 0 1-3.8-1l-.8-3.6A4.5 4.5 0 0 1 7.5 8z"/><path d="M8 11v3M6.5 12.5h3M15.5 11.6h.01M17.5 13.4h.01"/>',
  person: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.6-3.6 3.4-5.6 7-5.6s6.4 2 7 5.6"/>',
  karta: '<path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6z"/><path d="M9 4v14M15 6v14"/>',
  lampa: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  uttag: '<rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="12" cy="12" r="4.5"/><path d="M10.4 12h.01M13.6 12h.01"/>',
  annat: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  foremal: '<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>',
  hus: '<path d="M3 11 12 4l9 7"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-5h4v5"/>',
  penna: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
};

export function kindIcon(kind: string, size = 24) {
  const d = KIND_PATHS[kind] ?? KIND_PATHS.annat;
  // Banorna är fasta strängar här i filen, aldrig data från användaren.
  return svg`<svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0">${unsafeSVG(d)}</svg>`;
}

/** Samma symbol som ren SVG-sträng, för kartans markörer (Leaflet tar HTML). */
export function kindIconString(kind: string, size = 24, color = 'currentColor'): string {
  const d = KIND_PATHS[kind] ?? KIND_PATHS.annat;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}
