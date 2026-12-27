import { EventEmitter } from 'events';
import {
  MissionExecutionState,
  MissionExecutionResult,
  MissionExecutionPolicy,
} from '../../contracts/imission_execution_orchestrator';
import { MissionExecutionPlan, MissionTask } from '../../contracts/imission_decomposition';
import { IWorkerDispatcher } from '../../contracts/iworker_dispatcher';
import { ReadyTaskQueue } from './ready_task_queue';
import { TaskScheduler } from './task_scheduler';
import { IEventStore } from '../../contracts/ievent_store';
import { VerificationPipeline } from '../verification/verification_pipeline';
import { CollaborationEngine } from '../collaboration/collaboration_engine';
import { WorkspaceEngine } from '../workspace/workspace_engine';
import { WorkforceRepository } from '../../contracts/iworkforce_repository';

export class MissionExecutionOrchestrator extends EventEmitter {
  private states = new Map<string, MissionExecutionState>();
  private activeExecutions = new Set<string>();
  private verificationPipeline: VerificationPipeline;
  private plans = new Map<string, MissionExecutionPlan>();
  private reportsByMission = new Map<string, Record<string, any>>();
  private reviewRepairAttempts = new Map<string, number>();
  private readonly defaultMaxReviewRepairAttempts = 3;
  private policies = new Map<string, MissionExecutionPolicy>();
  private reviewRunner?: (request: { taskId: string; missionId: string; reviewerId: string; developerId: string; workspacePath: string; goal: string }) => Promise<{ approved: boolean; feedback: string; raw: string }>;
  private defaultPolicy: MissionExecutionPolicy = {
    maxParallelWorkers: 3,
    maxTaskRetries: 2,
    // See ReasoningCoordinator's matching comment / ADR-0012 (M29.1 Fix #3): 60s was measured to
    // be unrealistic for real Claude Code CLI latency on complex prompts (~125s observed for a
    // genuine architecture-generation call). This value now actually reaches the real reasoning
    // call via WorkerExecutionEngine -> ReasoningRequest.timeoutMs (previously silently discarded).
    timeoutMs: 240000,
    autoRetryOnFailure: true,
  };

  constructor(
    private dispatcher: IWorkerDispatcher,
    private eventStore?: IEventStore,
    verificationPipeline?: VerificationPipeline,
    private collaborationEngine?: CollaborationEngine,
    private workspaceEngine?: WorkspaceEngine,
    private workforceRepository?: WorkforceRepository
  ) {
    super();
    this.verificationPipeline = verificationPipeline || new VerificationPipeline(eventStore);
  }

