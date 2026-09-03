import crypto from "crypto";
import {
  ContractTemplateType,
  ContractTerms,
  SignedContractRecord,
} from "./types";
import { formatKes, formatUsd } from "./format-currency";

export class SignatoryMismatchError extends Error {
  public expectedName: string;
  public typedName: string;

  constructor(expectedName: string, typedName: string) {
    super(
      `Signatory name mismatch: Entered signature name '${typedName}' does not match client record '${expectedName}'. Full legal name required.`
    );
    this.name = "SignatoryMismatchError";
    this.expectedName = expectedName;
    this.typedName = typedName;
  }
}

export class ContractTamperedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContractTamperedError";
  }
}

export function computeSha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf-8").digest("hex");
}

export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export interface GenerateContractTermsParams {
  contractId?: string;
  templateType: ContractTemplateType;
  studioName: string;
  clientName: string;
  clientEmail: string;
  tierName?: string;
  priceCents?: number;
  currency?: "KES" | "USD";
  effectiveDate?: string;
  customClauses?: string[];
}

export function generateContractTerms({
  contractId,
  templateType,
  studioName,
  clientName,
  clientEmail,
  tierName = "Studio Member",
  priceCents = 2900,
  currency = "KES",
  effectiveDate = new Date().toISOString().split("T")[0],
  customClauses = [],
}: GenerateContractTermsParams): ContractTerms {
  const id = contractId || `cnt_${crypto.randomBytes(8).toString("hex")}`;
  const formattedPrice = currency === "USD" ? formatUsd(priceCents) : formatKes(priceCents);
  let title = "";
  let body = "";

  if (templateType === "liability_waiver") {
    title = `${studioName} — Participant Liability & Safety Waiver`;
    body = `LIABILITY RELEASE, ASSUMPTION OF RISK, AND INDEMNITY AGREEMENT

Studio / Facility: ${studioName}
Participant: ${clientName} (${clientEmail})
Effective Date: ${effectiveDate}

1. INHERENT RISKS & PHYSICAL ACTIVITY
I, ${clientName}, understand and acknowledge that participating in fitness classes, pilates, yoga, strength training, and related physical exercises conducted by ${studioName} involves inherent risks of physical injury, muscle strains, cardiovascular events, and property loss. I confirm that I am in good physical condition and have no medical limitations precluding strenuous activity without medical advice.

2. RELEASE OF LIABILITY
In consideration of being allowed to utilize the facilities and participate in sessions organized by ${studioName}, I hereby voluntarily release, waive, discharge, and hold harmless ${studioName}, its owners, directors, instructors, and agents from any and all liability, claims, or demands arising out of negligence or physical activity.

3. MEDICAL NOTIFICATION & FIRST AID
I agree to inform the instructor prior to class of any pre-existing injuries or physical discomfort. I authorize ${studioName} staff to obtain emergency medical treatment on my behalf if necessary.

4. BINDING EFFECT & DIGITAL SIGNATURE
This waiver shall remain in full force for all current and future visits to ${studioName}.`;
  } else if (templateType === "studio_membership") {
    title = `${studioName} — ${tierName} Membership Agreement`;
    body = `STUDIO MEMBERSHIP AGREEMENT & RECURRING BILLING TERMS

Studio: ${studioName}
Member: ${clientName} (${clientEmail})
Membership Tier: ${tierName}
Recurring Fee: ${formattedPrice} per billing cycle
Effective Date: ${effectiveDate}

1. MEMBERSHIP PRIVILEGES
The Member is granted access to scheduled classes and facilities corresponding to the ${tierName} plan at ${studioName}.

2. BILLING & RENEWALS
Membership fees (${formattedPrice}) will be automatically billed in advance at the start of each billing cycle. Cancellation requires at least 48 hours notice prior to the renewal date.

3. STUDIO CONDUCT & ATTENDANCE
Booked class slots must be cancelled at least 2 hours in advance to release capacity for waitlisted members. Failure to attend without timely cancellation may incur a late-cancellation fee.

4. SUSPENSION & TERMINATION
${studioName} reserves the right to suspend or terminate membership for violation of facility rules or non-payment.`;
  } else {
    title = `${studioName} — Custom Services & Training Agreement`;
    body = `SERVICES AGREEMENT & TERMS OF ENGAGEMENT

Provider: ${studioName}
Client: ${clientName} (${clientEmail})
Effective Date: ${effectiveDate}

1. SCOPE OF SERVICES
${studioName} agrees to provide professional instruction, training programs, and studio access as agreed with ${clientName}.

2. PAYMENT TERMS
Services are billed at ${formattedPrice} per agreed milestone or monthly term.`;
  }

  if (customClauses && customClauses.length > 0) {
    body += "\n\nADDITIONAL SPECIAL CLAUSES:\n";
    customClauses.forEach((clause, idx) => {
      body += `${idx + 1}. ${clause}\n`;
    });
  }

  const termsVersion = "2026.1";
  const termsHash = computeSha256(body.trim());

  return {
    contractId: id,
    templateType,
    title,
    body: body.trim(),
    termsVersion,
    termsHash,
    generatedAt: new Date().toISOString(),
  };
}

