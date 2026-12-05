# World/UI closeout — 2026-11-27

Base: c151895. Integrates feat/mia-pitch-deck without changing the product root into the pitch page.

## Implemented
- Existing first-visit and standalone pitch assets retained; pitch rebuilt from the latest product.
- Existing harvested building shapes, photography and pathState-driven roads retained.
- Pending/partial verification labels retained. Rejected items are excluded from 3D hall contents, building panels and the default route list.
- Persistent provenance HUD: source snapshot time, checked/partial count and declared content count; all from current data, no fabricated progress.
- Day/night scene background, fog and mastery-dependent day saturation. Existing lamps/rings stay state-driven.
- Mobile/coarse-pointer pixel ratio capped at 1.25; real-time shadows disabled on these devices.
- Glass cover, actual glass opacity and orbit controls. Manual pointer interaction stops orbit.

## Checks
67 Node tests passed, including 3 new presentation-control tests. Build and release validation passed, no new repository-scan findings. Smoke: 13 pass, 1 fail (existing A7 dual scheduler definitions). Scheduler and plugin files were not modified.

## Remaining acceptance
Real browser screenshots, both scene modes, mobile frame rate and on-page selftest still require runtime acceptance. No such results are claimed here. Final video/cover recording is pending the end-to-end green gate; do not mark that task completed. New changes have not been deployed. Integration/production publication remain with the repository maintainer.

The supplied method-world export is reference material only; no private plugin configuration or third-party vault contents were imported.

## Browser follow-up
The local HTTP product was opened in the in-app browser. The glass-cover checkbox changed state. A real Feynman submission increased practice count from 0 to 1, signal count from 0 to 1 and displayed mastery 0 to 9. Screenshots exposed crowded narrow layouts, overlapping controls and an overly close camera. Responsive styles, view distance and scene fog range were corrected. This checks the local product, not the public deployment. Mobile device performance and the complete first-visit/selftest matrix remain pending. Camera changes are presentation-only; tour, controls and scheduling interfaces are preserved.
