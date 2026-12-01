import { describe, it, expect } from 'vitest';
import rawChecks from '../data/reference/sample-checks.json';
import { getElement } from '../src/index.js';

interface Check {
  symbol: string; // "Fe"
  field: string; // "meltingPoint" или путь вроде "ionizationEnergies.0"
  value: number | null; // что ты прочитал в справочнике (null = "значения нет")
  tolerance: number; // допустимая разница, в единицах пакета
  source: string; // где именно прочитал: источник, издание, таблица
}

// приведение типа нужно, потому что пустой [] TypeScript считает never[]
const checks = rawChecks as Check[];

const pick = (obj: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);

describe('hand-verified reference values', () => {
  it('every check names a real source', () => {
    for (const c of checks) {
      expect(c.source.trim().length, `${c.symbol}.${c.field}`).toBeGreaterThan(5);
      expect(c.source.startsWith('<'), `${c.symbol}.${c.field}`).toBe(false);
    }
  });

  for (const { symbol, field, value, tolerance } of checks) {
    it(`${symbol} ${field} ≈ ${String(value)}`, () => {
      const el = getElement(symbol);
      expect(el, `unknown element ${symbol}`).toBeDefined();
      const actual = pick(el, field);

      if (value === null) {
        expect(actual).toBeNull();
        return;
      }
      expect(typeof actual).toBe('number');
      expect(Math.abs((actual as number) - value)).toBeLessThanOrEqual(tolerance);
    });
  }
});
