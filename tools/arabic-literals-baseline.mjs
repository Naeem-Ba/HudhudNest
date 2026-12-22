// Rewrites tools/arabic-literals-baseline.json from the current tree. Only run after REMOVING Arabic literals.
import fs from 'node:fs';
import { BASELINE_FILE, arabicLiteralCounts } from './lib/arabic-literals.mjs';
const now = Object.fromEntries(Object.entries(arabicLiteralCounts()).sort());
fs.writeFileSync(BASELINE_FILE, JSON.stringify(now, null, 2) + '\n');
console.log(`baseline: ${Object.keys(now).length} files, ${Object.values(now).reduce((a, b) => a + b, 0)} Arabic words`);
