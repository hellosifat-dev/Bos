# Super-app roadmap: where the work stands

Phase 5b was finished on 2026-12-22 and waits for the owner's OK to merge. Phases 5c and 6 are on hold until the owner starts them.

## Merged into main (live on the demo)
- Phase 0: app registry, several business types, job roles, global search, notifications, approvals inbox
- Phase 1: purchasing and suppliers
- Phase 2: CRM, quotations, credit limits, marketing, commission
- Phase 3: corporate office (projects, tasks, notices, calendar, documents, assets, shifts)
- Phase 4: support desk
- Phase 5a: restaurant (floor, tabs, kitchen, split bill) and service appointments

## In review, not merged
Phase 5b, manufacturing and wholesale (started on `feat/phase5b-manufacturing-wholesale`). Merging redeploys the public demo.
- Backend: migration `2025_01_01_000001`, models (Bom, ProductionOrder, PriceList, Delivery and lines),
  `ManufacturingService`, `WholesaleService`, controllers, routes, permissions (`manufacturing`, `price_lists`, `delivery`),
  apps (Production, Price lists, Deliveries), roles (Production Manager, new Delivery Driver), account 5300 Production Costs Absorbed.
  Price lists apply to POS, orders and quotations. Only dispatchers can edit a delivery; drivers close their own runs.
- Frontend: Production page and run page, Price lists page, Deliveries board, list prices in POS and the order form.
- Demo: the owner also runs Rahim Foods (bakery factory: recipes, runs at every stage, dealer sales) and
  Rahim Distribution (wholesaler: price lists per group, a delivery board with every stage).
- Checked: full backend suite, frontend lint, tests and build, and a click-through of the new pages in a container in demo mode.
- Not checked: the unmodified `Dockerfile` runtime stage, because the cloud session could not reach the Debian package servers.

## Not started
- Phase 5c: pharmacy (batches, expiry, first-expiry-first-out, alerts) and subscription billing
- Phase 6: Bangla UI, CSV import/export, webhooks, PWA, showcase site update
- Company account: a separate live BOS with a permanent database. It needs the exact company name,
  the owner's login email, and the domain (bos.sifat.codes was proposed).
