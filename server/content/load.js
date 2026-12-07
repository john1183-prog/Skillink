// Loads and validates the content files once. A bad file stops the server from starting, never half-loads.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateContent } from './schema.js';

const dir = fileURLToPath(new URL('../../content/', import.meta.url));
let cached = null;
export function loadContent() {
  if (!cached) {
    const read = (f) => JSON.parse(readFileSync(dir + f, 'utf8'));
    cached = validateContent({ skills: read('skills.json'), careers: read('careers.json'), compass: read('compass.json') });
  }
  return cached;
}
export const seedPath = (name) => dir + 'seed/' + name;
