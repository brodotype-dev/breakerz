import type { Json } from './database.types';

export type { Json };

/**
 * Narrows an app-shaped value to the generated `Json` type for a `jsonb` column.
 *
 * Every `jsonb` column in `lib/database.types.ts` is typed `Json`, a closed
 * recursive union. App code builds those payloads as `Record<string, unknown>`,
 * `object`, or a domain array (`ParsedUpdate[]`, …). Those are *structurally*
 * Json — they are plain data that round-trips through `JSON.stringify` on its
 * way into Postgres — but TypeScript cannot prove it, because `unknown` is not
 * assignable to `Json` and an interface with methods would not be either.
 *
 * So this is an assertion, not a conversion: it emits no code and changes no
 * value. It exists so the assertion lives in one documented place instead of
 * being spelled `as unknown as Json` at every insert site, and so a grep for
 * `asJson(` lists every payload we are vouching for by hand.
 *
 * Only pass values that really are JSON-serializable plain data. A `Date`, a
 * `Map`, a class instance, or anything holding `undefined` in an array slot
 * will type-check here and then serialize to something you did not intend.
 */
export function asJson<T>(value: T): NonNullable<Json> {
  return value as NonNullable<Json>;
}

/**
 * The nullable counterpart of {@link asJson}, for a `jsonb` column that the
 * schema allows to be NULL. Same assertion, same no-op; it is a separate
 * function only because `NonNullable<Json>` and `Json | null` are distinct
 * targets and a NOT NULL column must not accept `null` by accident.
 */
export function asNullableJson<T>(value: T): Json | null {
  return value as Json | null;
}
