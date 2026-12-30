/**
 * Parse a positive INR amount string without using floating-point math.
 * Accepts values like "1500", "1500.5", "1500.50".
 * Returns canonical "1500.50" string or null if invalid / <= 0.
 */
export function parsePositiveMoney(rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }

  const [rupeesRaw, paiseRaw = ""] = trimmed.split(".");
  const rupeesBig = BigInt(rupeesRaw);
  const paise = paiseRaw.padEnd(2, "0");
  const totalPaise = rupeesBig * BigInt(100) + BigInt(paise);

  if (totalPaise <= BigInt(0)) {
    return null;
  }

  return `${rupeesBig.toString()}.${paise}`;
}

/**
 * Parse a non-negative INR amount string (>= 0) without floating-point math.
 */
export function parseNonNegativeMoney(rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }

  const [rupeesRaw, paiseRaw = ""] = trimmed.split(".");
  const rupeesBig = BigInt(rupeesRaw);
  const paise = paiseRaw.padEnd(2, "0");

  return `${rupeesBig.toString()}.${paise}`;
}

/**
 * Convert a decimal string (e.g. "1234.50") to integer paise (BigInt).
 */
export function moneyToPaise(value: string | number): bigint {
  const raw = String(value).trim();
  const isNegative = raw.startsWith("-");
  const unsigned = isNegative ? raw.slice(1) : raw;
  if (!/^\d+(\.\d{1,2})?$/.test(unsigned)) {
    throw new Error(`Invalid money value: ${raw}`);
  }
  const [rupeesRaw, paiseRaw = ""] = unsigned.split(".");
  const total = BigInt(rupeesRaw) * BigInt(100) + BigInt(paiseRaw.padEnd(2, "0"));
  return isNegative ? -total : total;
}

/**
 * Convert integer paise (BigInt) back to canonical decimal string (e.g. "1234.50").
 */
export function paiseToMoneyString(paise: bigint): string {
  const isNegative = paise < BigInt(0);
  const abs = isNegative ? -paise : paise;
  const rupees = abs / BigInt(100);
  const cents = (abs % BigInt(100)).toString().padStart(2, "0");
  return `${isNegative ? "-" : ""}${rupees.toString()}.${cents}`;
}

/**
 * Sum multiple money strings exactly using BigInt paise.
 */
export function sumMoneyStrings(values: Array<string | number>): string {
  let total = BigInt(0);
  for (const value of values) {
    total += moneyToPaise(value);
  }
  return paiseToMoneyString(total);
}

/**
 * Format a numeric(12,2) value as INR with Indian digit grouping (e.g. ₹1,23,456.00)
 * using string manipulation only (no floating-point math).
 */
export function formatInr(value: string | number): string {
  const raw = String(value).trim();
  const isNegative = raw.startsWith("-");
  const unsigned = isNegative ? raw.slice(1) : raw;

  if (!/^\d+(\.\d+)?$/.test(unsigned)) {
    return raw;
  }

  const [rupeesRaw, paiseRaw = ""] = unsigned.split(".");
  const rupees = BigInt(rupeesRaw).toString();
  const paise = paiseRaw.slice(0, 2).padEnd(2, "0");

  let grouped = rupees;
  if (rupees.length > 3) {
    const lastThree = rupees.slice(-3);
    const rest = rupees.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
    grouped = `${rest},${lastThree}`;
  }

  const sign = isNegative ? "-" : "";
  return `${sign}₹${grouped}.${paise}`;
}
