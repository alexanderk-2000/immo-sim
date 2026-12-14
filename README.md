# Immobilien-Investitions-Simulator

Simulator für vermietete Eigentumswohnungen und Mehrfamilienhäuser in Deutschland: deterministischer Basisfall,
Monte-Carlo-Simulation, Spielmodus und Kaufpreis-Solver.

> Keine Steuer- oder Anlageberatung.

## Struktur

- `packages/engine` – reine TypeScript-Rechenengine (zod-Schemas, Steuer-/Mietrechts-Config, Simulation)
- `apps/web` – Next.js-App (App Router, Tailwind, ECharts)

## Start

```bash
pnpm install
pnpm test
pnpm dev
```

Projektleitfaden und Phasenplan: [CLAUDE.md](./CLAUDE.md).
