import { describe, it, expect } from "vitest";
import {
  calculateTimeDuration,
  roundDuration,
  calculateBillableAmount,
  generateInvoiceFromTimeLogs,
  markTimeEntriesInvoiced,
} from "../src/lib/time-tracking";
import { TimeEntry } from "../src/lib/types";
import { formatKes, formatUsd, formatKesInput, centsToDecimal } from "../src/lib/format-currency";

describe("Time Tracking & Billable Calculations", () => {
  describe("calculateTimeDuration", () => {
    it("calculates exact duration between two ISO timestamps", () => {
      const start = "2026-08-15T09:00:00Z";
      const end = "2026-08-15T10:30:00Z";
      const result = calculateTimeDuration(start, end);

      expect(result.totalMinutes).toBe(90);
      expect(result.hours).toBe(1);
      expect(result.minutes).toBe(30);
      expect(result.durationHoursExact).toBe(1.5);
    });

    it("calculates duration for multi-hour sessions correctly", () => {
      const start = "2026-08-15T08:00:00Z";
      const end = "2026-08-15T12:45:00Z";
      const result = calculateTimeDuration(start, end);

      expect(result.totalMinutes).toBe(285);
      expect(result.hours).toBe(4);
      expect(result.minutes).toBe(45);
      expect(result.durationHoursExact).toBe(4.75);
    });

    it("handles Date objects as inputs", () => {
      const start = new Date(2026, 7, 15, 14, 0, 0);
      const end = new Date(2026, 7, 15, 15, 20, 0);
      const result = calculateTimeDuration(start, end);

      expect(result.totalMinutes).toBe(80);
      expect(result.hours).toBe(1);
      expect(result.minutes).toBe(20);
    });

    it("throws an error when end time is before start time", () => {
      const start = "2026-08-15T10:00:00Z";
      const end = "2026-08-15T09:00:00Z";
      expect(() => calculateTimeDuration(start, end)).toThrow("End time cannot be earlier than start time");
    });

    it("throws an error on invalid date strings", () => {
      expect(() => calculateTimeDuration("invalid-date", "2026-08-15T10:00:00Z")).toThrow(
        "Invalid start or end time"
      );
    });
  });

  describe("roundDuration", () => {
    it("returns exact decimal hours when precision is 'exact'", () => {
      expect(roundDuration(90, "exact")).toBe(1.5);
      expect(roundDuration(45, "exact")).toBe(0.75);
      expect(roundDuration(20, "exact")).toBe(0.33);
    });

    it("rounds up to the next 15-minute interval with '15min_ceil'", () => {
      expect(roundDuration(7, "15min_ceil")).toBe(0.25); // 15 mins
      expect(roundDuration(32, "15min_ceil")).toBe(0.75); // 45 mins
      expect(roundDuration(60, "15min_ceil")).toBe(1.0);  // 60 mins
    });

    it("rounds down to the previous 15-minute interval with '15min_floor'", () => {
      expect(roundDuration(44, "15min_floor")).toBe(0.5); // 30 mins
      expect(roundDuration(74, "15min_floor")).toBe(1.0); // 60 mins
      expect(roundDuration(14, "15min_floor")).toBe(0.0); // 0 mins
    });

    it("rounds to the nearest 15-minute interval with '15min_nearest'", () => {
      expect(roundDuration(37, "15min_nearest")).toBe(0.5);  // 30 mins (closer than 45)
      expect(roundDuration(38, "15min_nearest")).toBe(0.75); // 45 mins
      expect(roundDuration(53, "15min_nearest")).toBe(1.0);  // 60 mins
    });

    it("rounds to 6-minute tenths (0.1h) with '6min_nearest'", () => {
      expect(roundDuration(18, "6min_nearest")).toBe(0.3); // 18m = 0.3h
      expect(roundDuration(25, "6min_nearest")).toBe(0.4); // 24m = 0.4h
      expect(roundDuration(58, "6min_nearest")).toBe(1.0); // 60m = 1.0h
    });

    it("rounds up to 30-minute blocks with '30min_ceil'", () => {
      expect(roundDuration(15, "30min_ceil")).toBe(0.5); // 30m
      expect(roundDuration(35, "30min_ceil")).toBe(1.0); // 60m
    });

    it("returns 0 for negative or zero minutes", () => {
      expect(roundDuration(0, "15min_ceil")).toBe(0);
      expect(roundDuration(-15, "15min_nearest")).toBe(0);
    });
  });

  describe("calculateBillableAmount", () => {
    it("calculates standard billable amount accurately without floating point noise", () => {
      const result = calculateBillableAmount({
        durationHours: 2.5,
        hourlyRateCents: 5000, // KES 50.00 / hr
      });

      expect(result.billableHours).toBe(2.5);
      expect(result.baseAmountCents).toBe(12500); // KES 125.00
      expect(result.discountAmountCents).toBe(0);
      expect(result.finalAmountCents).toBe(12500);
    });

    it("applies overtime multiplier correctly (1.5x)", () => {
      const result = calculateBillableAmount({
        durationHours: 3,
        hourlyRateCents: 4000,
        isOvertime: true,
        overtimeMultiplier: 1.5,
      });

      expect(result.baseAmountCents).toBe(18000); // 3 * 4000 * 1.5 = 18000
      expect(result.finalAmountCents).toBe(18000);
      expect(result.effectiveMultiplier).toBe(1.5);
    });

    it("applies holiday multiplier correctly (2.0x)", () => {
      const result = calculateBillableAmount({
        durationHours: 2,
        hourlyRateCents: 6000,
        isHoliday: true,
        holidayMultiplier: 2.0,
      });

      expect(result.baseAmountCents).toBe(24000); // 2 * 6000 * 2.0 = 24000
      expect(result.finalAmountCents).toBe(24000);
      expect(result.effectiveMultiplier).toBe(2.0);
    });

    it("applies client discount percentage correctly", () => {
      const result = calculateBillableAmount({
        durationHours: 4,
        hourlyRateCents: 5000, // base 20,000 cents
        discountPercent: 15,   // 15% discount = 3,000 cents
      });

      expect(result.baseAmountCents).toBe(20000);
      expect(result.discountAmountCents).toBe(3000);
      expect(result.finalAmountCents).toBe(17000);
    });

    it("returns zero amount for non-billable entries", () => {
      const result = calculateBillableAmount({
        durationHours: 5,
        hourlyRateCents: 10000,
        isBillable: false,
      });

      expect(result.finalAmountCents).toBe(0);
      expect(result.baseAmountCents).toBe(0);
    });

    it("handles zero or negative rates gracefully", () => {
      const result = calculateBillableAmount({
        durationHours: 2,
        hourlyRateCents: 0,
      });
      expect(result.finalAmountCents).toBe(0);
    });
  });

  describe("generateInvoiceFromTimeLogs", () => {
    const sampleEntries: TimeEntry[] = [
      {
        id: "te_1",
        staffId: "staff_1",
        staffName: "Sarah Jenkins",
        taskDescription: "Private Reformer Pilates Session",
        startTime: "2026-08-10T09:00:00Z",
        endTime: "2026-08-10T10:30:00Z", // 1.5h
        hourlyRateCents: 6000,
        isBillable: true,
        status: "unbilled",
      },
      {
        id: "te_2",
        staffId: "staff_1",
        staffName: "Sarah Jenkins",
        taskDescription: "Custom Posture Assessment",
        startTime: "2026-08-11T14:00:00Z",
        endTime: "2026-08-11T15:00:00Z", // 1.0h
        hourlyRateCents: 6000,
        isBillable: true,
        status: "unbilled",
      },
      {
        id: "te_3",
        staffId: "staff_1",
        staffName: "Sarah Jenkins",
        taskDescription: "Studio Setup & Sanitization (Internal)",
        startTime: "2026-08-11T15:00:00Z",
        endTime: "2026-08-11T15:30:00Z",
        hourlyRateCents: 3000,
        isBillable: false, // Should be excluded from invoice
        status: "unbilled",
      },
    ];

    it("generates invoice with correct line items, subtotal, tax, and total", () => {
      const invoice = generateInvoiceFromTimeLogs({
        clientId: "client_101",
        clientName: "David Kim",
        clientEmail: "david@example.com",
        taxRatePercent: 16, // 16% VAT
        discountPercent: 10, // 10% discount
        entries: sampleEntries,
      });

      expect(invoice.clientId).toBe("client_101");
      expect(invoice.clientName).toBe("David Kim");
      expect(invoice.lineItems.length).toBe(2); // Only 2 billable items

      // Item 1: 1.5h * 6000 = 9000
      // Item 2: 1.0h * 6000 = 6000
      // Subtotal = 15000 cents
      expect(invoice.subtotalCents).toBe(15000);

      // Discount: 10% of 15000 = 1500 cents -> Net: 13500 cents
      expect(invoice.discountAmountCents).toBe(1500);

      // Tax: 16% of 13500 = 2160 cents
      expect(invoice.taxAmountCents).toBe(2160);

      // Total: 13500 + 2160 = 15660 cents
      expect(invoice.totalAmountCents).toBe(15660);
      expect(invoice.status).toBe("issued");
    });

    it("throws error when client information is missing", () => {
      expect(() =>
        generateInvoiceFromTimeLogs({
          clientId: "",
          clientName: "",
          clientEmail: "",
          entries: sampleEntries,
        })
      ).toThrow("Client details (id, name, email) are required");
    });

    it("marks unbilled entries as invoiced", () => {
      const updatedEntries = markTimeEntriesInvoiced(sampleEntries, "INV-202608-001");

      expect(updatedEntries[0].status).toBe("invoiced");
      expect(updatedEntries[0].invoiceId).toBe("INV-202608-001");
      expect(updatedEntries[1].status).toBe("invoiced");
      expect(updatedEntries[2].status).toBe("unbilled"); // non-billable entry unaffected
    });
  });

  describe("Currency Formatting & Math Utilities", () => {
    it("formats KES currency strings safely", () => {
      expect(formatKes(5000)).toContain("50");
      expect(formatKes(0)).toContain("0");
      expect(formatKes(null)).toContain("0");
      expect(formatKes(NaN)).toContain("0");
    });

    it("formats USD currency strings safely", () => {
      expect(formatUsd(2900)).toBe("$29.00");
      expect(formatUsd(0)).toBe("$0.00");
      expect(formatUsd(undefined)).toBe("$0.00");
    });

    it("parses user input strings into integer cents safely", () => {
      expect(formatKesInput("150")).toBe(15000);
      expect(formatKesInput("29.99")).toBe(2999);
      expect(formatKesInput("KES 1,500")).toBe(150000);
      expect(formatKesInput("")).toBe(0);
      expect(formatKesInput(null)).toBe(0);
      expect(formatKesInput("invalid")).toBe(0);
    });

    it("converts cents to decimal numbers with 2 decimal precision", () => {
      expect(centsToDecimal(12550)).toBe(125.5);
      expect(centsToDecimal(0)).toBe(0);
      expect(centsToDecimal(null)).toBe(0);
    });
  });
});
