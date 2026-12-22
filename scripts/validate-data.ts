import { loadData } from './load-data.ts';

const { areas, problems } = loadData(process.argv[2] ?? 'data/areas');
if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s) in the data.`);
  process.exit(1);
}
const count = (k: 'rates' | 'validations' | 'limits') => areas.reduce((n, a) => n + a[k].length, 0);
console.log(`Data is valid: ${areas.length} areas, ${count('rates')} rates, ${count('validations')} validations, ${count('limits')} limits.`);
