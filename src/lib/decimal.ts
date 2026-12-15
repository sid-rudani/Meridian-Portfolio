import Decimal from "decimal.js";
import { Currency } from "@prisma/client";

// Configure high-precision decimal arithmetic (no IEEE-754 floating point math)
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type DecimalInput = Decimal | string | number;

export function d(value: DecimalInput | { toString(): string }): Decimal {
  if (value instanceof Decimal) return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("Invalid non-finite numeric value");
    }
    return new Decimal(value.toString());
  }
  return new Decimal(value.toString());
}

export const ZERO = new Decimal(0);

export function add(a: DecimalInput | { toString(): string }, b: DecimalInput | { toString(): string }): Decimal {
  return d(a).plus(d(b));
}

export function sub(a: DecimalInput | { toString(): string }, b: DecimalInput | { toString(): string }): Decimal {
  return d(a).minus(d(b));
}

export function mul(a: DecimalInput | { toString(): string }, b: DecimalInput | { toString(): string }): Decimal {
  return d(a).times(d(b));
}

export function div(a: DecimalInput | { toString(): string }, b: DecimalInput | { toString(): string }): Decimal {
  const divisor = d(b);
  if (divisor.isZero()) {
    throw new Error("Division by zero in financial calculation");
  }
  return d(a).dividedBy(divisor);
}

/** Round monetary totals to 4 decimal places for storage, or 2 for display */
export function roundMoney(value: DecimalInput | { toString(): string }, decimals = 4): Decimal {
  return d(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
}

/** Round per-share prices to 6 decimal places */
export function roundPrice(value: DecimalInput | { toString(): string }): Decimal {
  return d(value).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
}

/** Round share quantities to 6 decimal places */
export function roundQty(value: DecimalInput | { toString(): string }): Decimal {
  return d(value).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
}

export function toFixedStr(value: DecimalInput | { toString(): string }, decimals = 2): string {
  return d(value).toFixed(decimals, Decimal.ROUND_HALF_UP);
}

export function toStorageStr(value: DecimalInput | { toString(): string }, decimals = 4): string {
  return d(value).toFixed(decimals, Decimal.ROUND_HALF_UP);
}

export function formatCurrency(value: DecimalInput | { toString(): string }, currency: Currency | "INR" | "USD"): string {
  const dec = d(value);
  const isNeg = dec.isNegative();
  const absStr = dec.abs().toFixed(2, Decimal.ROUND_HALF_UP);
  const [intPart, decPart] = absStr.split(".");

  if (currency === "INR") {
    // Indian numbering system: 1,00,000.00
    const lastThree = intPart.slice(-3);
    const otherNumbers = intPart.slice(0, -3);
    const formattedInt =
      otherNumbers !== ""
        ? otherNumbers.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + lastThree
        : lastThree;
    return `${isNeg ? "-" : ""}₹${formattedInt}.${decPart}`;
  }

  // US numbering system: $1,000.00
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${isNeg ? "-" : ""}$${formattedInt}.${decPart}`;
}

export function formatSignedCurrency(value: DecimalInput | { toString(): string }, currency: Currency | "INR" | "USD"): string {
  const dec = d(value);
  const formatted = formatCurrency(dec, currency);
  if (dec.gt(0)) return `+${formatted}`;
  return formatted;
}

export function formatQuantity(value: DecimalInput | { toString(): string }): string {
  const dec = d(value);
  if (dec.isInteger()) {
    return dec.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  return dec.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toString();
}
