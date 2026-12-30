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
