import { it } from 'vitest';
import { berlinEtw2Zi, parseScenario, runMonteCarlo, summarizeMonteCarlo } from '../../src/index';
it('mc', () => {
  const s = parseScenario(berlinEtw2Zi);
  for (let r = 0; r < 3; r++) {
    let t0 = performance.now();
    const res = runMonteCarlo(s, { paths: 10000 });
    const t1 = performance.now();
    const sum = summarizeMonteCarlo(res, s, { buffer: 10000 });
    console.log('run10k', (t1 - t0).toFixed(0), 'summary', (performance.now() - t1).toFixed(0));
    if (r === 2) console.log(JSON.stringify({ prop: [sum.terminal.property.p10, sum.terminal.property.p50, sum.terminal.property.p90], etf: [sum.terminal.etf.p10, sum.terminal.etf.p50, sum.terminal.etf.p90], pTop: sum.pTopUp, pTopBuf: sum.pTopUpBuffer, beats: sum.pPropertyBeatsEtf, irr: sum.irr.p50, dscr: sum.pDscrBelow1.slice(0,16), tornado: sum.tornado.map(t=>[t.label, Math.round(t.low), Math.round(t.high)]), sp: sum.spearman.map(x=>[x.name, x.rho.toFixed(2)]), short: sum.maxShortfall.p90 }));
  }
});
