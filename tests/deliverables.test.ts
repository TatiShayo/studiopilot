import { describe, it, expect } from "vitest";
import {
  createDeliverableAsset,
  submitDeliverableVersion,
  addDeliverableFeedback,
  requestDeliverableChanges,
  approveDeliverable,
  rejectDeliverable,
  getDeliverableAuditSummary,
  MaxRevisionsExceededError,
} from "../src/lib/deliverable-workflow";

describe("Deliverable Approval Workflow & Revision Cycles", () => {
  describe("createDeliverableAsset", () => {
    it("creates a draft deliverable asset with default values", () => {
      const asset = createDeliverableAsset({
        milestoneId: "ms_101",
        title: "Personalized Workout Video Plan",
        description: "10 video modules recorded by instructor",
        maxRevisionsAllowed: 3,
      });

      expect(asset.id).toBeDefined();
      expect(asset.status).toBe("draft");
      expect(asset.currentVersion).toBe(0);
      expect(asset.versions.length).toBe(0);
      expect(asset.maxRevisionsAllowed).toBe(3);
    });

    it("creates deliverable with initial version v1.0 when assetUrl is provided", () => {
      const asset = createDeliverableAsset({
        milestoneId: "ms_101",
        title: "Personalized Workout Video Plan",
        initialAssetUrl: "https://assets.studiopilot.com/videos/v1.mp4",
        submittedBy: "staff_coach_sarah",
        notes: "First initial draft of routine",
      });

      expect(asset.status).toBe("submitted");
      expect(asset.currentVersion).toBe(1);
      expect(asset.versions.length).toBe(1);
      expect(asset.versions[0].versionString).toBe("v1.0");
      expect(asset.versions[0].assetUrl).toBe("https://assets.studiopilot.com/videos/v1.mp4");
    });
  });

  describe("submitDeliverableVersion & Revision Tracking", () => {
    it("submits subsequent revisions with incrementing version numbers (v2.0, v3.0)", () => {
      let asset = createDeliverableAsset({
        milestoneId: "ms_101",
        title: "Custom Diet & Macro Guide",
        initialAssetUrl: "https://assets.studiopilot.com/doc/v1.pdf",
        submittedBy: "staff_1",
      });

      expect(asset.currentVersion).toBe(1);

      asset = submitDeliverableVersion(asset, {
        assetUrl: "https://assets.studiopilot.com/doc/v2.pdf",
        submittedBy: "staff_1",
        notes: "Adjusted calorie goals for cardio days",
      });

      expect(asset.currentVersion).toBe(2);
      expect(asset.versions.length).toBe(2);
      expect(asset.versions[1].versionString).toBe("v2.0");
      expect(asset.status).toBe("submitted");

      asset = submitDeliverableVersion(asset, {
        assetUrl: "https://assets.studiopilot.com/doc/v3.pdf",
        submittedBy: "staff_1",
        notes: "Final recipe substitutions included",
      });

      expect(asset.currentVersion).toBe(3);
      expect(asset.versions[2].versionString).toBe("v3.0");
    });

    it("enforces max revision limit and throws MaxRevisionsExceededError", () => {
      let asset = createDeliverableAsset({
        milestoneId: "ms_101",
        title: "Custom Macro Guide",
        maxRevisionsAllowed: 2, // Only 2 versions allowed
        initialAssetUrl: "https://assets.studiopilot.com/doc/v1.pdf",
        submittedBy: "staff_1",
      });

      asset = submitDeliverableVersion(asset, {
        assetUrl: "https://assets.studiopilot.com/doc/v2.pdf",
        submittedBy: "staff_1",
      });

      expect(asset.currentVersion).toBe(2);

      // Attempting 3rd version exceeds limit of 2
      expect(() =>
        submitDeliverableVersion(asset, {
          assetUrl: "https://assets.studiopilot.com/doc/v3.pdf",
          submittedBy: "staff_1",
        })
      ).toThrow(MaxRevisionsExceededError);
    });

    it("blocks submitting revisions for already approved deliverables", () => {
      let asset = createDeliverableAsset({
        milestoneId: "ms_101",
        title: "Final Program Document",
        initialAssetUrl: "https://assets.studiopilot.com/doc/v1.pdf",
        submittedBy: "staff_1",
      });

      asset = approveDeliverable(asset, {
        approvedBy: "client_1",
        approvedByName: "Jane Doe",
      });

      expect(() =>
        submitDeliverableVersion(asset, {
          assetUrl: "https://assets.studiopilot.com/doc/v2.pdf",
          submittedBy: "staff_1",
        })
      ).toThrow("Cannot submit a new revision for an already approved deliverable");
    });
  });

  describe("Feedback, Change Requests & Approvals", () => {
    it("adds feedback comments from clients and instructors", () => {
      let asset = createDeliverableAsset({
        milestoneId: "ms_101",
        title: "Posture Video",
        initialAssetUrl: "https://assets.studiopilot.com/video/v1.mp4",
        submittedBy: "staff_1",
      });

      asset = addDeliverableFeedback(asset, {
        authorId: "client_1",
        authorName: "Jane Doe",
        authorRole: "client",
        comment: "The lighting in exercise #3 is a bit dim.",
      });

      expect(asset.feedback.length).toBe(1);
      expect(asset.feedback[0].authorRole).toBe("client");
      expect(asset.feedback[0].comment).toContain("lighting in exercise #3");
    });

    it("throws error on empty feedback comment", () => {
      const asset = createDeliverableAsset({ milestoneId: "ms_1", title: "Test" });
      expect(() =>
        addDeliverableFeedback(asset, {
          authorId: "c1",
          authorName: "Jane",
          authorRole: "client",
          comment: "   ",
        })
      ).toThrow("Feedback comment cannot be empty");
    });

    it("requests changes and updates status to 'changes_requested'", () => {
      let asset = createDeliverableAsset({
        milestoneId: "ms_101",
        title: "Pilates Routine Audio Track",
        initialAssetUrl: "https://assets.studiopilot.com/audio/v1.mp3",
        submittedBy: "staff_1",
      });

      asset = requestDeliverableChanges(asset, {
        requestedBy: "client_1",
        requestedByName: "Jane Doe",
        changeComments: "Please increase the voiceover volume over the background music.",
      });

      expect(asset.status).toBe("changes_requested");
      expect(asset.feedback.length).toBe(1);
      expect(asset.feedback[0].comment).toContain("[Revision Request]");
    });

    it("approves deliverable and records signatory information", () => {
      let asset = createDeliverableAsset({
        milestoneId: "ms_101",
        title: "Reformer Workout Routine",
        initialAssetUrl: "https://assets.studiopilot.com/doc/v1.pdf",
        submittedBy: "staff_1",
      });

      asset = approveDeliverable(asset, {
        approvedBy: "client_1",
        approvedByName: "Jane Doe",
        clientSignatureProof: "SIG_JANE_DOE_DIGITAL_12345",
        approvalNotes: "Looks great, ready for the semester!",
      });

      expect(asset.status).toBe("approved");
      expect(asset.approvedBy).toBe("Jane Doe");
      expect(asset.approvedAt).toBeDefined();
      expect(asset.clientSignatureProof).toBe("SIG_JANE_DOE_DIGITAL_12345");
      expect(asset.feedback.some((f) => f.comment.includes("[Approval Notes]"))).toBe(true);
    });

    it("blocks approval of draft assets without submitted versions", () => {
      const asset = createDeliverableAsset({
        milestoneId: "ms_101",
        title: "Empty Asset",
      });

      expect(() =>
        approveDeliverable(asset, {
          approvedBy: "c1",
          approvedByName: "Jane",
        })
      ).toThrow("Cannot approve deliverable without any submitted versions");
    });

    it("rejects deliverable with reason", () => {
      let asset = createDeliverableAsset({
        milestoneId: "ms_101",
        title: "Incompatible Equipment Plan",
        initialAssetUrl: "https://assets.studiopilot.com/doc/v1.pdf",
        submittedBy: "staff_1",
      });

      asset = rejectDeliverable(asset, {
        rejectedBy: "client_1",
        rejectedByName: "Jane Doe",
        reason: "Client does not have the required reformer machine at home.",
      });

      expect(asset.status).toBe("rejected");
      expect(asset.rejectionReason).toContain("does not have the required reformer");
    });

    it("generates deliverable audit summary accurately", () => {
      let asset = createDeliverableAsset({
        milestoneId: "ms_101",
        title: "12-Week Routine Plan",
        maxRevisionsAllowed: 4,
        initialAssetUrl: "https://assets.studiopilot.com/doc/v1.pdf",
        submittedBy: "staff_1",
      });

      asset = submitDeliverableVersion(asset, {
        assetUrl: "https://assets.studiopilot.com/doc/v2.pdf",
        submittedBy: "staff_1",
      });

      const summary = getDeliverableAuditSummary(asset);
      expect(summary.totalVersions).toBe(2);
      expect(summary.remainingRevisions).toBe(2); // 4 - 2 = 2
      expect(summary.isApproved).toBe(false);
    });
  });
});
