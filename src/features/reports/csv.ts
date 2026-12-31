/**
 * Escape a cell safely for Excel-friendly CSV export and protect against
 * spreadsheet formula injection (=, +, -, @, tab, carriage return).
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const firstChar = raw[0];
  const needsFormulaGuard =
    firstChar === "=" ||
    firstChar === "+" ||
    firstChar === "-" ||
    firstChar === "@" ||
    firstChar === "\t" ||
    firstChar === "\r";

  // Keep plain numeric values (like -100.00) unprefixed only if needed?
  // For maximum safety against formula injection, prefix any non-numeric formula starter.
  const isSimpleNegativeNumber =
    firstChar === "-" && /^-\d+(\.\d+)?$/.test(raw);
  const guarded =
    needsFormulaGuard && !isSimpleNegativeNumber ? `'${raw}` : raw;

  if (
    guarded.includes(",") ||
    guarded.includes('"') ||
    guarded.includes("\n") ||
    guarded.includes("\r")
  ) {
    return `"${guarded.replaceAll('"', '""')}"`;
  }
  return guarded;
}

/**
 * Build a UTF-8 BOM CSV string (opens cleanly with ₹ / UTF-8 in Excel).
 */
export function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
