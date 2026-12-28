// Everything a study screen needs in one read: the catalogue, the chosen career, this device's answers and the roadmap.
import { loadCatalog } from './catalog.js';
import { getCareer, getLog, getOpenExam, sessionsInProgress } from './progress.js';
import { roadmap } from '../shared/roadmap.js';
import { nextStep } from '../shared/practice.js';
import { cachedBadges } from './badges.js';

export async function loadStudent(now = Date.now()) {
  const [{ catalog, source }, career] = await Promise.all([loadCatalog({ now }), getCareer()]);
  if (!catalog) return { catalog: null, source: null, career, logs: {}, rm: null, step: null };
  const logs = {};
  for (const s of catalog.skills) logs[s.id] = await getLog(s.id);
  const badges = await cachedBadges(now).catch(() => ({})); // verified skills count as verified on every screen
  const rm = career ? roadmap(catalog, career.id, logs, now, badges) : null;
  let step = null;
  if (rm) {
    // An exam still inside its window comes first; another device's exam shows up at the skill's exam gate.
    const exam = await getOpenExam(now);
    const open = (await sessionsInProgress()).find((id) => rm.skills.some((s) => s.id === id) || rm.preferred.some((s) => s.id === id));
    step = nextStep({ exam, practice: open ? { skillId: open } : null, expiring: rm.renew[0] ?? null, next: rm.next });
  }
  return { catalog, source, career, logs, badges, rm, step };
}

export const skillById = (catalog, id) => catalog.skills.find((s) => s.id === id) ?? null;
