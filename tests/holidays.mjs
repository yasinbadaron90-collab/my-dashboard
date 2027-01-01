// A public holiday on a Sunday moves to the Monday (SA Public Holidays Act).
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../carpool.js', import.meta.url), 'utf8');
const H = new Function('return ' + src.match(/const SA_HOLIDAYS = (\{[\s\S]*?\n\});/)[1])();
const bad = Object.keys(H).filter(d => {
  const x = new Date(d + 'T12:00:00Z');
  if (x.getUTCDay() !== 0) return false;
  x.setUTCDate(x.getUTCDate() + 1);
  return !H[x.toISOString().slice(0, 10)];
});
if (bad.length) { console.log('❌ no Monday holiday after Sunday', bad.join(', ')); process.exit(1); }
console.log('✅ holiday checks passed');
