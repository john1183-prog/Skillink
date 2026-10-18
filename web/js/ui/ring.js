import { fromHTML } from '../core/dom.js';

const R = 34;
const C = 2 * Math.PI * R;

// Readiness ring as plain SVG. Pass null for "not measured yet".
export function ring(value) {
  const has = Number.isFinite(value);
  const pct = has ? Math.max(0, Math.min(100, Math.round(value))) : 0;
  const dash = ((pct / 100) * C).toFixed(1);
  const label = has ? `Readiness ${pct} percent` : 'Readiness not measured yet';
  return fromHTML(`<svg class="ring" viewBox="0 0 80 80" role="img" aria-label="${label}">
    <circle cx="40" cy="40" r="${R}" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="7"/>
    ${pct > 0 ? `<circle cx="40" cy="40" r="${R}" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-dasharray="${dash} ${C.toFixed(1)}" transform="rotate(-90 40 40)"/>` : ''}
    <text x="40" y="47" text-anchor="middle" font-size="22" font-family="var(--font-paper)" fill="currentColor">${has ? pct : '–'}</text>
  </svg>`);
}
