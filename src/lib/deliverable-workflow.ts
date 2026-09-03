import {
  DeliverableAsset,
  DeliverableFeedback,
  DeliverableStatus,
  DeliverableVersion,
} from "./types";

export class MaxRevisionsExceededError extends Error {
  public currentVersion: number;
  public maxRevisionsAllowed: number;

  constructor(currentVersion: number, maxRevisionsAllowed: number) {
    super(
      `Revision limit exceeded: Deliverable has reached ${currentVersion} revisions (contract limit: ${maxRevisionsAllowed}). Additional revisions require change order authorization.`
    );
    this.name = "MaxRevisionsExceededError";
    this.currentVersion = currentVersion;
    this.maxRevisionsAllowed = maxRevisionsAllowed;
  }
}

export function createDeliverableAsset(params: {
  id?: string;
  milestoneId: string;
  title: string;
  description?: string;
  maxRevisionsAllowed?: number;
  initialAssetUrl?: string;
  submittedBy?: string;
  notes?: string;
}): DeliverableAsset {
  const id = params.id || `del_${Math.random().toString(36).substring(2, 10)}`;
  const now = new Date().toISOString();
  const maxRevisions = params.maxRevisionsAllowed ?? 3;

  const versions: DeliverableVersion[] = [];
  if (params.initialAssetUrl && params.submittedBy) {
    versions.push({
      version: 1,
      versionString: "v1.0",
      assetUrl: params.initialAssetUrl,
      notes: params.notes,
      submittedAt: now,
      submittedBy: params.submittedBy,
    });
  }

  return {
    id,
    milestoneId: params.milestoneId,
    title: params.title,
    description: params.description,
    status: versions.length > 0 ? "submitted" : "draft",
    currentVersion: versions.length > 0 ? 1 : 0,
    maxRevisionsAllowed: maxRevisions,
    versions,
    feedback: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function submitDeliverableVersion(
  deliverable: DeliverableAsset,
  params: {
    assetUrl: string;
    submittedBy: string;
    notes?: string;
  }
): DeliverableAsset {
  if (deliverable.status === "approved") {
    throw new Error("Cannot submit a new revision for an already approved deliverable");
  }

  const nextVersionNumber = deliverable.currentVersion + 1;

  if (nextVersionNumber > deliverable.maxRevisionsAllowed) {
    throw new MaxRevisionsExceededError(
      deliverable.currentVersion,
      deliverable.maxRevisionsAllowed
    );
  }

  const now = new Date().toISOString();
  const versionString = `v${nextVersionNumber}.0`;

  const newVersion: DeliverableVersion = {
    version: nextVersionNumber,
    versionString,
    assetUrl: params.assetUrl,
    notes: params.notes,
    submittedAt: now,
    submittedBy: params.submittedBy,
  };

  return {
    ...deliverable,
    status: "submitted",
    currentVersion: nextVersionNumber,
    versions: [...deliverable.versions, newVersion],
    updatedAt: now,
  };
}

export function addDeliverableFeedback(
  deliverable: DeliverableAsset,
  params: {
    authorId: string;
    authorName: string;
    authorRole: "client" | "instructor" | "manager" | "system";
    comment: string;
    attachmentUrl?: string;
  }
): DeliverableAsset {
  if (!params.comment.trim()) {
    throw new Error("Feedback comment cannot be empty");
  }

  const now = new Date().toISOString();
  const feedbackItem: DeliverableFeedback = {
    id: `fb_${Math.random().toString(36).substring(2, 9)}`,
    authorId: params.authorId,
    authorName: params.authorName,
    authorRole: params.authorRole,
    comment: params.comment.trim(),
    attachmentUrl: params.attachmentUrl,
    createdAt: now,
  };

  return {
    ...deliverable,
    feedback: [...deliverable.feedback, feedbackItem],
    updatedAt: now,
  };
}

export function requestDeliverableChanges(
  deliverable: DeliverableAsset,
  params: {
    requestedBy: string;
    requestedByName: string;
    changeComments: string;
  }
): DeliverableAsset {
  if (deliverable.status === "approved") {
    throw new Error("Cannot request changes on an already approved deliverable");
  }

  const withFeedback = addDeliverableFeedback(deliverable, {
    authorId: params.requestedBy,
    authorName: params.requestedByName,
    authorRole: "client",
    comment: `[Revision Request]: ${params.changeComments}`,
  });

  return {
    ...withFeedback,
    status: "changes_requested",
    updatedAt: new Date().toISOString(),
  };
}

export function approveDeliverable(
  deliverable: DeliverableAsset,
  params: {
    approvedBy: string;
    approvedByName: string;
    clientSignatureProof?: string;
    approvalNotes?: string;
  }
): DeliverableAsset {
  if (deliverable.status === "draft" || deliverable.versions.length === 0) {
    throw new Error("Cannot approve deliverable without any submitted versions");
  }

  const now = new Date().toISOString();
  let updated = deliverable;

  if (params.approvalNotes) {
    updated = addDeliverableFeedback(updated, {
      authorId: params.approvedBy,
      authorName: params.approvedByName,
      authorRole: "client",
      comment: `[Approval Notes]: ${params.approvalNotes}`,
    });
  }

  return {
    ...updated,
    status: "approved",
    approvedAt: now,
    approvedBy: params.approvedByName,
    clientSignatureProof: params.clientSignatureProof || `SIG_${params.approvedBy}_${now}`,
    updatedAt: now,
  };
}

export function rejectDeliverable(
  deliverable: DeliverableAsset,
  params: {
    rejectedBy: string;
    rejectedByName: string;
    reason: string;
  }
): DeliverableAsset {
  if (!params.reason.trim()) {
    throw new Error("A specific rejection reason is required");
  }

  const now = new Date().toISOString();
  const withFeedback = addDeliverableFeedback(deliverable, {
    authorId: params.rejectedBy,
    authorName: params.rejectedByName,
    authorRole: "client",
    comment: `[Rejection Reason]: ${params.reason}`,
  });

  return {
    ...withFeedback,
    status: "rejected",
    rejectionReason: params.reason,
    updatedAt: now,
  };
}

export function getDeliverableAuditSummary(deliverable: DeliverableAsset): {
  id: string;
  title: string;
  status: DeliverableStatus;
  totalVersions: number;
  remainingRevisions: number;
  totalFeedbackCount: number;
  isApproved: boolean;
  approvalSignatory?: string;
} {
  const remaining = Math.max(0, deliverable.maxRevisionsAllowed - deliverable.currentVersion);
  return {
    id: deliverable.id,
    title: deliverable.title,
    status: deliverable.status,
    totalVersions: deliverable.versions.length,
    remainingRevisions: remaining,
    totalFeedbackCount: deliverable.feedback.length,
    isApproved: deliverable.status === "approved",
    approvalSignatory: deliverable.approvedBy,
  };
}
