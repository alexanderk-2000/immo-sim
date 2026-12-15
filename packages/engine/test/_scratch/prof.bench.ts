import { it } from 'vitest';
import { Session } from 'node:inspector/promises';
import { berlinEtw2Zi, parseScenario, runMonteCarlo } from '../../src/index';
it('prof', async () => {
  const s = parseScenario(berlinEtw2Zi);
  runMonteCarlo(s, { paths: 500 });
  const session = new Session(); session.connect();
  await session.post('Profiler.enable'); await session.post('Profiler.setSamplingInterval', { interval: 200 }); await session.post('Profiler.start');
  runMonteCarlo(s, { paths: 3000 });
  const { profile } = await session.post('Profiler.stop');
  const self = new Map<string, number>();
  const dt = (profile.endTime - profile.startTime) / profile.samples!.length;
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  for (const id of profile.samples!) { const n = byId.get(id)!; const k = `${n.callFrame.functionName}@${n.callFrame.url.split('/').slice(-2).join('/')}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) ?? 0) + dt / 1000); }
  const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30);
  for (const [k, v] of top) console.log(v.toFixed(1).padStart(8), k);
});
