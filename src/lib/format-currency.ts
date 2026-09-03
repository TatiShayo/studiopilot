export const kesFormatter = new Intl.NumberFormat("en-KE", {
  style: "currency",
  currency: "KES",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatKes(valueCents: number | null | undefined): string {
  if (valueCents === null || valueCents === undefined || isNaN(valueCents)) {
    return kesFormatter.format(0);
  }
  return kesFormatter.format(valueCents / 100);
}

export function formatUsd(valueCents: number | null | undefined): string {
  if (valueCents === null || valueCents === undefined || isNaN(valueCents)) {
    return usdFormatter.format(0);
  }
  return usdFormatter.format(valueCents / 100);
}

export function formatCurrency(
  valueCents: number | null | undefined,
  currency: "KES" | "USD" | string = "KES"
): string {
  if (currency.toUpperCase() === "USD") {
    return formatUsd(valueCents);
  }
  return formatKes(valueCents);
}

export function formatKesInput(kesString: string | number | null | undefined): number {
  if (kesString === null || kesString === undefined) return 0;
  if (typeof kesString === "number") {
    if (isNaN(kesString) || !isFinite(kesString)) return 0;
    return Math.round(kesString * 100);
  }
  const numeric = String(kesString).replace(/[^0-9.]/g, "");
  if (!numeric || numeric === ".") return 0;
  const parsed = parseFloat(numeric);
  if (isNaN(parsed) || !isFinite(parsed)) return 0;
  return Math.round(parsed * 100);
}

export function centsToDecimal(valueCents: number | null | undefined): number {
  if (valueCents === null || valueCents === undefined || isNaN(valueCents)) return 0;
  return Math.round(valueCents) / 100;
}