export interface SignContractParams {
  contractId: string;
  contractBody: string;
  termsVersion: string;
  termsHash: string;
  clientId: string;
  clientName: string;
  clientEmail: string;
  signatoryTypedName: string;
  clientIp?: string;
  userAgent?: string;
}

export function signContract({
  contractId,
  contractBody,
  termsVersion,
  termsHash,
  clientId,
  clientName,
  clientEmail,
  signatoryTypedName,
  clientIp = "127.0.0.1",
  userAgent = "StudioPilot Portal Client",
}: SignContractParams): SignedContractRecord {
  if (!signatoryTypedName || !signatoryTypedName.trim()) {
    throw new Error("Signatory full legal name is required to sign");
  }

  // Verify terms integrity
  const currentBodyHash = computeSha256(contractBody.trim());
  if (currentBodyHash !== termsHash) {
    throw new ContractTamperedError("Contract body has been modified since terms were generated");
  }

  // Check signatory name match against client record
  const normExpected = normalizeName(clientName);
  const normTyped = normalizeName(signatoryTypedName);

  if (normExpected !== normTyped) {
    throw new SignatoryMismatchError(clientName, signatoryTypedName);
  }

  const signedAt = new Date().toISOString();
  const signatureRaw = `${contractId}|${termsHash}|${clientId}|${clientEmail.toLowerCase()}|${normTyped}|${signedAt}|${clientIp}`;
  const signatureHash = computeSha256(signatureRaw);

  return {
    contractId,
    contractBody: contractBody.trim(),
    termsVersion,
    termsHash,
    clientId,
    clientName,
    clientEmail: clientEmail.toLowerCase().trim(),
    signatoryTypedName: signatoryTypedName.trim(),
    signatureHash,
    signedAt,
    clientIp,
    userAgent,
    isValid: true,
  };
}

export function verifyContractSignature(
  signedRecord: SignedContractRecord,
  originalContractBody?: string
): { isValid: boolean; error?: string; verifiedAt: string } {
  const verifiedAt = new Date().toISOString();

  if (!signedRecord.signatureHash || !signedRecord.signedAt) {
    return { isValid: false, error: "Missing signature hash or timestamp", verifiedAt };
  }

  // Check if original contract body was provided and matches
  if (originalContractBody) {
    const currentBodyHash = computeSha256(originalContractBody.trim());
    if (currentBodyHash !== signedRecord.termsHash) {
      return { isValid: false, error: "Contract body does not match signed terms hash", verifiedAt };
    }
  }

  const normTyped = normalizeName(signedRecord.signatoryTypedName);
  const signatureRaw = `${signedRecord.contractId}|${signedRecord.termsHash}|${signedRecord.clientId}|${signedRecord.clientEmail}|${normTyped}|${signedRecord.signedAt}|${signedRecord.clientIp || "127.0.0.1"}`;
  const expectedHash = computeSha256(signatureRaw);

  if (expectedHash !== signedRecord.signatureHash) {
    return { isValid: false, error: "Signature hash verification failed: tamper detected", verifiedAt };
  }

  return {
    isValid: true,
    verifiedAt,
  };
}
