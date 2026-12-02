/**
 * logic.ts — 4-valued logic kernel primitives.
 *
 * Every signal in the simulator is a `Bus`: an array of `Bit` values stored
 * **LSB-first** (index 0 is the least significant bit). The UI renders buses
 * MSB-first, and helpers below take care of the flip.
 *
 * Bit encoding (kept numeric so hot loops stay fast):
 *   0 = logic low
 *   1 = logic high
 *   2 = X  (unknown / undefined / floating)
 *   3 = Z  (high impedance — tri-state, "not driving")
 */

export const ZERO = 0 as const;
export const ONE = 1 as const;
export const UNK = 2 as const; // X
export const HI = 3 as const; // Z

export type Bit = 0 | 1 | 2 | 3;
export type Bus = Bit[];

export const X: Bit = UNK;
export const Z: Bit = HI;

export const BIT_LABEL: Record<Bit, string> = {
  0: "0",
  1: "1",
  2: "X",
  3: "Z",
};

/* ------------------------------------------------------------------ *
 * Single-bit gates. Z entering a gate input is treated as "unknown"
 * because a gate cannot read a floating/high-impedance line.
 * ------------------------------------------------------------------ */

/** Normalise Z -> X for gate input consumption. */
export function det(b: Bit): Bit {
  return b === HI ? UNK : b;
}

export function isKnown(b: Bit): boolean {
  return b === ZERO || b === ONE;
}

export function not(a: Bit): Bit {
  const v = det(a);
  return v === UNK ? UNK : v === ZERO ? ONE : ZERO;
}

export function and(a: Bit, b: Bit): Bit {
  const x = det(a);
  const y = det(b);
  // Dominant 0: AND(0, X) === 0
  if (x === ZERO || y === ZERO) return ZERO;
  if (x === UNK || y === UNK) return UNK;
  return ONE;
}

export function or(a: Bit, b: Bit): Bit {
  const x = det(a);
  const y = det(b);
  // Dominant 1: OR(1, X) === 1
  if (x === ONE || y === ONE) return ONE;
  if (x === UNK || y === UNK) return UNK;
  return ZERO;
}

export function xor(a: Bit, b: Bit): Bit {
  const x = det(a);
  const y = det(b);
  if (x === UNK || y === UNK) return UNK;
  return x === y ? ZERO : ONE;
}

export function nand(a: Bit, b: Bit): Bit {
  return not(and(a, b));
}
export function nor(a: Bit, b: Bit): Bit {
  return not(or(a, b));
}
export function xnor(a: Bit, b: Bit): Bit {
  return not(xor(a, b));
}
export function buf(a: Bit): Bit {
  return det(a);
}

/** Fold a unary/multi-input AND/OR over a list of bits. */
export function andAll(bits: Bit[]): Bit {
  let acc: Bit = ONE;
  for (const b of bits) acc = and(acc, b);
  return acc;
}
export function orAll(bits: Bit[]): Bit {
  let acc: Bit = ZERO;
  for (const b of bits) acc = or(acc, b);
  return acc;
}

/* ------------------------------------------------------------------ *
 * Net resolution — what happens when several drivers share a wire.
 * ------------------------------------------------------------------ */

/**
 * Resolve multiple drivers of one net, bit by bit.
 *  - no drivers, or every driver is Z  -> Z (the net is floating)
 *  - exactly one driving value         -> that value
 *  - conflicting driving values        -> X (bus contention, flagged as error)
 */
export function resolveBits(drivers: Bit[]): { bit: Bit; conflict: boolean } {
  let driven: Bit | null = null;
  let conflict = false;
  for (const d of drivers) {
    if (d === HI) continue;
    const v = det(d);
    if (driven === null) driven = v;
    else if (driven !== v) conflict = true;
  }
  if (conflict) return { bit: UNK, conflict: true };
  if (driven === null) return { bit: HI, conflict: false };
  return { bit: driven, conflict: false };
}

/* ------------------------------------------------------------------ *
 * Bus construction / conversion helpers.
 * ------------------------------------------------------------------ */

export function busOf(width: number, fill: Bit = ZERO): Bus {
  const w = Math.max(1, Math.floor(width));
  const out: Bus = new Array(w);
  for (let i = 0; i < w; i++) out[i] = fill;
  return out;
}

/** Unknown bus of the given width (used for floating inputs). */
export function unknownBus(width: number): Bus {
  return busOf(width, UNK);
}

export function hiZBus(width: number): Bus {
  return busOf(width, HI);
}

export function fromNumber(value: number, width: number): Bus {
  const w = Math.max(1, Math.floor(width));
  const out: Bus = new Array(w);
  let v = Math.trunc(value);
  for (let i = 0; i < w; i++) {
    // `v % 2` keeps two's-complement semantics for negative inputs.
    const bit = ((v % 2) + 2) % 2;
    out[i] = bit === 1 ? ONE : ZERO;
    v = Math.floor(v / 2);
  }
  return out;
}

/** Numeric value of a bus, or null if any bit is X/Z. */
export function toNumber(b: Bus): number | null {
  let acc = 0;
  for (let i = b.length - 1; i >= 0; i--) {
    const bit = b[i];
    if (!isKnown(bit)) return null;
    acc = acc * 2 + (bit === ONE ? 1 : 0);
  }
  return acc;
}

