interface PocketTotals {
  total: number;
  visiblePockets: readonly { saved: number }[];
  otherPocketSavings: number;
  reserved: number;
}

export function calculatePocketOverview({
  total,
  visiblePockets,
  otherPocketSavings,
  reserved,
}: PocketTotals) {
  const saved = visiblePockets.reduce(
    (sum, pocket) => sum + pocket.saved,
    otherPocketSavings,
  );

  return { total, saved, reserved, available: total - saved - reserved };
}

export function calculateOverviewAfterExpenses(budget: PocketTotals, expensesKopecks: number) {
  const { saved, reserved } = calculatePocketOverview(budget);
  const totalKopecks = Math.round(budget.total * 100) - expensesKopecks;
  const availableKopecks = calculateAvailableKopecks(totalKopecks, Math.round(saved * 100), Math.round(reserved * 100));
  return { total: totalKopecks / 100, saved, reserved, available: availableKopecks / 100 };
}

export function calculateAvailableKopecks(totalKopecks: number, savedKopecks = 0, reservedKopecks = 0) {
  return totalKopecks - savedKopecks - reservedKopecks;
}

const rubles = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  trailingZeroDisplay: "stripIfInteger",
});

export function formatRubles(amount: number) {
  return rubles.format(amount);
}
