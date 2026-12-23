# Loadbench

A system design practice tool. Build an architecture on an infinite canvas, send
simulated traffic through it and see what breaks.

## Run

```bash
npm install
npm run dev
```

`npm run build` type-checks and writes the static site to `dist/`.

## Layout

| Path | Contents |
|---|---|
| `src/sim/` | Simulation engine and component settings (`catalog.ts`) |
| `src/ui/` | Canvas, isometric models, panels and toolbar |
| `src/coach.ts` | Advice shown in the Coach card, and the cost estimate |
| `src/challenges.ts` | Challenge goals and checks |
| `src/presets.ts` | Example designs |
| `src/library.ts` | Saved designs |

## Notes

- Designs are stored in the browser. Export the ones you want to keep.
- The simulation models request rates, not individual requests. Use it to
  compare designs, not to size real hardware.
- Cost figures are relative units, not AWS pricing.
