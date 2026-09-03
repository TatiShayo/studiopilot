import {
  MilestoneState,
  MilestoneHistoryRecord,
  ProjectMilestone,
  ProjectHealthMetrics,
  ProjectHealthStatus,
} from "./types";

export class InvalidMilestoneTransitionError extends Error {
  public currentState: MilestoneState;
  public requestedState: MilestoneState;
  public reason: string;

  constructor(currentState: MilestoneState, requestedState: MilestoneState, reason: string) {
    super(`Cannot transition milestone from '${currentState}' to '${requestedState}': ${reason}`);
    this.name = "InvalidMilestoneTransitionError";
    this.currentState = currentState;
    this.requestedState = requestedState;
    this.reason = reason;
  }
}

export const ALLOWED_MILESTONE_TRANSITIONS: Record<MilestoneState, MilestoneState[]> = {
  brief: ["in_progress", "archived"],
  in_progress: ["review", "brief", "archived"],
  review: ["approved", "in_progress", "archived"],
  approved: ["completed", "in_progress", "archived"],
  completed: ["archived"],
  archived: ["brief", "in_progress", "review", "approved", "completed"],
};

export interface TransitionMilestoneParams {
  milestone: ProjectMilestone;
  targetState: MilestoneState;
  actorId: string;
  reason?: string;
  metadata?: Record<string, unknown>;
  force?: boolean;
}

export function isValidMilestoneTransition(
  currentState: MilestoneState,
  targetState: MilestoneState
): boolean {
  if (currentState === targetState) return true;
  const allowed = ALLOWED_MILESTONE_TRANSITIONS[currentState] || [];
  return allowed.includes(targetState);
}

export function transitionMilestoneState({
  milestone,
  targetState,
  actorId,
  reason,
  metadata,
  force = false,
}: TransitionMilestoneParams): ProjectMilestone {
  if (!actorId) {
    throw new Error("actorId is required to record state transition provenance");
  }

  const currentState = milestone.state;

  if (currentState === targetState) {
    return milestone;
  }

  if (!isValidMilestoneTransition(currentState, targetState)) {
    throw new InvalidMilestoneTransitionError(
      currentState,
      targetState,
      `State '${targetState}' is not in the allowed forward/rollback path for '${currentState}'`
    );
  }

  if (!force) {
    // State Guard: brief -> in_progress requires assigned staff and kickoff
    if (currentState === "brief" && targetState === "in_progress") {
      if (!milestone.assignedStaffId) {
        throw new InvalidMilestoneTransitionError(
          currentState,
          targetState,
          "Cannot start progress without an assigned staff member / instructor"
        );
      }
    }

    // State Guard: in_progress -> review requires deliverables or at least 1 deliverable submitted
    if (currentState === "in_progress" && targetState === "review") {
      if (milestone.deliverablesCount <= 0) {
        throw new InvalidMilestoneTransitionError(
          currentState,
          targetState,
          "Cannot submit milestone for review with zero deliverables attached"
        );
      }
    }

    // State Guard: approved -> completed requires all deliverables approved
    if (currentState === "approved" && targetState === "completed") {
      if (milestone.approvedDeliverablesCount < milestone.deliverablesCount) {
        throw new InvalidMilestoneTransitionError(
          currentState,
          targetState,
          `Cannot complete milestone until all deliverables are approved (${milestone.approvedDeliverablesCount}/${milestone.deliverablesCount} approved)`
        );
      }
    }
  }

  const now = new Date().toISOString();
  const historyRecord: MilestoneHistoryRecord = {
    fromState: currentState,
    toState: targetState,
    changedAt: now,
    changedBy: actorId,
    reason: reason || `Transitioned from ${currentState} to ${targetState}`,
    metadata,
  };

  const updatedMilestone: ProjectMilestone = {
    ...milestone,
    state: targetState,
    completedDate: targetState === "completed" ? now : milestone.completedDate,
    history: [...(milestone.history || []), historyRecord],
    updatedAt: now,
  };

  return updatedMilestone;
}

export interface CalculateProjectHealthParams {
  totalBudgetCents: number;
  spentBudgetCents: number;
  estimatedHours: number;
  loggedHours: number;
  milestones: ProjectMilestone[];
  targetDeliveryDate?: string;
  currentDate?: string;
}

