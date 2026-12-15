import { describe, expect, it } from 'vitest';
import { berlinEtw2Zi, dortmundMfh6We, leipzigEtw3Zi } from '../src/index';
import { parseScenario } from '../src/schema/input';
import { simulateDeterministic } from '../src/simulate';

const fixtures = { berlinEtw2Zi, leipzigEtw3Zi, dortmundMfh6We };

describe.each(Object.entries(fixtures))('fixture %s', (_name, raw) => {
  it('parses via parseScenario', () => {
    expect(() => parseScenario(raw)).not.toThrow();
  });

  it('runs the deterministic simulation with finite numbers', () => {
    const years = simulateDeterministic(parseScenario(raw));
    expect(years.length).toBeGreaterThan(0);
    const bad: string[] = [];
    const walk = (v: unknown, path: string) => {
      if (typeof v === 'number') {
        if (!Number.isFinite(v)) bad.push(path);
      } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
      else if (v && typeof v === 'object')
        for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    };
    walk(years, 'years');
    expect(bad).toEqual([]);
  });
});