export function busIsKnown(b: Bus): boolean {
  return b.every(isKnown);
}

/** Human readable, MSB-first. `1010`, `1X0Z`, `0b1010`. */
export function busToString(b: Bus): string {
  let s = "";
  for (let i = b.length - 1; i >= 0; i--) s += BIT_LABEL[b[i]];
  return s || "X";
}

/** Compact numeric-or-unknown rendering used in the inspector / probes. */
export function busToDisplay(b: Bus): string {
  if (b.length <= 1) return BIT_LABEL[b[0] ?? UNK];
  const n = toNumber(b);
  return n === null ? busToString(b) : `${n} (${busToString(b)})`;
}

export function equalBus(a: Bus, b: Bus): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Resize a bus to `width`, zero extending / truncating from the MSB side. */
export function resizeBus(b: Bus, width: number): Bus {
  if (b.length === width) return b.slice();
  const out = busOf(width, ZERO);
  const n = Math.min(width, b.length);
  for (let i = 0; i < n; i++) out[i] = b[i];
  return out;
}

/* ------------------------------------------------------------------ *
 * Arithmetic with per-bit X propagation (ripple semantics).
 * ------------------------------------------------------------------ */

export interface AddResult {
  sum: Bus;
  cout: Bit;
}

/** Ripple-carry add: sum = a + b + cin, bit-accurate even with X operands. */
export function addBus(a: Bus, b: Bus, cin: Bit = ZERO): AddResult {
  const w = Math.max(a.length, b.length);
  const out = busOf(w, ZERO);
  let carry = cin;
  for (let i = 0; i < w; i++) {
    const x = a[i] ?? ZERO;
    const y = b[i] ?? ZERO;
    out[i] = xor(xor(x, y), carry);
    // majority(x, y, carry) — keeps 0/1 dominance so X only spreads when needed
    carry = or(and(x, y), and(carry, or(x, y)));
  }
  return { sum: out, cout: carry };
}

/** Two's-complement subtract: a - b - bin (bin = borrow in). */
export function subBus(a: Bus, b: Bus): { diff: Bus; borrow: Bit } {
  const w = Math.max(a.length, b.length);
  const notB = b.map((bit, i) => (i < w ? not(bit) : ZERO));
  const { sum, cout } = addBus(a, notB, ONE);
  return { diff: sum, borrow: not(cout) };
}

export function negateBus(a: Bus): Bus {
  return subBus(busOf(a.length, ZERO), a).diff;
}

export function shiftLeft(a: Bus, amount: number, fill: Bit = ZERO): Bus {
  const w = a.length;
  const out = busOf(w, fill);
  for (let i = 0; i < w; i++) {
    const src = i - amount;
    out[i] = src >= 0 && src < w ? a[src] : fill;
  }
  return out;
}

export function shiftRightLogical(a: Bus, amount: number): Bus {
  const w = a.length;
  const out = busOf(w, ZERO);
  for (let i = w - 1; i >= 0; i--) {
    const src = i + amount;
    out[i] = src < w ? a[src] : ZERO;
  }
  return out;
}

export function shiftRightArith(a: Bus, amount: number): Bus {
  const sign = a[a.length - 1] ?? ZERO;
  const out = busOf(a.length, sign);
  for (let i = a.length - 1; i >= 0; i--) {
    const src = i + amount;
    out[i] = src < a.length ? a[src] : sign;
  }
  return out;
}

export function rotateRight(a: Bus, amount: number): Bus {
  const w = a.length;
  if (w === 0) return [];
  const n = ((amount % w) + w) % w;
  const out = busOf(w, ZERO);
  for (let i = 0; i < w; i++) out[i] = a[(i + n) % w];
  return out;
}

export function bitwise(a: Bus, b: Bus, fn: (x: Bit, y: Bit) => Bit): Bus {
  const w = Math.max(a.length, b.length);
  const out = busOf(w, ZERO);
  for (let i = 0; i < w; i++) out[i] = fn(a[i] ?? ZERO, b[i] ?? ZERO);
  return out;
}

export function bitwiseUnary(a: Bus, fn: (x: Bit) => Bit): Bus {
  return a.map((b) => fn(b));
}

/** Reduce-OR / zero flag helper used by the ALU. */
export function reduceOr(a: Bus): Bit {
  return orAll(a);
}

export function isZero(a: Bus): Bit {
  const r = reduceOr(a);
  return not(r);
}

/** Signed comparison result: -1 / 0 / 1, or null when operands are unknown. */
export function compareSigned(a: Bus, b: Bus): number | null {
  const x = toNumber(a);
  const y = toNumber(b);
  if (x === null || y === null) return null;
  const w = Math.max(a.length, b.length);
  const sign = 1 << (w - 1);
  const sx = (x & sign) !== 0 ? x - (1 << w) : x;
  const sy = (y & sign) !== 0 ? y - (1 << w) : y;
  return sx < sy ? -1 : sx > sy ? 1 : 0;
}

export function clampWidth(w: number, min = 1, max = 32): number {
  if (!Number.isFinite(w)) return min;
  return Math.min(max, Math.max(min, Math.floor(w)));
}
