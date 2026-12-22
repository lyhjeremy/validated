/** Writes the checked data the app bundles. The publishing rule runs in the app, so aging applies on the day it is read. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadData } from './load-data.ts';

const { areas, problems } = loadData('data/areas');
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
mkdirSync('app/public', { recursive: true });
writeFileSync('app/public/data.json', JSON.stringify({ areas }));
console.log(`Exported ${areas.length} areas.`);
