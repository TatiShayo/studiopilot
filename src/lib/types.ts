export type MembershipTier = "monthly" | "per_class" | "drop_in";

export interface Studio {
  id: string;
  created_at: string;
  slug: string;
  name: string;
  logo_url: string | null;
  branding_color: string;
  subdomain: string | null;
}

export interface Client {
  id: string;
  created_at: string;
  name: string;
  email: string;
  phone: string;
  emergency_contact: string | null;
  medical_notes: string | null;
  membership_tier: MembershipTier;
  membership_plan_id: string | null;
  status: "active" | "inactive" | "vip";
  tags: string[];
  last_visit: string | null;
  birth_date: string | null;
  class_credits: number;
  retention_score: number;
}

export interface MembershipPlan {
  id: string;
  created_at: string;
  name: string;
  tier: MembershipTier;
  price_cents: number;
  interval: "month" | "per_class" | "one_time";
  description: string | null;
  active: boolean;
}

export interface ClientNote {
  id: string;
  created_at: string;
  client_id: string;
  author_id: string;
  content: string;
}

export interface ClassType {
  id: string;
  created_at: string;
  name: string;
  duration_minutes: number;
  capacity: number;
  price_cents: number;
  description: string | null;
  active: boolean;
}

export interface RecurringSchedule {
  id: string;
  created_at: string;
  class_type_id: string;
  staff_id: string | null;
  day_of_week: number;
  start_time: string;
  active: boolean;
}

export interface ScheduledClass {
  id: string;
  created_at: string;
  class_type_id: string;
  staff_id: string | null;
  recurring_schedule_id: string | null;
  start_time: string;
  end_time: string;
  status: "scheduled" | "cancelled" | "completed";
}

export interface Booking {
  id: string;
  created_at: string;
  client_id: string;
  scheduled_class_id: string;
  status: "booked" | "waitlisted" | "checked_in" | "cancelled";
}

export interface Payment {
  id: string;
  created_at: string;
  client_id: string;
  amount_cents: number;
  method: "cash" | "card" | "mpesa" | "stripe" | "bank";
  description: string;
  paid_at: string;
}

export interface Membership {
  id: string;
  created_at: string;
  client_id: string;
  plan_name: string;
  price: number;
  billing_cycle: "monthly" | "quarterly" | "yearly";
  start_date: string;
  end_date: string | null;
  stripe_subscription_id: string | null;
  status: "active" | "canceled" | "expired" | "past_due";
}

export interface Staff {
  id: string;
  created_at: string;
  name: string;
  email: string;
  phone: string;
  specialties: string[];
  bio: string;
  photo_url: string | null;
  active: boolean;
}

export interface StaffHours {
  id: string;
  created_at: string;
  staff_id: string;
  date: string;
  hours: number;
  rate_kes: number;
  notes: string;
}

export interface Waiver {
  id: string;
  created_at: string;
  client_id: string;
  signed_name: string;
  signed_at: string;
  waiver_text: string;
  accepted: boolean;
}

// ----------------------------------------------------
// TIME TRACKING & INVOICING DOMAIN TYPES
// ----------------------------------------------------

export type RoundingPrecision =
  | "exact"
  | "15min_ceil"
  | "15min_floor"
  | "15min_nearest"
  | "6min_nearest"
  | "30min_ceil";

export interface TimeEntry {
  id: string;
  staffId: string;
  staffName: string;
  clientId?: string;
  projectId?: string;
  taskDescription: string;
  startTime: string; // ISO string
  endTime: string;   // ISO string
  hourlyRateCents: number;
  isBillable: boolean;
  isOvertime?: boolean;
  overtimeMultiplier?: number;
  isHoliday?: boolean;
  holidayMultiplier?: number;
  discountPercent?: number;
  status: "unbilled" | "invoiced" | "paid" | "written_off";
  invoiceId?: string;
  createdAt?: string;
}

