import { svg } from 'lit';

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

export const back = svg`
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>`;

export const check = svg`
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8FD1A8" stroke-width="2.4"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0"><path d="M5 12l5 5 9-10"/></svg>`;

export const plus = svg`
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#D97757" stroke-width="2.2"
    stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;
