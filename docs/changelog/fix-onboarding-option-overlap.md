## 2026-12-05 — Onboarding option cards were clamped to 32px and overflowed

Step 2 of `/onboarding` rendered its two description-carrying option groups —
Experience Level and Do you run breaks yourself? — with each option's
description spilling out of its own box and landing on top of the card below
it. On a phone the last one collided with the Back / Next buttons.

`ToggleChip`'s `size` variant encodes pill geometry: a fixed `h-*` and a
horizontal `px-*`, on the assumption that a toggle is one line of text. A
`variant="card"` is neither — it stacks a title over a description and has to
grow to fit them. cva emits `size` after `variant`, so under tailwind-merge
`h-8` beat the card's layout and `px-3` beat its `px-4`. Measured on step 2 at
375px before the fix: all six cards `clientHeight: 30` against `scrollHeight:
54–73`, i.e. 23–42px of text outside the button.

Fixed with a compound variant (`variant: 'card'` → `h-auto px-4 py-3`), which
is the only part of a cva definition emitted late enough to beat `size`. The
padding moved there too rather than staying on the `card` variant, where it was
being overridden and read as if it applied.

Regression from #289's design-system pass, which introduced both the `card`
variant and onboarding's use of it. Onboarding is the only caller; chip and
segment geometry is untouched — verified unchanged at 34 toggles on
`/break/[slug]`, all 32/36px, none clipped. After the fix all six cards fit
their content with zero adjacent overlap at 375px, 473px and 768px.
