import { describe, it, expect } from 'vitest';
import { getElement } from '../src/index.js';
import { parseNist, expand } from './helpers/nist.js';

const EV_TO_KJ_MOL = 96.48533212;
const rows = parseNist();
const canon = (c: string) => [...expand(c)].sort(([a], [b]) => a.localeCompare(b));

it('parsed every row of the NIST table (Z = 1..108)', () => {
  expect(rows).toHaveLength(108);
});

describe('first ionization energy vs NIST SRD 111', () => {
  it.each(rows)('Z=$z $name', ({ z, ie }) => {
    const first = getElement(z)?.ionizationEnergies[0];
    if (first === undefined) return; // пусто допустимо
    expect(Math.abs(first.value - ie * EV_TO_KJ_MOL)).toBeLessThan(1.0);
  });
});

describe('ground-state configuration vs NIST SRD 111', () => {
  it.each(rows)('Z=$z $name', ({ z, config }) => {
    const ours = getElement(z)?.electronConfiguration;
    expect(ours).toBeDefined();
    if (ours === undefined) return; // unreachable: toBeDefined() above already throws
    expect(canon(ours)).toEqual(canon(config));
  });
});