export interface InvoiceLineItem {
  id: string;
  timeEntryId?: string;
  description: string;
  quantityHours: number;
  unitPriceCents: number;
  discountPercent: number;
  lineTotalCents: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  clientId: string;
  clientName: string;
  clientEmail: string;
  issueDate: string;
  dueDate: string;
  currency: string;
  lineItems: InvoiceLineItem[];
  subtotalCents: number;
  discountPercent: number;
  discountAmountCents: number;
  taxRatePercent: number;
  taxAmountCents: number;
  totalAmountCents: number;
  notes?: string;
  status: "draft" | "issued" | "paid" | "void" | "overdue";
  paidAt?: string;
  createdAt: string;
}

// ----------------------------------------------------
// PROJECT MILESTONE & HEALTH DOMAIN TYPES
// ----------------------------------------------------

export type MilestoneState =
  | "brief"
  | "in_progress"
  | "review"
  | "approved"
  | "completed"
  | "archived";

export interface MilestoneHistoryRecord {
  fromState: MilestoneState | null;
  toState: MilestoneState;
  changedAt: string;
  changedBy: string;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export interface ProjectMilestone {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  state: MilestoneState;
  assignedStaffId?: string;
  kickoffDate?: string;
  targetDeliveryDate?: string;
  completedDate?: string;
  estimatedHours: number;
  budgetCents: number;
  deliverablesCount: number;
  approvedDeliverablesCount: number;
  history: MilestoneHistoryRecord[];
  createdAt: string;
  updatedAt: string;
}

export type ProjectHealthStatus = "on_track" | "at_risk" | "critical" | "completed";

export interface ProjectHealthMetrics {
  healthStatus: ProjectHealthStatus;
  budgetBurnRatePercent: number;
  milestoneCompletionPercent: number;
  timeElapsedPercent: number;
  scheduleVarianceDays: number;
  insights: string[];
}

// ----------------------------------------------------
// CLIENT PORTAL TOKEN & PERMISSIONS
// ----------------------------------------------------

export type PortalPermissionScope =
  | "portal:read"
  | "portal:book"
  | "portal:cancel"
  | "portal:waiver"
  | "portal:billing"
  | "portal:deliverables"
  | "portal:full";

export interface PortalTokenPayload {
  tokenId: string;
  clientId: string;
  clientEmail: string;
  studioSlug: string;
  scopes: PortalPermissionScope[];
  issuedAt: number;
  expiresAt: number;
  singleUse?: boolean;
}

export interface PortalTokenVerificationResult {
  isValid: boolean;
  payload?: PortalTokenPayload;
  error?: string;
}

// ----------------------------------------------------
// DELIVERABLE WORKFLOW & REVISION CYCLES
// ----------------------------------------------------

export type DeliverableStatus =
  | "draft"
  | "submitted"
  | "in_review"
  | "changes_requested"
  | "approved"
  | "rejected";

export interface DeliverableFeedback {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: "client" | "instructor" | "manager" | "system";
  comment: string;
  attachmentUrl?: string;
  createdAt: string;
}

export interface DeliverableVersion {
  version: number;
  versionString: string; // e.g. "v1", "v2"
  assetUrl: string;
  notes?: string;
  submittedAt: string;
  submittedBy: string;
}

export interface DeliverableAsset {
  id: string;
  milestoneId: string;
  title: string;
  description?: string;
  status: DeliverableStatus;
  currentVersion: number;
  maxRevisionsAllowed: number;
  versions: DeliverableVersion[];
  feedback: DeliverableFeedback[];
  approvedAt?: string;
  approvedBy?: string;
  clientSignatureProof?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

// ----------------------------------------------------
// CONTRACT AGREEMENTS & DIGITAL SIGNING
// ----------------------------------------------------

export type ContractTemplateType =
  | "liability_waiver"
  | "studio_membership"
  | "custom_service_agreement";

export interface ContractTerms {
  contractId: string;
  templateType: ContractTemplateType;
  title: string;
  body: string;
  termsVersion: string;
  termsHash: string;
  generatedAt: string;
}

export interface SignedContractRecord {
  contractId: string;
  contractBody: string;
  termsVersion: string;
  termsHash: string;
  clientId: string;
  clientName: string;
  clientEmail: string;
  signatoryTypedName: string;
  signatureHash: string;
  signedAt: string;
  clientIp?: string;
  userAgent?: string;
  isValid: boolean;
}
