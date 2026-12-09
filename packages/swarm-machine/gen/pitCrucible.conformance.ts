// Generated from spec/pitCrucible/index.md; do not edit. What test/drivers/pitCrucible.ts exports, as `driver` and `options`.
import type * as oracle from "./pitCrucible.ts";
import type { Driver as Reaching, Options as Choosing } from "./_conformance.ts";
type State = typeof oracle.initial;
type Event = Parameters<typeof oracle.step>[1];
export type Driver<V = State> = Reaching<Event, V>;
export type Options<V = State> = Choosing<State, V, Event>;
