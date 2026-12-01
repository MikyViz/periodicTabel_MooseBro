/**
 * Applies first ionization energies from NIST SRD 111 (the Atomic Spectra
 * Database "Ground Levels and Ionization Energies for the Neutral Atoms"
 * table, data/raw/nist_ionization_energies.html) to
 * scripts/build-data/raw-elements.ts.
 *
 * For every element Z=1..108 where our current `ionizationEnergies[0].value`
 * differs from the NIST-derived value by >= 0.5 kJ/mol (or is missing
 * entirely), the first ionization energy is replaced with
 * `NIST_eV * EV_TO_KJ_MOL`, rounded to 0.1 kJ/mol. Only the first order is
 * touched; any higher-order ionization energies already present are left
 * untouched.
 *
 * NIST flags some values as interpolated/estimated ("(...)") or theoretical
 * ("[...]"); for those elements, `'ionizationEnergies'` is added to the
 * element's `estimated` array (creating the array if it does not already
 * exist) so the estimate is surfaced on the public `Element` type.
 *
 * Run via `npx tsx scripts/apply-nist-ie.ts`, then `npm run build:data`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseNist } from '../tests/helpers/nist.js';

const EV_TO_KJ_MOL = 96.48533212;
const DIFF_THRESHOLD_KJ_MOL = 0.5;

const __dirname = dirname(fileURLToPath(import.meta.url));
const RAW_ELEMENTS_PATH = resolve(__dirname, 'build-data/raw-elements.ts');

const rows = parseNist();
const byZ = new Map(rows.map((r) => [r.z, r]));

// Matches one `RAW_ELEMENTS` entry, from its opening `  {` through the
// matching top-level `  },` — every entry in raw-elements.ts is written this
// way (no nested multi-line object literals), so a lazy match is safe here.
const BLOCK_RE = / {2}\{\n {4}atomicNumber: (\d+),\n[\s\S]*?\n {2}\},\n/g;

const source = readFileSync(RAW_ELEMENTS_PATH, 'utf8');

let changeCount = 0;

const updated = source.replace(BLOCK_RE, (block, zText: string) => {
  const z = Number(zText);
  if (z > 108) return block; // NIST SRD 111 table only covers Z=1..108

  const row = byZ.get(z);
  if (!row) return block;

  const symbolMatch = /symbol: '([^']+)',/.exec(block);
  const symbol = symbolMatch?.[1] ?? `Z${String(z)}`;

  let next = block;

  const ieMatch = /ionizationEnergies: ie\(([^)]*)\),\n/.exec(next);
  if (ieMatch) {
    const args = (ieMatch[1] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const oldText = args[0];
    const ours = oldText === undefined ? undefined : Number.parseFloat(oldText);

    const nistRaw = row.ie * EV_TO_KJ_MOL;
    const diff = ours === undefined ? Number.POSITIVE_INFINITY : Math.abs(ours - nistRaw);

    if (diff >= DIFF_THRESHOLD_KJ_MOL) {
      const newValue = (Math.round(nistRaw * 10) / 10).toFixed(1);
      const newArgs = [newValue, ...args.slice(1)];
      next = next.replace(ieMatch[0], `ionizationEnergies: ie(${newArgs.join(', ')}),\n`);
      console.log(`${String(z)} ${symbol} ${oldText ?? 'none'} -> ${newValue}`);
      changeCount++;
    }
  }

  if (row.flag !== null) {
    const estimatedMatch = /estimated: \[([^\]]*)\],\n/.exec(next);
    if (estimatedMatch) {
      const fields = (estimatedMatch[1] ?? '')
        .split(',')
        .map((s) => s.trim().replace(/^'|'$/g, ''))
        .filter((s) => s.length > 0);
      if (!fields.includes('ionizationEnergies')) {
        fields.push('ionizationEnergies');
        const newList = fields.map((f) => `'${f}'`).join(', ');
        next = next.replace(estimatedMatch[0], `estimated: [${newList}],\n`);
      }
    } else {
      // No `estimated` array yet — add one as the last property, matching
      // the existing convention (see Fm/Md in raw-elements.ts).
      next = next.replace(/\n {2}\},\n$/, "\n    estimated: ['ionizationEnergies'],\n  },\n");
    }
  }

  return next;
});

if (changeCount === 0) {
  console.log('No first ionization energy values needed updating.');
}

writeFileSync(RAW_ELEMENTS_PATH, updated, 'utf8');
