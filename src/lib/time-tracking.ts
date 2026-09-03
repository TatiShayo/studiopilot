import {
  RoundingPrecision,
  TimeEntry,
  Invoice,
  InvoiceLineItem,
} from "./types";
import { formatKes, formatUsd } from "./format-currency";

export interface DurationResult {
  totalMinutes: number;
  hours: number;
  minutes: number;
  durationHoursExact: number;
}

export function calculateTimeDuration(
  startTime: string | Date,
  endTime: string | Date
): DurationResult {
  const start = new Date(startTime).getTime();
  const end = new Date(endTime).getTime();

  if (isNaN(start) || isNaN(end)) {
    throw new Error("Invalid start or end time provided to calculateTimeDuration");
  }

  if (end < start) {
    throw new Error("End time cannot be earlier than start time");
  }

  const diffMs = end - start;
  const totalMinutes = Math.round(diffMs / (1000 * 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const durationHoursExact = Math.round((totalMinutes / 60) * 10000) / 10000;

  return {
    totalMinutes,
    hours,
    minutes,
    durationHoursExact,
  };
}

export function roundDuration(
  totalMinutes: number,
  precision: RoundingPrecision = "exact"
): number {
  if (totalMinutes <= 0) return 0;

  let roundedMinutes: number;

  switch (precision) {
    case "15min_ceil":
      roundedMinutes = Math.ceil(totalMinutes / 15) * 15;
      break;
    case "15min_floor":
      roundedMinutes = Math.floor(totalMinutes / 15) * 15;
      break;
    case "15min_nearest":
      roundedMinutes = Math.round(totalMinutes / 15) * 15;
      break;
    case "6min_nearest": // 0.1 hr increments
      roundedMinutes = Math.round(totalMinutes / 6) * 6;
      break;
    case "30min_ceil":
      roundedMinutes = Math.ceil(totalMinutes / 30) * 30;
      break;
    case "exact":
    default:
      roundedMinutes = totalMinutes;
      break;
  }

  return Math.round((roundedMinutes / 60) * 100) / 100;
}

export interface BillableAmountParams {
  durationHours: number;
  hourlyRateCents: number;
  isBillable?: boolean;
  isOvertime?: boolean;
  overtimeMultiplier?: number; // default 1.5
  isHoliday?: boolean;
  holidayMultiplier?: number; // default 2.0
  discountPercent?: number; // 0 - 100
}

export interface BillableAmountResult {
  billableHours: number;
  baseAmountCents: number;
  effectiveMultiplier: number;
  discountAmountCents: number;
  finalAmountCents: number;
  formattedKes: string;
  formattedUsd: string;
}

export function calculateBillableAmount({
  durationHours,
  hourlyRateCents,
  isBillable = true,
  isOvertime = false,
  overtimeMultiplier = 1.5,
  isHoliday = false,
  holidayMultiplier = 2.0,
  discountPercent = 0,
}: BillableAmountParams): BillableAmountResult {
  if (!isBillable || durationHours <= 0 || hourlyRateCents <= 0) {
    return {
      billableHours: isBillable ? Math.max(0, durationHours) : 0,
      baseAmountCents: 0,
      effectiveMultiplier: 1.0,
      discountAmountCents: 0,
      finalAmountCents: 0,
      formattedKes: formatKes(0),
      formattedUsd: formatUsd(0),
    };
  }

  const safeHours = Math.max(0, durationHours);
  const safeRate = Math.max(0, Math.round(hourlyRateCents));

  let multiplier = 1.0;
  if (isHoliday) {
    multiplier *= Math.max(1, holidayMultiplier);
  } else if (isOvertime) {
    multiplier *= Math.max(1, overtimeMultiplier);
  }

  const baseAmountCents = Math.round(safeHours * safeRate * multiplier);

  const clampedDiscount = Math.min(100, Math.max(0, discountPercent));
  const discountAmountCents = Math.round(baseAmountCents * (clampedDiscount / 100));
  const finalAmountCents = Math.max(0, baseAmountCents - discountAmountCents);

  return {
    billableHours: safeHours,
    baseAmountCents,
    effectiveMultiplier: multiplier,
    discountAmountCents,
    finalAmountCents,
    formattedKes: formatKes(finalAmountCents),
    formattedUsd: formatUsd(finalAmountCents),
  };
}

export interface GenerateInvoiceParams {
  invoiceNumber?: string;
  clientId: string;
  clientName: string;
  clientEmail: string;
  issueDate?: string;
  dueDays?: number; // default 14
  currency?: string;
  taxRatePercent?: number; // e.g. 16 for Kenya VAT
  discountPercent?: number;
  notes?: string;
  rounding?: RoundingPrecision;
  entries: TimeEntry[];
}

export function generateInvoiceFromTimeLogs({
  invoiceNumber,
  clientId,
  clientName,
  clientEmail,
  issueDate = new Date().toISOString().split("T")[0],
  dueDays = 14,
  currency = "KES",
  taxRatePercent = 0,
  discountPercent = 0,
  notes,
  rounding = "15min_nearest",
  entries,
}: GenerateInvoiceParams): Invoice {
  if (!clientId || !clientName || !clientEmail) {
    throw new Error("Client details (id, name, email) are required to generate an invoice");
  }

  const issueDateObj = new Date(issueDate);
  const dueDateObj = new Date(issueDateObj);
  dueDateObj.setDate(dueDateObj.getDate() + dueDays);
  const dueDate = dueDateObj.toISOString().split("T")[0];

  const generatedInvNumber =
    invoiceNumber ||
    `INV-${issueDateObj.getFullYear()}${String(issueDateObj.getMonth() + 1).padStart(2, "0")}-${Math.floor(
      1000 + Math.random() * 9000
    )}`;

  const lineItems: InvoiceLineItem[] = [];
  let subtotalCents = 0;

  for (const entry of entries) {
    if (!entry.isBillable) continue;

    const { totalMinutes } = calculateTimeDuration(entry.startTime, entry.endTime);
    const roundedHours = roundDuration(totalMinutes, rounding);

    if (roundedHours <= 0) continue;

    const { finalAmountCents } = calculateBillableAmount({
      durationHours: roundedHours,
      hourlyRateCents: entry.hourlyRateCents,
      isBillable: entry.isBillable,
      isOvertime: entry.isOvertime,
      overtimeMultiplier: entry.overtimeMultiplier,
      isHoliday: entry.isHoliday,
      holidayMultiplier: entry.holidayMultiplier,
      discountPercent: entry.discountPercent || 0,
    });

    const lineItem: InvoiceLineItem = {
      id: `li-${entry.id || Math.random().toString(36).substring(2, 9)}`,
      timeEntryId: entry.id,
      description: `${entry.taskDescription} (${entry.staffName}) - ${roundedHours} hrs`,
      quantityHours: roundedHours,
      unitPriceCents: entry.hourlyRateCents,
      discountPercent: entry.discountPercent || 0,
      lineTotalCents: finalAmountCents,
    };

    lineItems.push(lineItem);
    subtotalCents += finalAmountCents;
  }

  const clampedDiscount = Math.min(100, Math.max(0, discountPercent));
  const discountAmountCents = Math.round(subtotalCents * (clampedDiscount / 100));
  const taxableAmountCents = Math.max(0, subtotalCents - discountAmountCents);

  const clampedTax = Math.min(100, Math.max(0, taxRatePercent));
  const taxAmountCents = Math.round(taxableAmountCents * (clampedTax / 100));
  const totalAmountCents = taxableAmountCents + taxAmountCents;

  const invoice: Invoice = {
    id: `inv-${Math.random().toString(36).substring(2, 11)}`,
    invoiceNumber: generatedInvNumber,
    clientId,
    clientName,
    clientEmail,
    issueDate,
    dueDate,
    currency,
    lineItems,
    subtotalCents,
    discountPercent: clampedDiscount,
    discountAmountCents,
    taxRatePercent: clampedTax,
    taxAmountCents,
    totalAmountCents,
    notes,
    status: "issued",
    createdAt: new Date().toISOString(),
  };

  return invoice;
}

export function markTimeEntriesInvoiced(
  entries: TimeEntry[],
  invoiceId: string
): TimeEntry[] {
  return entries.map((entry) => {
    if (entry.isBillable && entry.status === "unbilled") {
      return {
        ...entry,
        status: "invoiced",
        invoiceId,
      };
    }
    return entry;
  });
}
