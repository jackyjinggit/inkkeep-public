# Production data boundary

`world-data.json` is the generated production-shaped dataset. It contains the 52-record baseline and uses the schema and verification rules in [`../docs/data-quality.md`](../docs/data-quality.md).

- Regenerate it with `node build_data.mjs`; do not hand-edit the generated JSON.
- Synthetic scenario data belongs under [`../scripts/fixtures/`](../scripts/fixtures/) and wraps the same `data.buildings[].items[]` shape with `state`, `signals`, and `expect`.
- The current baseline is honestly marked `pending` until the source review is completed. Do not turn fixture status into production verification evidence.