  async executeMissionPlan(
    plan: MissionExecutionPlan,
    policyConfig?: Partial<MissionExecutionPolicy>
  ): Promise<MissionExecutionResult> {
    const policy: MissionExecutionPolicy = { ...this.defaultPolicy, ...policyConfig };
    policy.workspacePath = plan.workspacePath || policy.workspacePath;
    policy.projectId = plan.projectId || policy.projectId;
    const missionId = plan.missionId;
    this.policies.set(missionId, policy);

    const state: MissionExecutionState = {
      missionId,
      planId: plan.planId,
      status: 'EXECUTING',
      completedTaskIds: [],
      failedTaskIds: [],
      runningTaskIds: [],
      pendingTaskIds: plan.tasks.map((t) => t.id),
      startTime: new Date().toISOString(),
    };

    this.states.set(missionId, state);
    this.plans.set(missionId, plan);
    this.activeExecutions.add(missionId);

    await Promise.all(plan.tasks.map((task) => this.persistTask(task, missionId, plan.projectId)));

    this.emitEvent('MissionExecutionStarted', missionId, {
      planId: plan.planId,
      totalTasks: plan.tasks.length,
      batchCount: plan.executionBatches.length,
    });

    const readyQueue = new ReadyTaskQueue();
    readyQueue.initializeFromPlan(plan);

    const scheduler = new TaskScheduler(this.dispatcher);
    const completedSet = new Set<string>();
    const reports: Record<string, any> = {};
    this.reportsByMission.set(missionId, reports);

    try {
      // Topological batch / ready queue iteration
      while (completedSet.size < plan.tasks.length && this.activeExecutions.has(missionId)) {
        const readyTasks = readyQueue.getReadyTasks();
        if (readyTasks.length === 0 && state.runningTaskIds.length === 0) {
          // Deadlock or unresolvable failure
          break;
        }

        const batchToRun: MissionTask[] = [];
        while (
          readyQueue.getReadyTasksCount() > 0 &&
          state.runningTaskIds.length + batchToRun.length < policy.maxParallelWorkers
        ) {
          const task = readyQueue.popNextReadyTask();
          if (task) batchToRun.push(task);
        }

        if (batchToRun.length === 0 && state.runningTaskIds.length > 0) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          continue;
        }

        // Execute batch in parallel
        const promises = batchToRun.map(async (task) => {
          state.pendingTaskIds = state.pendingTaskIds.filter((id) => id !== task.id);
          state.runningTaskIds.push(task.id);
          await this.persistTask(task, missionId, plan.projectId, 'RUNNING');

          this.emitEvent('TaskExecutionStarted', task.id, {
            missionId,
            workerId: task.assignedWorkerId,
          });
          if (task.assignedWorkerId && this.collaborationEngine) {
            this.collaborationEngine.getOwnershipManager().assignOwner(task.id, task.assignedWorkerId);
          }

          let attempt = 0;
          let taskSuccess = false;
          let lastReport: any;
          let lastVerification: any;

          while (attempt <= policy.maxTaskRetries && !taskSuccess) {
            attempt++;
            const taskWorktree = this.workspaceEngine?.createTaskWorktree(plan.workspacePath || '', task.assignedWorkerId || 'unassigned', missionId);
            const executionWorkspacePath = taskWorktree?.worktreePath || plan.workspacePath || policy.workspacePath;
            const handoff: Record<string, any> = {};
            for (const dependencyId of task.dependencies) {
              const dependencyReport = reports[dependencyId];
              if (dependencyReport) {
                handoff[dependencyId] = {
                  workerId: dependencyReport.workerId,
                  summary: dependencyReport.summary,
                  filesCreated: dependencyReport.filesCreated,
                  filesModified: dependencyReport.filesModified,
                };
              }
            }
            if (lastVerification && !lastVerification.success) {
              handoff.verificationFailure = {
                qualityScore: lastVerification.qualityScore,
                errors: lastVerification.errors,
                warnings: lastVerification.warnings,
                instruction: 'Repair the verification failures before repeating the task. Inspect the existing files first; do not overwrite working code blindly.',
              };
            }
            const res = await scheduler.scheduleTask(task, missionId, {
              ...policy,
              workspacePath: executionWorkspacePath,
              contextPackage: Object.keys(handoff).length > 0 ? handoff : undefined,
            });
            lastReport = res.report;

            if (res.success && res.report?.status === 'COMPLETED') {
              // Run Verification Pipeline on the real workspace this task actually ran in.
              const workspacePath = res.report.workspacePath || './.se_workspaces';
              const vResult = await this.verificationPipeline.verify({
                taskId: task.id,
                missionId,
                workspacePath,
                artifacts: res.report.artifacts,
              });
              lastVerification = vResult;

              if (vResult.success) {
                if (taskWorktree && this.workspaceEngine) {
                  const merge = this.workspaceEngine.commitAndMergeTaskWorktree(plan.workspacePath!, taskWorktree.worktreeId, `SE-OS: complete ${task.id}`);
                  taskSuccess = merge.success;
                  if (!merge.success && lastReport) lastReport.summary += ` [Git merge failed: ${merge.error}]`;
                } else {
                  taskSuccess = true;
                }
              } else {
                if (lastReport) {
                  lastReport.summary += ` [Verification Failed: ${vResult.errors.join(', ')}]`;
                }
                if (attempt <= policy.maxTaskRetries && policy.autoRetryOnFailure) {
                  await new Promise((res) => setTimeout(res, 100 * attempt));
                }
              }
              if (!taskSuccess && taskWorktree && this.workspaceEngine) {
                this.workspaceEngine.removeTaskWorktree(plan.workspacePath!, taskWorktree.worktreeId);
              }
            } else if (attempt <= policy.maxTaskRetries && policy.autoRetryOnFailure) {
              if (taskWorktree && this.workspaceEngine) this.workspaceEngine.removeTaskWorktree(plan.workspacePath!, taskWorktree.worktreeId);
              await new Promise((res) => setTimeout(res, 100 * attempt));
            } else if (taskWorktree && this.workspaceEngine) {
              this.workspaceEngine.removeTaskWorktree(plan.workspacePath!, taskWorktree.worktreeId);
            }
          }

          state.runningTaskIds = state.runningTaskIds.filter((id) => id !== task.id);
          // Real verification data is attached alongside the execution report (not folded into
          // its typed shape) so the final project report can honestly surface what was actually
          // checked, without widening ExecutionReport's contract for a field only this orchestrator
          // produces.
          reports[task.id] = lastReport ? { ...lastReport, verification: lastVerification } : lastReport;

          if (taskSuccess) {
            // Make hand-off visible to the team. Review requests are recorded, but verification
            // is also a gate: a real reviewer reads the workspace before downstream work unlocks.
            const reviewer = plan.tasks.find(
              (candidate) => candidate.requiredCapability === 'QA' && candidate.assignedWorkerId && candidate.assignedWorkerId !== task.assignedWorkerId
            );
            let reviewApproved = true;
            if (this.collaborationEngine && task.assignedWorkerId && reviewer?.assignedWorkerId) {
              await this.collaborationEngine.requestReview(task.id, task.assignedWorkerId, reviewer.assignedWorkerId, missionId);
              if (this.reviewRunner) {
                const review = await this.reviewRunner({
                  taskId: task.id,
                  missionId,
                  reviewerId: reviewer.assignedWorkerId,
                  developerId: task.assignedWorkerId,
                  workspacePath: plan.workspacePath || policy.workspacePath || '',
                  goal: task.description || task.title,
                });
                if (review.approved) {
                  await this.collaborationEngine.approveReview(task.id, reviewer.assignedWorkerId, missionId, review.feedback);
                } else {
                  await this.collaborationEngine.rejectReview(task.id, reviewer.assignedWorkerId, missionId, review.feedback);
                }
                reviewApproved = this.collaborationEngine.getReviewWorkflow().getReview(task.id)?.status === 'APPROVED';
              }
            }
            if (!reviewApproved) {
              task.status = 'FAILED';
              await this.persistTask(task, missionId, plan.projectId, 'FAILED');
              // A rejected review that exhausted retryTaskAfterReview's own repair attempts
              // already recorded this task as failed there (see its own duplicate guard) before
              // this awaited rejectReview() call returned — do not double-count it here.
              if (!state.failedTaskIds.includes(task.id)) state.failedTaskIds.push(task.id);
              this.emitEvent('TaskReviewGateFailed', task.id, { missionId, reviewerId: reviewer?.assignedWorkerId });
              return;
            }

            task.status = 'COMPLETED';
            await this.persistTask(task, missionId, plan.projectId, 'COMPLETED');
            // A rejected-then-repaired review already recorded this task as completed inside
            // retryTaskAfterReview (see TaskAutoRepaired) before the awaited rejectReview() call
            // above returned — do not double-count it here, or allCompleted's length check below
            // silently miscounts the mission as unfinished even though every task really succeeded.
            if (!state.completedTaskIds.includes(task.id)) state.completedTaskIds.push(task.id);
            completedSet.add(task.id);

            this.emitEvent('TaskExecutionCompleted', task.id, {
              missionId,
              workerId: task.assignedWorkerId,
            });

            if (this.collaborationEngine && task.assignedWorkerId) {
              for (const downstream of plan.tasks.filter((candidate) => candidate.dependencies.includes(task.id))) {
                if (!downstream.assignedWorkerId || downstream.assignedWorkerId === task.assignedWorkerId) continue;
                await this.collaborationEngine.sendMessage({
                  id: `msg-done-${task.id}-${downstream.id}`,
                  senderId: task.assignedWorkerId,
                  senderRole: 'Engineer',
                  recipientId: downstream.assignedWorkerId,
                  messageType: 'TASK_COMPLETION',
                  missionId,
                  taskId: task.id,
                  summary: `Task ${task.id} completed; output is available in the shared workspace for ${downstream.id}.`,
                  payload: { filesCreated: lastReport?.filesCreated || [], filesModified: lastReport?.filesModified || [] },
                  timestamp: new Date().toISOString(),
                });
              }
            }

            // Unlock downstream ready tasks
            readyQueue.unlockReadyTasks(plan, completedSet);
          } else {
            task.status = 'FAILED';
            await this.persistTask(task, missionId, plan.projectId, 'FAILED');
            state.failedTaskIds.push(task.id);

            this.emitEvent('TaskExecutionFailed', task.id, {
              missionId,
              workerId: task.assignedWorkerId,
              reason: lastReport?.summary || 'Task execution failed',
            });
          }
        });

        await Promise.all(promises);

        // ConflictDetector existed but had no caller anywhere in the codebase — parallel-file-edit
        // warnings were computed by nothing. Feed it the files each task in this wave *actually*
        // touched (from its execution report) rather than a speculative pre-declared file list,
        // since MissionTask has no such field and the report is ground truth.
        if (this.collaborationEngine) {
          const activeTasks = batchToRun
            .map((task) => {
              const report = reports[task.id];
              const targetFiles = [...(report?.filesCreated || []), ...(report?.filesModified || [])];
              return { id: task.id, targetFiles, assignedWorkerId: task.assignedWorkerId };
            })
            .filter((entry) => entry.targetFiles.length > 0);
          const conflicts = this.collaborationEngine.getConflictDetector().detectConflicts(activeTasks);
          for (const warning of conflicts) {
            this.emitEvent('TaskConflictDetected', warning.taskId, warning);
          }
        }

        // Do not leave dependent workers looking idle after an upstream failure. Propagate a
        // truthful BLOCKED state through the dependency graph so the CEO sees why they did not
        // start and can retry/continue the right task instead of assuming a process crashed.
        if (state.failedTaskIds.length > 0) {
          const blockedBy = new Set(state.failedTaskIds);
          let changed = true;
          while (changed) {
            changed = false;
            for (const candidate of plan.tasks) {
              if (candidate.status === 'COMPLETED' || candidate.status === 'FAILED' || candidate.status === 'BLOCKED') continue;
              if (candidate.dependencies.some((dependencyId) => blockedBy.has(dependencyId))) {
                candidate.status = 'BLOCKED';
                state.pendingTaskIds = state.pendingTaskIds.filter((id) => id !== candidate.id);
                blockedBy.add(candidate.id);
                changed = true;
                await this.persistTask(candidate, missionId, plan.projectId, 'BLOCKED');
                this.emitEvent('TaskBlocked', candidate.id, {
                  missionId,
                  blockedBy: candidate.dependencies.filter((dependencyId) => blockedBy.has(dependencyId)),
                  reason: 'A required upstream task failed.',
                });
              }
            }
          }
        }

        // If any task failed and we have no remaining path forward
        if (state.failedTaskIds.length > 0 && readyQueue.getReadyTasksCount() === 0 && state.runningTaskIds.length === 0) {
          break;
        }
      }

      state.endTime = new Date().toISOString();
      const allCompleted = state.completedTaskIds.length === plan.tasks.length;

      if (allCompleted) {
        state.status = 'COMPLETED';
        this.emitEvent('MissionExecutionCompleted', missionId, {
          completedCount: state.completedTaskIds.length,
        });
      } else {
        state.status = 'FAILED';
      }

      this.activeExecutions.delete(missionId);
      return {
        success: allCompleted,
        state,
        reports,
      };
    } catch (err: any) {
      state.status = 'FAILED';
      state.endTime = new Date().toISOString();
      this.activeExecutions.delete(missionId);

      return {
        success: false,
        state,
        reports,
        error: err.message,
      };
    }
  }

  cancelExecution(missionId: string): boolean {
    if (this.activeExecutions.has(missionId)) {
      this.activeExecutions.delete(missionId);
      const state = this.states.get(missionId);
      if (state) {
        state.status = 'CANCELLED';
        state.endTime = new Date().toISOString();
      }
      this.emitEvent('MissionExecutionCancelled', missionId, {});
      return true;
    }
    return false;
  }

  getState(missionId: string): MissionExecutionState | undefined {
    return this.states.get(missionId);
  }

  setDispatcher(dispatcher: IWorkerDispatcher): void {
    this.dispatcher = dispatcher;
  }

  getDispatcher(): IWorkerDispatcher {
    return this.dispatcher;
  }

  setReviewRunner(runner: (request: { taskId: string; missionId: string; reviewerId: string; developerId: string; workspacePath: string; goal: string }) => Promise<{ approved: boolean; feedback: string; raw: string }>): void {
    this.reviewRunner = runner;
  }

  /** Reopens a rejected review as a real worker execution, then runs verification again. */
  async retryTaskAfterReview(taskId: string, reviewerId: string, missionId: string, feedback: string): Promise<void> {
    const plan = this.plans.get(missionId);
    const task = plan?.tasks.find((candidate) => candidate.id === taskId);
    const state = this.states.get(missionId);
    if (!plan || !task || !state) return;

    const repairKey = `${missionId}:${taskId}`;
    const attempts = (this.reviewRepairAttempts.get(repairKey) || 0) + 1;
    this.reviewRepairAttempts.set(repairKey, attempts);
    const maxAttempts = this.policies.get(missionId)?.maxReviewRepairAttempts ?? this.defaultMaxReviewRepairAttempts;
    if (attempts > maxAttempts) {
      task.status = 'FAILED';
      if (!state.failedTaskIds.includes(taskId)) state.failedTaskIds.push(taskId);
      this.emitEvent('TaskAutoRepairBlocked', taskId, {
        missionId,
        reviewerId,
        attempts: attempts - 1,
        reason: `Maximum review repair attempts (${maxAttempts}) reached`,
      });
      return;
    }

    // A repair attempt is a real code change and must go through the same real isolation as the
    // original attempt (a fresh worktree, merged only on success) — writing straight into
    // plan.workspacePath here (as this used to) bypassed that entirely: the repaired files landed
    // directly in the shared main checkout, uncommitted, with no worktree and no merge. That left
    // the main checkout permanently dirty after any repair, which then made a completely
    // unrelated LATER task's legitimate worktree merge fail with a real
    // "local changes would be overwritten" Git error the moment it touched an overlapping file —
    // discovered via a real end-to-end run, not a unit test (see review_repair_loop.test.ts, which
    // never exercised this because its plans aren't backed by a real Git repo).
    const taskWorktree = this.workspaceEngine?.createTaskWorktree(plan.workspacePath || '', task.assignedWorkerId || 'unassigned', missionId);
    const executionWorkspacePath = taskWorktree?.worktreePath || plan.workspacePath;

    const scheduler = new TaskScheduler(this.dispatcher);
    const result = await scheduler.scheduleTask(task, missionId, {
      ...(this.policies.get(missionId) || this.defaultPolicy),
      workspacePath: executionWorkspacePath,
      projectId: plan.projectId,
      contextPackage: {
        reviewFeedback: feedback,
        reviewerId,
        instruction: 'Apply the reviewer feedback, preserve correct existing work, and return the repaired implementation.',
      },
    });
    const report = result.report;
    const verification = report?.workspacePath
      ? await this.verificationPipeline.verify({ taskId, missionId, workspacePath: report.workspacePath, artifacts: report.artifacts })
      : undefined;
    this.reportsByMission.get(missionId)![taskId] = report ? { ...report, verification } : report;

    const discardWorktree = () => {
      if (taskWorktree && this.workspaceEngine) this.workspaceEngine.removeTaskWorktree(plan.workspacePath!, taskWorktree.worktreeId);
    };

    if (result.success && report?.status === 'COMPLETED' && verification?.success) {
      const review = this.reviewRunner
        ? await this.reviewRunner({ taskId, missionId, reviewerId, developerId: task.assignedWorkerId || 'unknown', workspacePath: executionWorkspacePath || '', goal: task.description || task.title })
        : { approved: true, feedback: 'Auto-repair passed verification.', raw: '' };
      if (review.approved) {
        // Only now — after the reviewer actually approved the repair — merge it into the shared
        // workspace, exactly like the original (non-repair) execution path does.
        const merge = taskWorktree && this.workspaceEngine
          ? this.workspaceEngine.commitAndMergeTaskWorktree(plan.workspacePath!, taskWorktree.worktreeId, `SE-OS: repair ${taskId} (attempt ${attempts})`)
          : { success: true };
        if (merge.success) {
          task.status = 'COMPLETED';
          await this.persistTask(task, missionId, plan.projectId, 'COMPLETED');
          if (!state.completedTaskIds.includes(taskId)) state.completedTaskIds.push(taskId);
          state.failedTaskIds = state.failedTaskIds.filter((id) => id !== taskId);
          await this.collaborationEngine?.approveReview(taskId, reviewerId, missionId, review.feedback);
          this.emitEvent('TaskAutoRepaired', taskId, { missionId, reviewerId, feedback: review.feedback, attempt: attempts });
        } else {
          discardWorktree();
          task.status = 'FAILED';
          await this.persistTask(task, missionId, plan.projectId, 'FAILED');
          if (!state.failedTaskIds.includes(taskId)) state.failedTaskIds.push(taskId);
          this.emitEvent('TaskAutoRepairFailed', taskId, { missionId, reviewerId, errors: [merge.error || 'Git merge failed after approved repair'] });
        }
      } else {
        discardWorktree();
        // rejectReview invokes the same repair handler again, bounded by maxReviewRepairAttempts.
        await this.collaborationEngine?.rejectReview(taskId, reviewerId, missionId, review.feedback);
        const recovered = this.collaborationEngine?.getReviewWorkflow().getReview(taskId)?.status === 'APPROVED';
        if (!recovered) {
          task.status = 'FAILED';
          await this.persistTask(task, missionId, plan.projectId, 'FAILED');
          if (!state.failedTaskIds.includes(taskId)) state.failedTaskIds.push(taskId);
        }
        this.emitEvent('TaskAutoRepairReviewRejected', taskId, { missionId, reviewerId, feedback: review.feedback, attempt: attempts });
      }
    } else {
      discardWorktree();
      task.status = 'FAILED';
      await this.persistTask(task, missionId, plan.projectId, 'FAILED');
      if (!state.failedTaskIds.includes(taskId)) state.failedTaskIds.push(taskId);
      this.emitEvent('TaskAutoRepairFailed', taskId, { missionId, reviewerId, errors: verification?.errors || [result.error || 'worker execution failed'] });
    }
  }

  private emitEvent(eventType: string, aggregateId: string, payload: any): void {
    const evt = {
      eventId: `evt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      aggregateId,
      eventType,
      version: 1,
      timestamp: new Date().toISOString(),
      actorId: 'MissionExecutionOrchestrator',
      payload,
    };
    this.emit(eventType, evt);
    if (this.eventStore) {
      this.eventStore.append(evt).catch(() => {});
    }
  }

  private async persistTask(task: MissionTask, missionId: string, projectId?: string, status = task.status): Promise<void> {
    try {
      await this.workforceRepository?.upsertTask({
        taskId: task.id,
        projectId,
        missionId,
        workerId: task.assignedWorkerId,
        status,
        title: task.title,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // SQLite availability is observability, not the execution gate.
    }
  }
}
