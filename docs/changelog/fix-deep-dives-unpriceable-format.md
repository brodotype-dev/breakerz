## 2026-12-05 — Deep Dives cards stop quoting a price for a format we decline to price

The browse-grid card footer listed a case cost for every format the product
charges for, so `2026 Bowman Baseball` read **"Hobby $3,120 · BD $2,820 ·
Jumbo $4,820"** while its own product page offers no Jumbo view and no Jumbo
counter, and `/analysis` will not value a jumbo slot. A price for something we
have just finished saying we cannot price.

The footer is now scoped by `getPriceableFormatsByProduct`, the same test the
break page and `/analysis` use (#299): a format shows when the product has a
case cost **and** its pool can take an allocation. Absent — an older cached
payload — every format with a cost renders, which is the previous behaviour.

Also removes the duplication #299 introduced: the pool query lived inline in
`GET /api/analysis`, and a second caller would have been a second copy. It now
lives once in [lib/product-formats.ts](../../lib/product-formats.ts), used by
that route and by [lib/active-products.ts](../../lib/active-products.ts), which
is the single cached loader behind both Research and Home — so the grid pays
one extra query per 60s cache window, not one per card.

Verified against prod data on all 11 active products: every card renders, zero
Jumbo entries, and the three products that charge for jumbo now read
`2026 Bowman Baseball → Hobby $3,120 · BD $2,820`,
`2026 Topps Chrome Baseball → Hobby $5,149.95 · BD $4,495.95`,
`2025 Topps Cosmic Chrome Football → Hobby $7,169.95`. No console errors.

**Noticed, not changed.** The card quotes MSRP (`*_case_cost`) while every
pricing surface prefers the after-market price — so the same product reads
`Hobby $3,120` on its card and `$4,800 (market)` on its page. That is a real
discrepancy, but fixing it would move the displayed number on every card in
the grid, which is a product call rather than a bug fix. Left for Brody.
