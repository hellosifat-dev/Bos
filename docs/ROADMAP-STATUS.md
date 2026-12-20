# Super-app roadmap: where the work stands

Paused on 2026-12-20, so the remaining work can be planned in more detail before it continues.

## Merged into main (live on the demo)
- Phase 0: app registry, several business types, job roles, global search, notifications, approvals inbox
- Phase 1: purchasing and suppliers
- Phase 2: CRM, quotations, credit limits, marketing, commission
- Phase 3: corporate office (projects, tasks, notices, calendar, documents, assets, shifts)
- Phase 4: support desk
- Phase 5a: restaurant (floor, tabs, kitchen, split bill) and service appointments

## On this branch (`feat/phase5b-manufacturing-wholesale`), not merged
Phase 5b, manufacturing and wholesale:
- Done, backend: migration `2025_01_01_000001`, models (Bom, ProductionOrder, PriceList, Delivery and lines),
  `ManufacturingService`, `WholesaleService`, controllers, routes, permissions (`manufacturing`, `price_lists`, `delivery`),
  apps (Production, Price lists, Deliveries), roles (Production Manager, new Delivery Driver), account 5300 Production Costs Absorbed.
  Price lists apply to POS, orders and quotations.
- Done, tests: `tests/Feature/ManufacturingWholesaleTest.php` passes (112 assertions).
- Done, frontend: `api/wholesale.ts`, Production page and run page, Price lists page, Deliveries board,
  list prices in POS and the order form, sidebar, routes, movement labels. `tsc` is clean.
- Left to do:
  - demo data in `DemoReset` (a manufacturing business and a wholesale business)
  - full backend suite, frontend lint/tests/build
  - Docker run and browser check of the new pages
  - PR, then merge with the owner's OK

## Not started
- Phase 5c: pharmacy (batches, expiry, first-expiry-first-out, alerts) and subscription billing
- Phase 6: Bangla UI, CSV import/export, webhooks, PWA, showcase site update
- Company account: a separate live BOS with a permanent database. It needs the exact company name,
  the owner's login email, and the domain (bos.sifat.codes was proposed).
