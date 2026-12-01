import { readFileSync } from 'node:fs';

export interface NistRow {
  z: number;
  name: string;
  config: string; // "[Ar] 3d6 4s2"
  ie: number; // эВ
  flag: 'paren' | 'bracket' | null; // NIST помечает особые значения скобками
}

const strip = (s: string): string =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function parseNist(path = 'data/raw/nist_ionization_energies.html'): NistRow[] {
  const rows: NistRow[] = [];
  for (const tr of readFileSync(path, 'utf8').split('</tr>')) {
    const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1] ?? '');
    const [zCell, nameCell, configCell, , ieCell] = cells;
    if (
      zCell === undefined ||
      nameCell === undefined ||
      configCell === undefined ||
      ieCell === undefined
    ) {
      continue;
    }

    const z = Number(strip(zCell));
    const ieText = strip(ieCell);
    const ie = Number.parseFloat(ieText.replace(/[^\d.]/g, ''));
    if (!Number.isInteger(z) || !Number.isFinite(ie)) continue;

    // 3<i>d</i><sup>10</sup>4<i>s</i>  ->  " 3d10 4s1"
    const config = configCell
      .replace(
        /(\d+)<i>([spdf])<\/i>(?:<sup>(\d+)<\/sup>)?/g,
        (_m: string, n: string, l: string, c?: string) => ` ${n}${l}${c ?? '1'}`,
      )
      .replace(/<[^>]*>|&nbsp;/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    rows.push({
      z,
      name: strip(nameCell),
      config,
      ie,
      flag: ieText.startsWith('(') ? 'paren' : ieText.startsWith('[') ? 'bracket' : null,
    });
  }
  return rows;
}

// Определения [Ne], [Cd], [Hg] и т.д. взяты из сносок NIST к этой таблице
const NE = '1s2 2s2 2p6';
const AR = `${NE} 3s2 3p6`;
const KR = `${AR} 3d10 4s2 4p6`;
const CD = `${KR} 4d10 5s2`;
const XE = `${CD} 5p6`;
const HG = `${XE} 4f14 5d10 6s2`;
const CORES: Record<string, string> = {
  He: '1s2',
  Ne: NE,
  Ar: AR,
  Kr: KR,
  Cd: CD,
  Xe: XE,
  Hg: HG,
  Rn: `${HG} 6p6`,
};

/** "[Ar] 3d6 4s2" -> Map { "1s"=>2, ..., "3d"=>6, "4s"=>2 } */
export function expand(config: string): Map<string, number> {
  const out = new Map<string, number>();

  const add = (s: string): void => {
    for (const m of s.matchAll(/(\d)([spdf])(\d*)/g)) {
      const [, n, l, c] = m;
      if (!n || !l) continue;
      const key = n + l;
      out.set(key, (out.get(key) ?? 0) + (c ? Number(c) : 1));
    }
  };

  for (const m of config.matchAll(/\[(\w+)\]|(\d[spdf]\d*)/g)) {
    const [, coreName, subshell] = m;
    if (coreName) {
      const core = CORES[coreName];
      if (!core) throw new Error(`Unknown core [${coreName}] in "${config}"`);
      add(core);
    } else if (subshell) {
      add(subshell);
    }
  }
  return out;
}
