import Link from 'next/link';
import type { OutcomeIssue } from './use-outcome';

export function InvalidScenario({ name, issues }: { name?: string; issues: OutcomeIssue[] }) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900"
    >
      <p className="font-semibold">
        {name ? `Szenario „${name}“ ` : 'Das Szenario '}ist ungültig und kann nicht berechnet
        werden.
      </p>
      <ul className="mt-2 list-disc space-y-0.5 pl-5">
        {issues.map((i, k) => (
          <li key={k}>
            <code className="text-xs">{i.path}</code>: {i.message}
          </li>
        ))}
      </ul>
      <Link href="/eingabe" className="mt-3 inline-block font-medium text-sky-800 underline">
        Zur Eingabe und Fehler beheben
      </Link>
    </div>
  );
}
