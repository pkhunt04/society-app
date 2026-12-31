export type ReportMode = "month" | "fy";

export function normalizeReportPeriod(
  rawMode: string,
  rawValue: string,
  fallbackMonth: string,
): { mode: ReportMode; value: string } {
  if (rawMode === "fy" && /^\d{4}$/.test(rawValue.trim())) {
    return { mode: "fy", value: rawValue.trim() };
  }
  if (/^\d{4}-\d{2}$/.test(rawValue.trim())) {
    return { mode: "month", value: rawValue.trim() };
  }
  return { mode: "month", value: fallbackMonth };
}

export function getFinancialYearRange(startYearStr: string): {
  startMonth: string;
  endMonth: string;
  label: string;
} {
  const year = Number(startYearStr);
  return {
    startMonth: `${year}-04`,
    endMonth: `${year + 1}-03`,
    label: `FY ${year}-${String(year + 1).slice(-2)}`,
  };
}

export function getFinancialYearOptions(currentMonth: string): Array<{
  value: string;
  label: string;
}> {
  const year = Number(currentMonth.slice(0, 4));
  const month = Number(currentMonth.slice(5, 7));
  const currentFyStart = month >= 4 ? year : year - 1;

  const options = [];
  for (let y = currentFyStart; y >= currentFyStart - 4; y -= 1) {
    options.push({
      value: String(y),
      label: `FY ${y}-${String(y + 1).slice(-2)} (Apr ${y} – Mar ${y + 1})`,
    });
  }
  return options;
}

export function nextMonthString(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (m === 12) return `${y + 1}-01`;
  return `${y}-${String(m + 1).padStart(2, "0")}`;
}

export function canCloseMonth(input: {
  targetMonth: string;
  currentMonthIst: string;
  openingMonth: string | null;
  lastClosedMonth: string | null;
}): { ok: true } | { ok: false; error: string } {
  if (!input.openingMonth) {
    return {
      ok: false,
      error: "Configure society settings before closing a month.",
    };
  }
  if (input.targetMonth >= input.currentMonthIst) {
    return {
      ok: false,
      error: "You can close a month only after it has ended.",
    };
  }
  const expectedNext = input.lastClosedMonth
    ? nextMonthString(input.lastClosedMonth)
    : input.openingMonth;
  if (input.targetMonth !== expectedNext) {
    return {
      ok: false,
      error: `Months must be closed in order. Next month to close is ${expectedNext}.`,
    };
  }
  return { ok: true };
}
