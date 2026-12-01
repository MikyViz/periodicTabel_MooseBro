// Dev-only детектор расхождений. Данные PubChem читаем локально, в пакет их не кладём.
import { readFileSync } from 'node:fs';
import { getElements } from '../src/index.js';

const EV_TO_KJ_MOL = 96.48533212;

type El = ReturnType<typeof getElements>[number];

interface PubChemTable {
  Table: { Columns: { Column: string[] }; Row: { Cell: string[] }[] };
}

const raw = JSON.parse(
  readFileSync('data/raw/pubchem_periodic_table.json', 'utf8'),
) as PubChemTable;

const columns = raw.Table.Columns.Column;
const col = (name: string): number => {
  const i = columns.indexOf(name);
  if (i < 0) throw new Error(`Column "${name}" not found in the PubChem file`);
  return i;
};

const IDX = {
  z: col('AtomicNumber'),
  symbol: col('Symbol'),
  electronegativity: col('Electronegativity'),
  atomicRadius: col('AtomicRadius'), // у PubChem это ван-дер-ваальсов радиус
  ionizationEnergy: col('IonizationEnergy'), // эВ
  electronAffinity: col('ElectronAffinity'), // эВ
  meltingPoint: col('MeltingPoint'), // K
  boilingPoint: col('BoilingPoint'), // K
  density: col('Density'), // г/см³
};

const num = (cell: string | undefined): number | null => {
  if (cell === undefined || cell.trim() === '') return null;
  const n = Number.parseFloat(cell);
  return Number.isFinite(n) ? n : null;
};

const byZ = new Map<number, string[]>();
for (const { Cell } of raw.Table.Row) {
  const z = Number(Cell[IDX.z]);
  if (Number.isInteger(z)) byZ.set(z, Cell);
}

interface Rule {
  field: string;
  unit: string;
  ours: (e: El) => number | null;
  theirs: (cells: string[]) => number | null;
  /** допустимая абсолютная разница, считается от значения PubChem */
  tol: (theirs: number) => number;
}

const evToKj = (v: number | null): number | null => (v === null ? null : v * EV_TO_KJ_MOL);

const RULES: Rule[] = [
  {
    field: 'meltingPoint',
    unit: 'K',
    ours: (e) => e.meltingPoint,
    theirs: (c) => num(c[IDX.meltingPoint]),
    tol: (t) => Math.max(2, 0.01 * t),
  },
  {
    field: 'boilingPoint',
    unit: 'K',
    ours: (e) => e.boilingPoint,
    theirs: (c) => num(c[IDX.boilingPoint]),
    tol: (t) => Math.max(2, 0.01 * t),
  },
  {
    field: 'density',
    unit: 'g/cm3',
    ours: (e) => e.density,
    theirs: (c) => num(c[IDX.density]),
    tol: (t) => 0.02 * t,
  },
  {
    field: 'electronegativityPauling',
    unit: '',
    ours: (e) => e.electronegativityPauling,
    theirs: (c) => num(c[IDX.electronegativity]),
    tol: () => 0.05,
  },
  {
    field: 'vdwRadius',
    unit: 'pm',
    ours: (e) => e.vdwRadius,
    theirs: (c) => num(c[IDX.atomicRadius]),
    tol: () => 10, // шкалы Bondi/Alvarez/др. дают разные числа
  },
  {
    field: 'ionizationEnergy[0]',
    unit: 'kJ/mol',
    ours: (e) => e.ionizationEnergies[0]?.value ?? null,
    theirs: (c) => evToKj(num(c[IDX.ionizationEnergy])),
    tol: () => 2,
  },
  {
    // если у тебя электронное сродство хранится в эВ, убери evToKj
    field: 'electronAffinity',
    unit: 'kJ/mol',
    ours: (e) => e.electronAffinity,
    theirs: (c) => evToKj(num(c[IDX.electronAffinity])),
    tol: () => 2,
  },
];

type Status = 'ok' | 'DIFF' | 'ours-missing' | 'theirs-missing';

interface Row {
  z: number;
  symbol: string;
  field: string;
  unit: string;
  ours: number | null;
  theirs: number | null;
  status: Status;
}

const rows: Row[] = [];
for (const e of getElements()) {
  const cells = byZ.get(e.atomicNumber);
  if (!cells) {
    console.warn(`No PubChem row for Z=${String(e.atomicNumber)}`);
    continue;
  }
  if (cells[IDX.symbol] !== e.symbol) {
    console.warn(
      `Symbol mismatch at Z=${String(e.atomicNumber)}: ours ${e.symbol}, PubChem ${cells[IDX.symbol] ?? '(missing)'}`,
    );
  }
  for (const r of RULES) {
    const ours = r.ours(e);
    const theirs = r.theirs(cells);
    if (ours === null && theirs === null) continue;
    let status: Status;
    if (ours === null) status = 'ours-missing';
    else if (theirs === null) status = 'theirs-missing';
    else status = Math.abs(ours - theirs) > r.tol(theirs) ? 'DIFF' : 'ok';
    rows.push({
      z: e.atomicNumber,
      symbol: e.symbol,
      field: r.field,
      unit: r.unit,
      ours,
      theirs,
      status,
    });
  }
}

const fmt = (v: number | null): string => (v === null ? '—' : String(Number(v.toFixed(4))));
const line = (r: Row): string =>
  `${String(r.z).padStart(3)} ${r.symbol.padEnd(3)} ${r.field.padEnd(26)} ours=${fmt(r.ours).padEnd(11)} pubchem=${fmt(r.theirs).padEnd(11)} ${r.unit.padEnd(7)} ${r.status}`;

const only = new Set(process.argv.slice(2));
if (only.size > 0) {
  // режим выборки: показать ВСЕ поля для перечисленных элементов
  for (const r of rows.filter((x) => only.has(x.symbol))) console.log(line(r));
} else {
  for (const r of rows.filter((x) => x.status !== 'ok')) console.log(line(r));
  console.log('\nСводка по полям:');
  for (const rule of RULES) {
    const mine = rows.filter((x) => x.field === rule.field);
    const count = (s: Status): number => mine.filter((x) => x.status === s).length;
    console.log(
      `${rule.field.padEnd(26)} DIFF=${String(count('DIFF'))}  ours-missing=${String(count('ours-missing'))}  pubchem-missing=${String(count('theirs-missing'))}  ok=${String(count('ok'))}`,
    );
  }
}
