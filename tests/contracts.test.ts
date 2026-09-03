import { describe, it, expect } from "vitest";
import {
  generateContractTerms,
  signContract,
  verifyContractSignature,
  normalizeName,
  computeSha256,
  SignatoryMismatchError,
  ContractTamperedError,
} from "../src/lib/contract-signing";

describe("Contract Terms Generation & Digital Signature Verification", () => {
  describe("normalizeName & SHA-256 Checksums", () => {
    it("normalizes legal names regardless of casing, punctuation, and extra whitespace", () => {
      expect(normalizeName("  Jane   Doe  ")).toBe("jane doe");
      expect(normalizeName("Dr. John Smith-Jones, Jr.")).toBe("dr john smithjones jr");
      expect(normalizeName("ALICE WANG")).toBe("alice wang");
    });

    it("computes deterministic SHA-256 hashes", () => {
      const hash1 = computeSha256("StudioPilot Legal Agreement");
      const hash2 = computeSha256("StudioPilot Legal Agreement");
      const hash3 = computeSha256("Different Text");

      expect(hash1).toBe(hash2);
      expect(hash1).not.toBe(hash3);
      expect(hash1.length).toBe(64); // 256 bits hex
    });
  });

  describe("generateContractTerms", () => {
    it("generates structured liability waiver terms with studio and client details", () => {
      const terms = generateContractTerms({
        templateType: "liability_waiver",
        studioName: "Downtown Sanctuary Pilates",
        clientName: "Jane Doe",
        clientEmail: "jane@example.com",
        effectiveDate: "2026-08-15",
      });

      expect(terms.contractId).toBeDefined();
      expect(terms.templateType).toBe("liability_waiver");
      expect(terms.title).toContain("Downtown Sanctuary Pilates — Participant Liability");
      expect(terms.body).toContain("Jane Doe (jane@example.com)");
      expect(terms.body).toContain("Effective Date: 2026-08-15");
      expect(terms.termsHash).toBe(computeSha256(terms.body.trim()));
    });

    it("generates studio membership agreement terms with price and tier", () => {
      const terms = generateContractTerms({
        templateType: "studio_membership",
        studioName: "Downtown Sanctuary",
        clientName: "David Kim",
        clientEmail: "david@example.com",
        tierName: "Unlimited Monthly",
        priceCents: 5900,
        currency: "USD",
      });

      expect(terms.templateType).toBe("studio_membership");
      expect(terms.body).toContain("Membership Tier: Unlimited Monthly");
      expect(terms.body).toContain("$59.00");
      expect(terms.body).toContain("David Kim (david@example.com)");
    });

    it("generates custom service agreements with appended special clauses", () => {
      const terms = generateContractTerms({
        templateType: "custom_service_agreement",
        studioName: "Downtown Sanctuary",
        clientName: "Sarah Connor",
        clientEmail: "sarah@example.com",
        customClauses: [
          "Includes 2 complimentary 1-on-1 private coaching sessions per month.",
          "Access to infrared sauna included at no extra charge.",
        ],
      });

      expect(terms.body).toContain("ADDITIONAL SPECIAL CLAUSES:");
      expect(terms.body).toContain("1. Includes 2 complimentary 1-on-1 private coaching");
      expect(terms.body).toContain("2. Access to infrared sauna included");
    });
  });

  describe("signContract & Signature Verification", () => {
    it("successfully signs contract when typed signatory name matches client record", () => {
      const terms = generateContractTerms({
        templateType: "liability_waiver",
        studioName: "Downtown Sanctuary",
        clientName: "Jane Doe",
        clientEmail: "jane@example.com",
      });

      const signed = signContract({
        contractId: terms.contractId,
        contractBody: terms.body,
        termsVersion: terms.termsVersion,
        termsHash: terms.termsHash,
        clientId: "client_101",
        clientName: "Jane Doe",
        clientEmail: "jane@example.com",
        signatoryTypedName: "Jane Doe",
        clientIp: "192.168.1.50",
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
      });

      expect(signed.isValid).toBe(true);
      expect(signed.signatureHash).toBeDefined();
      expect(signed.signedAt).toBeDefined();
      expect(signed.clientIp).toBe("192.168.1.50");

      const verification = verifyContractSignature(signed, terms.body);
      expect(verification.isValid).toBe(true);
    });

    it("accepts signatory name with minor casing or whitespace variations", () => {
      const terms = generateContractTerms({
        templateType: "liability_waiver",
        studioName: "Downtown Sanctuary",
        clientName: "Jane Doe",
        clientEmail: "jane@example.com",
      });

      const signed = signContract({
        contractId: terms.contractId,
        contractBody: terms.body,
        termsVersion: terms.termsVersion,
        termsHash: terms.termsHash,
        clientId: "client_101",
        clientName: "Jane Doe",
        clientEmail: "jane@example.com",
        signatoryTypedName: "  jane doe  ", // lowercase with extra spaces
      });

      expect(signed.isValid).toBe(true);
    });

    it("rejects signing when typed signatory name does not match client record", () => {
      const terms = generateContractTerms({
        templateType: "liability_waiver",
        studioName: "Downtown Sanctuary",
        clientName: "Jane Doe",
        clientEmail: "jane@example.com",
      });

      expect(() =>
        signContract({
          contractId: terms.contractId,
          contractBody: terms.body,
          termsVersion: terms.termsVersion,
          termsHash: terms.termsHash,
          clientId: "client_101",
          clientName: "Jane Doe",
          clientEmail: "jane@example.com",
          signatoryTypedName: "Bob Smith", // Completely different person
        })
      ).toThrow(SignatoryMismatchError);
    });

    it("detects and blocks signing if contract terms were tampered with after generation", () => {
      const terms = generateContractTerms({
        templateType: "liability_waiver",
        studioName: "Downtown Sanctuary",
        clientName: "Jane Doe",
        clientEmail: "jane@example.com",
      });

      // Tamper with contract body
      const tamperedBody = terms.body + "\n[Sneaky added clause: Free lifetime classes]";

      expect(() =>
        signContract({
          contractId: terms.contractId,
          contractBody: tamperedBody,
          termsVersion: terms.termsVersion,
          termsHash: terms.termsHash, // Old hash
          clientId: "client_101",
          clientName: "Jane Doe",
          clientEmail: "jane@example.com",
          signatoryTypedName: "Jane Doe",
        })
      ).toThrow(ContractTamperedError);
    });

    it("detects post-signing modifications during verifyContractSignature", () => {
      const terms = generateContractTerms({
        templateType: "liability_waiver",
        studioName: "Downtown Sanctuary",
        clientName: "Jane Doe",
        clientEmail: "jane@example.com",
      });

      const signed = signContract({
        contractId: terms.contractId,
        contractBody: terms.body,
        termsVersion: terms.termsVersion,
        termsHash: terms.termsHash,
        clientId: "client_101",
        clientName: "Jane Doe",
        clientEmail: "jane@example.com",
        signatoryTypedName: "Jane Doe",
      });

      // Verify against altered terms body
      const alteredBody = terms.body.replace("Jane Doe", "Bob Smith");
      const result = verifyContractSignature(signed, alteredBody);

      expect(result.isValid).toBe(false);
      expect(result.error).toContain("Contract body does not match signed terms hash");
    });

    it("detects forged signature hashes during verification", () => {
      const terms = generateContractTerms({
        templateType: "liability_waiver",
        studioName: "Downtown Sanctuary",
        clientName: "Jane Doe",
        clientEmail: "jane@example.com",
      });

      const signed = signContract({
        contractId: terms.contractId,
        contractBody: terms.body,
        termsVersion: terms.termsVersion,
        termsHash: terms.termsHash,
        clientId: "client_101",
        clientName: "Jane Doe",
        clientEmail: "jane@example.com",
        signatoryTypedName: "Jane Doe",
      });

      // Forged signature hash
      const tamperedRecord = {
        ...signed,
        signatureHash: "deadbeef00112233445566778899aabbccddeeff00112233445566778899aabb",
      };

      const result = verifyContractSignature(tamperedRecord, terms.body);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain("tamper detected");
    });
  });
});