export function calculateProjectHealth({
  totalBudgetCents,
  spentBudgetCents,
  estimatedHours,
  loggedHours,
  milestones,
  targetDeliveryDate,
  currentDate = new Date().toISOString().split("T")[0],
}: CalculateProjectHealthParams): ProjectHealthMetrics {
  const insights: string[] = [];

  const safeTotalBudget = Math.max(0, totalBudgetCents);
  const safeSpentBudget = Math.max(0, spentBudgetCents);
  const budgetBurnRatePercent =
    safeTotalBudget > 0
      ? Math.round((safeSpentBudget / safeTotalBudget) * 100)
      : 0;

  const totalMilestones = milestones.length;
  const completedMilestones = milestones.filter(
    (m) => m.state === "completed" || m.state === "archived"
  ).length;
  const approvedMilestones = milestones.filter((m) => m.state === "approved").length;

  const milestoneCompletionPercent =
    totalMilestones > 0
      ? Math.round(((completedMilestones + approvedMilestones * 0.8) / totalMilestones) * 100)
      : 100;

  let timeElapsedPercent = 0;
  let scheduleVarianceDays = 0;

  if (targetDeliveryDate) {
    const startTimestamp = milestones[0]?.createdAt
      ? new Date(milestones[0].createdAt).getTime()
      : new Date().getTime() - 14 * 24 * 60 * 60 * 1000;
    const targetTimestamp = new Date(targetDeliveryDate).getTime();
    const currentTimestamp = new Date(currentDate).getTime();

    const totalDurationMs = Math.max(1, targetTimestamp - startTimestamp);
    const elapsedMs = currentTimestamp - startTimestamp;
    timeElapsedPercent = Math.min(100, Math.max(0, Math.round((elapsedMs / totalDurationMs) * 100)));

    const remainingMs = targetTimestamp - currentTimestamp;
    scheduleVarianceDays = Math.round(remainingMs / (1000 * 60 * 60 * 24));
  }

  let healthStatus: ProjectHealthStatus = "on_track";

  if (totalMilestones > 0 && completedMilestones === totalMilestones) {
    healthStatus = "completed";
    insights.push("All project milestones have been completed successfully.");
  } else {
    // Budget checks
    if (budgetBurnRatePercent > 100) {
      healthStatus = "critical";
      insights.push(`Budget overrun: Spent ${budgetBurnRatePercent}% of total allocated budget.`);
    } else if (budgetBurnRatePercent > 80 && milestoneCompletionPercent < 50) {
      healthStatus = "critical";
      insights.push(`Critical budget burn: ${budgetBurnRatePercent}% budget used but only ${milestoneCompletionPercent}% milestones completed.`);
    } else if (budgetBurnRatePercent > milestoneCompletionPercent + 25) {
      healthStatus = "at_risk";
      insights.push(`Budget burn rate (${budgetBurnRatePercent}%) is outpacing milestone progress (${milestoneCompletionPercent}%).`);
    }

    // Schedule checks
    if (targetDeliveryDate && scheduleVarianceDays < 0 && milestoneCompletionPercent < 100) {
      healthStatus = "critical";
      insights.push(`Project is past delivery deadline by ${Math.abs(scheduleVarianceDays)} day(s).`);
    } else if (targetDeliveryDate && scheduleVarianceDays <= 7 && milestoneCompletionPercent < 70) {
      if (healthStatus !== "critical") healthStatus = "at_risk";
      insights.push(`Deadline approaching in ${scheduleVarianceDays} day(s) with ${100 - milestoneCompletionPercent}% scope remaining.`);
    }

    // Hours logged checks
    if (estimatedHours > 0 && loggedHours > estimatedHours * 1.25) {
      if (healthStatus !== "critical") healthStatus = "at_risk";
      insights.push(`Logged hours (${loggedHours}h) exceeded estimate (${estimatedHours}h) by 25%+.`);
    }

    if (insights.length === 0) {
      insights.push("Project is progressing on track according to budget and schedule.");
    }
  }

  return {
    healthStatus,
    budgetBurnRatePercent,
    milestoneCompletionPercent,
    timeElapsedPercent,
    scheduleVarianceDays,
    insights,
  };
}
