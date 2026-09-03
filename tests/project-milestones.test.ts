import { describe, it, expect } from "vitest";
import {
  transitionMilestoneState,
  isValidMilestoneTransition,
  InvalidMilestoneTransitionError,
  calculateProjectHealth,
} from "../src/lib/milestone-state-machine";
import { ProjectMilestone } from "../src/lib/types";

describe("Project Milestone State Machine & Health Indicators", () => {
  const createSampleMilestone = (overrides?: Partial<ProjectMilestone>): ProjectMilestone => ({
    id: "ms_101",
    projectId: "proj_abc",
    title: "10-Week Pilates Transformation Program",
    state: "brief",
    assignedStaffId: "staff_1",
    kickoffDate: "2026-08-01",
    targetDeliveryDate: "2026-10-10",
    estimatedHours: 40,
    budgetCents: 200000, // KES 2,000.00
    deliverablesCount: 3,
    approvedDeliverablesCount: 0,
    history: [],
    createdAt: "2026-08-01T00:00:00Z",
    updatedAt: "2026-08-01T00:00:00Z",
    ...overrides,
  });

  describe("isValidMilestoneTransition", () => {
    it("permits valid linear progression transitions", () => {
      expect(isValidMilestoneTransition("brief", "in_progress")).toBe(true);
      expect(isValidMilestoneTransition("in_progress", "review")).toBe(true);
      expect(isValidMilestoneTransition("review", "approved")).toBe(true);
      expect(isValidMilestoneTransition("approved", "completed")).toBe(true);
      expect(isValidMilestoneTransition("completed", "archived")).toBe(true);
    });

    it("permits valid revision/rollback transitions", () => {
      expect(isValidMilestoneTransition("review", "in_progress")).toBe(true);
      expect(isValidMilestoneTransition("approved", "in_progress")).toBe(true);
      expect(isValidMilestoneTransition("in_progress", "brief")).toBe(true);
    });

    it("permits identity transitions (no-op)", () => {
      expect(isValidMilestoneTransition("in_progress", "in_progress")).toBe(true);
    });

    it("rejects illegal skip jumps", () => {
      expect(isValidMilestoneTransition("brief", "completed")).toBe(false);
      expect(isValidMilestoneTransition("brief", "approved")).toBe(false);
      expect(isValidMilestoneTransition("review", "completed")).toBe(false);
      expect(isValidMilestoneTransition("completed", "in_progress")).toBe(false);
    });
  });

  describe("transitionMilestoneState Transitions & Guards", () => {
    it("successfully transitions brief -> in_progress when staff is assigned", () => {
      const milestone = createSampleMilestone({ state: "brief", assignedStaffId: "staff_1" });
      const updated = transitionMilestoneState({
        milestone,
        targetState: "in_progress",
        actorId: "user_manager",
        reason: "Kickoff meeting held",
      });

      expect(updated.state).toBe("in_progress");
      expect(updated.history.length).toBe(1);
      expect(updated.history[0].fromState).toBe("brief");
      expect(updated.history[0].toState).toBe("in_progress");
      expect(updated.history[0].changedBy).toBe("user_manager");
      expect(updated.history[0].reason).toBe("Kickoff meeting held");
    });

    it("blocks brief -> in_progress if assignedStaffId is missing", () => {
      const milestone = createSampleMilestone({ state: "brief", assignedStaffId: undefined });
      expect(() =>
        transitionMilestoneState({
          milestone,
          targetState: "in_progress",
          actorId: "user_manager",
        })
      ).toThrow(InvalidMilestoneTransitionError);
    });

    it("successfully transitions in_progress -> review when deliverables exist", () => {
      const milestone = createSampleMilestone({ state: "in_progress", deliverablesCount: 2 });
      const updated = transitionMilestoneState({
        milestone,
        targetState: "review",
        actorId: "staff_1",
      });

      expect(updated.state).toBe("review");
    });

    it("blocks in_progress -> review when deliverablesCount is 0", () => {
      const milestone = createSampleMilestone({ state: "in_progress", deliverablesCount: 0 });
      expect(() =>
        transitionMilestoneState({
          milestone,
          targetState: "review",
          actorId: "staff_1",
        })
      ).toThrow("Cannot submit milestone for review with zero deliverables");
    });

    it("successfully transitions review -> approved", () => {
      const milestone = createSampleMilestone({ state: "review", deliverablesCount: 2 });
      const updated = transitionMilestoneState({
        milestone,
        targetState: "approved",
        actorId: "client_lead",
        reason: "Approved by client sign-off",
      });

      expect(updated.state).toBe("approved");
    });

    it("successfully rolls back review -> in_progress when revisions requested", () => {
      const milestone = createSampleMilestone({ state: "review" });
      const updated = transitionMilestoneState({
        milestone,
        targetState: "in_progress",
        actorId: "client_lead",
        reason: "Requested adjustments to class pacing",
      });

      expect(updated.state).toBe("in_progress");
      expect(updated.history[0].toState).toBe("in_progress");
    });

    it("blocks approved -> completed if not all deliverables are approved", () => {
      const milestone = createSampleMilestone({
        state: "approved",
        deliverablesCount: 3,
        approvedDeliverablesCount: 2, // 1 pending
      });

      expect(() =>
        transitionMilestoneState({
          milestone,
          targetState: "completed",
          actorId: "user_manager",
        })
      ).toThrow("Cannot complete milestone until all deliverables are approved (2/3 approved)");
    });

    it("successfully transitions approved -> completed when all deliverables approved", () => {
      const milestone = createSampleMilestone({
        state: "approved",
        deliverablesCount: 3,
        approvedDeliverablesCount: 3,
      });

      const updated = transitionMilestoneState({
        milestone,
        targetState: "completed",
        actorId: "user_manager",
      });

      expect(updated.state).toBe("completed");
      expect(updated.completedDate).toBeDefined();
    });

    it("supports force override by admin", () => {
      const milestone = createSampleMilestone({
        state: "approved",
        deliverablesCount: 5,
        approvedDeliverablesCount: 0,
      });

      const updated = transitionMilestoneState({
        milestone,
        targetState: "completed",
        actorId: "super_admin",
        force: true,
      });

      expect(updated.state).toBe("completed");
    });

    it("throws error when actorId is missing", () => {
      const milestone = createSampleMilestone();
      expect(() =>
        transitionMilestoneState({
          milestone,
          targetState: "in_progress",
          actorId: "",
        })
      ).toThrow("actorId is required");
    });
  });

  describe("calculateProjectHealth", () => {
    it("returns 'completed' when all milestones are finished", () => {
      const milestones = [
        createSampleMilestone({ id: "ms1", state: "completed" }),
        createSampleMilestone({ id: "ms2", state: "completed" }),
      ];

      const health = calculateProjectHealth({
        totalBudgetCents: 100000,
        spentBudgetCents: 85000,
        estimatedHours: 20,
        loggedHours: 18,
        milestones,
      });

      expect(health.healthStatus).toBe("completed");
      expect(health.milestoneCompletionPercent).toBe(100);
      expect(health.insights[0]).toContain("completed successfully");
    });

    it("flags 'critical' status when budget is overrun (> 100%)", () => {
      const milestones = [
        createSampleMilestone({ id: "ms1", state: "in_progress" }),
        createSampleMilestone({ id: "ms2", state: "brief" }),
      ];

      const health = calculateProjectHealth({
        totalBudgetCents: 100000,
        spentBudgetCents: 125000, // 125% spent
        estimatedHours: 40,
        loggedHours: 35,
        milestones,
      });

      expect(health.healthStatus).toBe("critical");
      expect(health.budgetBurnRatePercent).toBe(125);
      expect(health.insights.some((i) => i.includes("Budget overrun"))).toBe(true);
    });

    it("flags 'critical' when deadline is passed with unfinished milestones", () => {
      const milestones = [createSampleMilestone({ id: "ms1", state: "in_progress" })];

      const health = calculateProjectHealth({
        totalBudgetCents: 100000,
        spentBudgetCents: 40000,
        estimatedHours: 40,
        loggedHours: 15,
        milestones,
        targetDeliveryDate: "2026-08-01",
        currentDate: "2026-08-15", // 14 days overdue
      });

      expect(health.healthStatus).toBe("critical");
      expect(health.scheduleVarianceDays).toBe(-14);
      expect(health.insights.some((i) => i.includes("past delivery deadline"))).toBe(true);
    });

    it("flags 'at_risk' when budget burn rate outpaces milestone completion by 25%+", () => {
      const milestones = [
        createSampleMilestone({ id: "ms1", state: "in_progress" }),
        createSampleMilestone({ id: "ms2", state: "brief" }),
        createSampleMilestone({ id: "ms3", state: "brief" }),
      ];

      const health = calculateProjectHealth({
        totalBudgetCents: 100000,
        spentBudgetCents: 70000, // 70% budget spent
        estimatedHours: 50,
        loggedHours: 30,
        milestones, // 0% completed
      });

      expect(health.healthStatus).toBe("at_risk");
      expect(health.insights.some((i) => i.includes("outpacing milestone progress"))).toBe(true);
    });

    it("flags 'at_risk' when logged hours exceed 125% of estimates", () => {
      const milestones = [createSampleMilestone({ id: "ms1", state: "in_progress" })];

      const health = calculateProjectHealth({
        totalBudgetCents: 100000,
        spentBudgetCents: 30000,
        estimatedHours: 20,
        loggedHours: 28, // 140% of estimated hours
        milestones,
      });

      expect(health.healthStatus).toBe("at_risk");
      expect(health.insights.some((i) => i.includes("exceeded estimate"))).toBe(true);
    });

    it("returns 'on_track' under healthy conditions", () => {
      const milestones = [
        createSampleMilestone({ id: "ms1", state: "completed" }),
        createSampleMilestone({ id: "ms2", state: "in_progress" }),
      ];

      const health = calculateProjectHealth({
        totalBudgetCents: 100000,
        spentBudgetCents: 45000,
        estimatedHours: 40,
        loggedHours: 18,
        milestones,
        targetDeliveryDate: "2026-09-30",
        currentDate: "2026-08-15",
      });

      expect(health.healthStatus).toBe("on_track");
      expect(health.insights.some((i) => i.includes("on track"))).toBe(true);
    });
  });
});
