import { IKernel } from '../contracts/ikernel';
import { ICompanyBus } from '../contracts/icompany_bus';
import { ISharedMemory } from '../contracts/ishared_memory';
import { IScheduler } from '../contracts/ischeduler';
import { IPluginRegistry } from '../contracts/iplugin_registry';
import { IEventStore } from '../contracts/ievent_store';
import { DIContainer } from '../infrastructure/di/di_container';
import { SqliteEventStore } from '../infrastructure/storage/sqlite_event_store';
import { SqliteSharedMemory } from '../infrastructure/storage/sqlite_shared_memory';
import { InMemoryCompanyBus } from '../application/company-bus/in_memory_company_bus';
import { SchedulerSkeleton } from '../application/scheduler/scheduler_skeleton';
import { PluginRegistry } from '../application/plugins/plugin_registry';
import { LocalProcessSupervisor } from '../application/runtime/local_process_supervisor';
import { TelemetryService } from '../infrastructure/telemetry/telemetry_service';
import { RuntimePluginManager } from '../application/plugins/runtime_plugin_manager';
import { MissionEngine } from '../application/missions/mission_engine';
import { ContextCompiler } from '../application/context-compiler/context_compiler';
import { WorkspaceEngine } from '../application/workspace/workspace_engine';
import { CollaborationEngine } from '../application/collaboration/collaboration_engine';
import { VerificationEngine } from '../application/verification/verification_engine';
import { MergeEngine } from '../application/verification/merge_engine';
import { MergeQueue } from '../application/verification/merge_queue';
import { DepartmentOrchestrator } from '../application/organization/department_orchestrator';
import { ExecutionPolicyEngine } from '../application/policy/execution_policy_engine';
import { AutonomousPlanner } from '../application/planning/autonomous_planner';
import { RuntimePluginSystemManager } from '../application/plugins/runtime_plugin_system_manager';
import { ReasoningCoordinator } from '../application/reasoning/reasoning_coordinator';
import { WorkerAwareRuntimeSelectionStrategy } from '../application/reasoning/worker_aware_runtime_selection_strategy';
import { IRuntimePlugin } from '../contracts/iruntime_plugin_system';
import { ProviderRegistry } from '../application/providers/provider_registry';
import { WorkerStore } from '../application/worker/worker_store';
import { WorkspaceExecutionService } from '../application/worker/workspace_execution_service';
import { WorkerExecutionEngine } from '../application/worker/worker_execution_engine';
import { WorkerTerminalLog } from '../application/worker/worker_terminal_log';
import { WorkerLifecyclePolicy } from '../application/worker/worker_lifecycle_policy';
import { TmuxIntegration } from '../infrastructure/dashboard/tmux_integration';
import { MissionDecomposer } from '../application/missions/mission_decomposer';
import { TaskAssignmentEngine } from '../application/missions/task_assignment_engine';
import { DefaultWorkerDispatcher } from '../application/missions/worker_dispatcher';
import { MissionExecutionOrchestrator } from '../application/missions/mission_execution_orchestrator';
import { DefaultProjectLifecycleStrategy } from '../application/project/project_lifecycle_strategy';
import { ProjectLifecycleOrchestrator } from '../application/project/project_lifecycle_orchestrator';
import { VerificationPipeline } from '../application/verification/verification_pipeline';
import { TelemetryAggregator } from '../application/telemetry/telemetry_aggregator';
import { TaskOutcomeProjector } from '../application/telemetry/task_outcome_projector';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { SqliteWorkforceRepository } from '../infrastructure/storage/sqlite_workforce_repository';

// Jest suites that call kernel.boot() (e.g. reliability tests dispatching through fake CLI
// spawners) write real stdout/stderr through the same WorkerTerminalLog production uses by
// default (./.se_workspaces/logs/<workerId>.log) — the exact files PhysicalTerminalLauncher tails
// in a live run. Without isolation, a test run leaves fake fixture text (and fake JSON "results")
// permanently appended under real worker ids like emp-charlie/emp-eve, so the next time someone
// opens the real physical terminals they see stale test output mixed with genuine activity. One
// temp dir per test process (not per boot() call) mirrors how a real machine keeps terminal
// history across a single process's restarts, while never touching the real on-disk path.
let testWorkerTerminalLogDir: string | undefined;
function resolveWorkerTerminalLogBaseDir(): string | undefined {
  if (process.env.NODE_ENV !== 'test') return undefined;
  if (!testWorkerTerminalLogDir) {
    testWorkerTerminalLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'se-os-test-worker-logs-'));
  }
  return testWorkerTerminalLogDir;
}

export class Kernel implements IKernel {
  private container = new DIContainer();
  private isBooted = false;

  async boot(configPath: string): Promise<void> {
    if (this.isBooted) return;

    const dbPath = './se_company.db';
    const eventStore = new SqliteEventStore(dbPath);
    await eventStore.connect();

    // Rebuilds task outcomes from the real, persisted event log (replayAll) before anything reads
    // a snapshot, so a fresh process restart never briefly reports a stale/empty view of tasks
    // that actually finished (see ADR-0013 / task_outcome_projector.ts).
    const taskOutcomeProjector = new TaskOutcomeProjector(eventStore);
    await taskOutcomeProjector.whenReady();

    const sharedMemory = new SqliteSharedMemory(dbPath);
    await sharedMemory.connect();
    const workforceRepository = new SqliteWorkforceRepository(dbPath);
    await workforceRepository.connect();
    // A process restart cannot safely resume a live provider call, so mark stale executing
    // projects as recoverable instead of leaving the database claiming they are still running.
    // The project history remains available and the next CEO command can continue that project.
    for (const project of await workforceRepository.listProjects()) {
      if (project.status === 'PLANNING' || project.status === 'EXECUTING') {
        await workforceRepository.upsertProject({ ...project, status: 'INTERRUPTED', updatedAt: new Date().toISOString() });
      }
    }

    const companyBus = new InMemoryCompanyBus();
    const scheduler = new SchedulerSkeleton();
    const pluginRegistry = new PluginRegistry();
    const pluginManager = new RuntimePluginManager();
    const workerStore = new WorkerStore();
    const workerTerminalLog = new WorkerTerminalLog(resolveWorkerTerminalLogBaseDir());
    const supervisor = new LocalProcessSupervisor(workerStore, eventStore, workerTerminalLog);
    const workerLifecyclePolicy = new WorkerLifecyclePolicy(supervisor, workerStore);
    const telemetry = new TelemetryService();
    const contextCompiler = new ContextCompiler(sharedMemory, eventStore);
    const workspaceEngine = new WorkspaceEngine('./.se_workspaces', eventStore);
    const collaborationEngine = new CollaborationEngine(companyBus, eventStore, sharedMemory, workforceRepository);
    // Jest suites intentionally use the shared default DB path but must not inherit a developer's
    // prior company conversation. Real production restarts hydrate persisted collaboration state.
    if (process.env.NODE_ENV !== 'test') await collaborationEngine.hydrate();

    const verificationEngine = new VerificationEngine(
      { enableBuild: true, enableTests: true, enableLint: true, enableTypeCheck: true, minCoveragePercent: 80 },
      eventStore
    );
    const mergeEngine = new MergeEngine(eventStore);
    const mergeQueue = new MergeQueue(eventStore);
    const departmentOrchestrator = new DepartmentOrchestrator(workerStore, eventStore, taskOutcomeProjector);
    const missionDecomposer = new MissionDecomposer(eventStore);
    const taskAssignmentEngine = new TaskAssignmentEngine(departmentOrchestrator, eventStore);
    const missionEngine = new MissionEngine(eventStore, pluginManager.getCapabilityRegistry(), departmentOrchestrator, missionDecomposer, taskAssignmentEngine);
    const policyEngine = new ExecutionPolicyEngine(eventStore);
    const runtimePluginSystemManager = new RuntimePluginSystemManager(eventStore);
    const providerRegistry = new ProviderRegistry(runtimePluginSystemManager);
    const selectionStrategy = new WorkerAwareRuntimeSelectionStrategy(runtimePluginSystemManager, workerStore);
    const tmuxIntegration = new TmuxIntegration('se-os-company', workerTerminalLog);
    const reasoningCoordinator = new ReasoningCoordinator(runtimePluginSystemManager, workerStore, eventStore, selectionStrategy, workerTerminalLog);
    const autonomousPlanner = new AutonomousPlanner(eventStore, sharedMemory, policyEngine, departmentOrchestrator, undefined, reasoningCoordinator);
    const workspaceExecutionService = new WorkspaceExecutionService(eventStore);
    const workerExecutionEngine = new WorkerExecutionEngine(
      workspaceEngine,
      workspaceExecutionService,
      reasoningCoordinator,
      eventStore,
      undefined,
      collaborationEngine,
      workerStore,
      sharedMemory
    );
    const verificationPipeline = new VerificationPipeline(eventStore);
    const workerDispatcher = new DefaultWorkerDispatcher(workerExecutionEngine);
    const missionExecutionOrchestrator = new MissionExecutionOrchestrator(workerDispatcher, eventStore, verificationPipeline, collaborationEngine, workspaceEngine, workforceRepository);
    collaborationEngine.setReviewRejectionHandler((taskId, reviewerId, missionId, feedback) =>
      missionExecutionOrchestrator.retryTaskAfterReview(taskId, reviewerId, missionId, feedback)
    );
    missionExecutionOrchestrator.setReviewRunner((request) => workerExecutionEngine.reviewTask({
      taskId: request.taskId,
      missionId: request.missionId,
      workerId: request.reviewerId,
      workspacePath: request.workspacePath,
      subjectWorkerId: request.developerId,
      goal: request.goal,
    }));
    const projectLifecycleStrategy = new DefaultProjectLifecycleStrategy(autonomousPlanner, missionEngine, missionExecutionOrchestrator);
    const projectLifecycleOrchestrator = new ProjectLifecycleOrchestrator(projectLifecycleStrategy, eventStore, workspaceEngine, workforceRepository);
    const telemetryAggregator = new TelemetryAggregator(
      eventStore,
      projectLifecycleOrchestrator,
      missionExecutionOrchestrator,
      verificationPipeline,
      workerStore,
      providerRegistry,
      workerTerminalLog,
      undefined,
      taskOutcomeProjector,
      collaborationEngine
    );

    supervisor.startSupervision();

    this.container.registerSingleton<IEventStore>('IEventStore', eventStore);
    this.container.registerSingleton<ISharedMemory>('ISharedMemory', sharedMemory);
    this.container.registerSingleton<SqliteWorkforceRepository>('WorkforceRepository', workforceRepository);
    this.container.registerSingleton<ICompanyBus>('ICompanyBus', companyBus);
    this.container.registerSingleton<IScheduler>('IScheduler', scheduler);
    this.container.registerSingleton<IPluginRegistry>('IPluginRegistry', pluginRegistry);
    this.container.registerSingleton<RuntimePluginManager>('RuntimePluginManager', pluginManager);
    this.container.registerSingleton<WorkerStore>('WorkerStore', workerStore);
    this.container.registerSingleton<LocalProcessSupervisor>('LocalProcessSupervisor', supervisor);
    this.container.registerSingleton<WorkerLifecyclePolicy>('WorkerLifecyclePolicy', workerLifecyclePolicy);
    this.container.registerSingleton<TelemetryService>('TelemetryService', telemetry);
    this.container.registerSingleton<MissionEngine>('MissionEngine', missionEngine);
    this.container.registerSingleton<ContextCompiler>('ContextCompiler', contextCompiler);
    this.container.registerSingleton<WorkspaceEngine>('WorkspaceEngine', workspaceEngine);
    this.container.registerSingleton<CollaborationEngine>('CollaborationEngine', collaborationEngine);
    this.container.registerSingleton<VerificationEngine>('VerificationEngine', verificationEngine);
    this.container.registerSingleton<MergeEngine>('MergeEngine', mergeEngine);
    this.container.registerSingleton<MergeQueue>('MergeQueue', mergeQueue);
    this.container.registerSingleton<DepartmentOrchestrator>('DepartmentOrchestrator', departmentOrchestrator);
    this.container.registerSingleton<ExecutionPolicyEngine>('ExecutionPolicyEngine', policyEngine);
    this.container.registerSingleton<AutonomousPlanner>('AutonomousPlanner', autonomousPlanner);
    this.container.registerSingleton<RuntimePluginSystemManager>('RuntimePluginSystemManager', runtimePluginSystemManager);
    this.container.registerSingleton<ReasoningCoordinator>('ReasoningCoordinator', reasoningCoordinator);
    this.container.registerSingleton<WorkerAwareRuntimeSelectionStrategy>('WorkerAwareRuntimeSelectionStrategy', selectionStrategy);
    this.container.registerSingleton<WorkerTerminalLog>('WorkerTerminalLog', workerTerminalLog);
    this.container.registerSingleton<TmuxIntegration>('TmuxIntegration', tmuxIntegration);
    this.container.registerSingleton<WorkspaceExecutionService>('WorkspaceExecutionService', workspaceExecutionService);
    this.container.registerSingleton<WorkerExecutionEngine>('WorkerExecutionEngine', workerExecutionEngine);
    this.container.registerSingleton<MissionDecomposer>('MissionDecomposer', missionDecomposer);
    this.container.registerSingleton<TaskAssignmentEngine>('TaskAssignmentEngine', taskAssignmentEngine);
    this.container.registerSingleton<DefaultWorkerDispatcher>('WorkerDispatcher', workerDispatcher);
    this.container.registerSingleton<MissionExecutionOrchestrator>('MissionExecutionOrchestrator', missionExecutionOrchestrator);
    this.container.registerSingleton<DefaultProjectLifecycleStrategy>('ProjectLifecycleStrategy', projectLifecycleStrategy);
    this.container.registerSingleton<ProjectLifecycleOrchestrator>('ProjectLifecycleOrchestrator', projectLifecycleOrchestrator);
    this.container.registerSingleton<VerificationPipeline>('VerificationPipeline', verificationPipeline);
    this.container.registerSingleton<TelemetryAggregator>('TelemetryAggregator', telemetryAggregator);
    this.container.registerSingleton<TaskOutcomeProjector>('TaskOutcomeProjector', taskOutcomeProjector);
    this.container.registerSingleton<ProviderRegistry>('ProviderRegistry', providerRegistry);

    if (fs.existsSync(configPath)) {
      try {
        const raw = fs.readFileSync(configPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed.employees && Array.isArray(parsed.employees)) {
          for (const emp of parsed.employees) {
            supervisor.spawnWorker({
              id: emp.id || `emp-${emp.name}`,
              name: emp.name,
              role: emp.role,
              department: emp.department || 'Engineering',
              skills: emp.skills || [],
              cliProfilePath: emp.cliProfilePath,
              executable: process.execPath,
              args: ['-e', 'setInterval(() => {}, 1000)'],
              tmuxPaneIndex: emp.tmuxPaneIndex || 1,
            });
          }
        }
      } catch (err) {
        this.loadDefaultWorkforce(supervisor);
      }
    } else {
      this.loadDefaultWorkforce(supervisor);
    }

    this.isBooted = true;
  }

  private loadDefaultWorkforce(supervisor: LocalProcessSupervisor): void {
    // 'security-threat-model' intentionally lives only on Charlie's list below — Alice used to
    // carry it too, which let WorkerStore.findBySkill() route a QUESTION_FOR security question to
    // whichever of the two happened to be idle, instead of always reaching the actual security
    // specialist.
    supervisor.spawnWorker({ id: 'emp-alice', name: 'Alice', role: 'Planner / Architect', department: 'Architecture', skills: ['architecture', 'planning', 'brainstorming', 'define-goal', 'writing-plans'], cliProfilePath: process.env.SEOS_ALICE_PROFILE, executable: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], tmuxPaneIndex: 1 });
    const bob = supervisor.spawnWorker({ id: 'emp-bob', name: 'Bob', role: 'Software Engineer', department: 'Backend', skills: ['software engineering', 'backend', 'TDD', 'systematic debugging', 'refactoring', 'test-driven-development'], cliProfilePath: process.env.SEOS_BOB_PROFILE, executable: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], tmuxPaneIndex: 2 });
    const charlie = supervisor.spawnWorker({ id: 'emp-charlie', name: 'Charlie', role: 'Security & Reliability Engineer', department: 'QA', skills: ['security', 'reliability', 'threat modeling', 'static analysis', 'verification', 'code_review', 'security-best-practices', 'security-threat-model'], cliProfilePath: process.env.SEOS_CHARLIE_PROFILE, executable: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], tmuxPaneIndex: 3 });
    // Role text matches worker_specialty_profiles.ts's PROFILES.diana SPECIALTY line verbatim, the
    // same way every other worker's role already does — it used to say the shorter "QA &
    // Accessibility Engineer" here while the profile briefing sent to the LLM said something else.
    const diana = supervisor.spawnWorker({ id: 'emp-diana', name: 'Diana', role: 'QA, Accessibility & Visual Verification Engineer', department: 'QA', skills: ['QA', 'testing', 'Playwright', 'accessibility', 'screenshot', 'Impeccable', 'impeccable', 'playwright'], cliProfilePath: process.env.SEOS_DIANA_PROFILE, executable: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], tmuxPaneIndex: 4 });
    const eve = supervisor.spawnWorker({ id: 'emp-eve', name: 'Eve', role: 'Research & Release Verification Engineer', department: 'Research', skills: ['research', 'dependency analysis', 'release verification', 'DevOps', 'verification-before-completion', 'app-analytics'], cliProfilePath: process.env.SEOS_EVE_PROFILE, executable: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], tmuxPaneIndex: 5 });
    // Output-style preference, not a routable capability — see the warning on Worker.skills.
    for (const worker of [bob, charlie, diana, eve]) worker.compactOutput = true;
  }

  /**
   * Registers any number of already-constructed runtime plugins (any vendor — the kernel has no
   * knowledge of which). Deliberately generic and separate from worker assignment: which plugin a
   * given worker actually uses is a WorkerStore decision (Worker.assignedProviderId), made by
   * whoever calls this (see application/providers/default_provider_bootstrap.ts for the real
   * product's default choices). Tests that never call this keep getting only the built-in
   * No mock provider is registered during a production boot. Tests and demos that need a fake
   * runtime must explicitly register MockRuntimePlugin, so it cannot appear as a real provider in
   * the TUI or silently execute a task as a fabricated success.
   */
  async registerProviderPlugins(plugins: IRuntimePlugin[]): Promise<void> {
    const runtimePluginSystemManager = this.container.resolve<RuntimePluginSystemManager>('RuntimePluginSystemManager');
    for (const plugin of plugins) {
      await runtimePluginSystemManager.loadAndRegisterPlugin(plugin);
    }
  }

  async shutdown(signal?: string): Promise<void> {
    if (!this.isBooted) return;

    const supervisor = this.container.resolve<LocalProcessSupervisor>('LocalProcessSupervisor');
    supervisor.stopSupervision();
    const workerStore = this.container.resolve<WorkerStore>('WorkerStore');
    // The whole company closing for the night is not the same as any one employee being fired:
    // stopping every worker as a side effect of the *process* exiting must preserve their real
    // terminal history (preserveLog), exactly like a restart does — only an explicit, individual
    // workerStop()/workerKill() call is a genuine permanent removal (see ADR-0008, closing the
    // regression this conflation caused since ADR-0007).
    for (const w of workerStore.list()) {
      supervisor.stopWorker(w.id, { preserveLog: true });
    }

    const eventStore = this.container.resolve<SqliteEventStore>('IEventStore');
    await eventStore.close();

    const sharedMemory = this.container.resolve<SqliteSharedMemory>('ISharedMemory');
    await sharedMemory.close();
    const workforceRepository = this.container.resolve<SqliteWorkforceRepository>('WorkforceRepository');
    await workforceRepository.close();

    this.isBooted = false;
  }

  getSharedMemory(): ISharedMemory {
    return this.container.resolve<ISharedMemory>('ISharedMemory');
  }

  getCompanyBus(): ICompanyBus {
    return this.container.resolve<ICompanyBus>('ICompanyBus');
  }

  getScheduler(): IScheduler {
    return this.container.resolve<IScheduler>('IScheduler');
  }

  getPluginRegistry(): IPluginRegistry {
    return this.container.resolve<IPluginRegistry>('IPluginRegistry');
  }

  getEventStore(): IEventStore {
    return this.container.resolve<IEventStore>('IEventStore');
  }

  getSupervisor(): LocalProcessSupervisor {
    return this.container.resolve<LocalProcessSupervisor>('LocalProcessSupervisor');
  }

  getWorkerLifecyclePolicy(): WorkerLifecyclePolicy {
    return this.container.resolve<WorkerLifecyclePolicy>('WorkerLifecyclePolicy');
  }

  getWorkerStore(): WorkerStore {
    return this.container.resolve<WorkerStore>('WorkerStore');
  }

  getPluginManager(): RuntimePluginManager {
    return this.container.resolve<RuntimePluginManager>('RuntimePluginManager');
  }

  getMissionEngine(): MissionEngine {
    return this.container.resolve<MissionEngine>('MissionEngine');
  }

  getContextCompiler(): ContextCompiler {
    return this.container.resolve<ContextCompiler>('ContextCompiler');
  }

  getWorkspaceEngine(): WorkspaceEngine {
    return this.container.resolve<WorkspaceEngine>('WorkspaceEngine');
  }

  getWorkforceRepository(): SqliteWorkforceRepository {
    return this.container.resolve<SqliteWorkforceRepository>('WorkforceRepository');
  }

  getCollaborationEngine(): CollaborationEngine {
    return this.container.resolve<CollaborationEngine>('CollaborationEngine');
  }

  getVerificationEngine(): VerificationEngine {
    return this.container.resolve<VerificationEngine>('VerificationEngine');
  }

  getMergeEngine(): MergeEngine {
    return this.container.resolve<MergeEngine>('MergeEngine');
  }

  getMergeQueue(): MergeQueue {
    return this.container.resolve<MergeQueue>('MergeQueue');
  }

  getDepartmentOrchestrator(): DepartmentOrchestrator {
    return this.container.resolve<DepartmentOrchestrator>('DepartmentOrchestrator');
  }

  getExecutionPolicyEngine(): ExecutionPolicyEngine {
    return this.container.resolve<ExecutionPolicyEngine>('ExecutionPolicyEngine');
  }

  getAutonomousPlanner(): AutonomousPlanner {
    return this.container.resolve<AutonomousPlanner>('AutonomousPlanner');
  }

  getRuntimePluginSystemManager(): RuntimePluginSystemManager {
    return this.container.resolve<RuntimePluginSystemManager>('RuntimePluginSystemManager');
  }

  getReasoningCoordinator(): ReasoningCoordinator {
    return this.container.resolve<ReasoningCoordinator>('ReasoningCoordinator');
  }

  /**
   * The one real effect of the TUI's "Select Active Runtime Provider" screen (see M29.1 Fix #11 /
   * ADR-0011): changes which plugin unassigned/virtual reasoning callers fall back to, and
   * updates the telemetry display to match. Deliberately does NOT touch any real worker's own
   * per-role provider assignment — that remains worker-owned (see ADR-0005); this only changes
   * the fallback for callers with no assignment of their own.
   */
  setDefaultRuntimeProvider(providerId: string): void {
    this.container.resolve<WorkerAwareRuntimeSelectionStrategy>('WorkerAwareRuntimeSelectionStrategy').setDefaultPluginId(providerId);
    this.container.resolve<TelemetryAggregator>('TelemetryAggregator').setActiveRuntimeProvider(providerId);
  }

  getWorkerTerminalLog(): WorkerTerminalLog {
    return this.container.resolve<WorkerTerminalLog>('WorkerTerminalLog');
  }

  getTmuxIntegration(): TmuxIntegration {
    return this.container.resolve<TmuxIntegration>('TmuxIntegration');
  }

  /**
   * Explicit, opt-in real tmux dashboard launch — one window per currently-spawned worker, each
   * tailing that worker's real terminal log. Deliberately NOT called automatically from boot():
   * spawning a real OS-level tmux session as a side effect of every test's kernel.boot() call
   * would pollute the host's tmux server and slow down the suite. Real product entry points
   * (SeOsCli) call this only when the user actually asks to watch workers in tmux.
   */
  async launchTmuxDashboard(): Promise<boolean> {
    const tmux = this.getTmuxIntegration();
    const workers = this.getWorkerStore().list();
    return tmux.createLayout(
      workers.map((w, idx) => ({
        paneIndex: idx + 1,
        title: `${w.name}-${w.id}`,
        workerId: w.id,
      }))
    );
  }

  getWorkspaceExecutionService(): WorkspaceExecutionService {
    return this.container.resolve<WorkspaceExecutionService>('WorkspaceExecutionService');
  }

  getWorkerExecutionEngine(): WorkerExecutionEngine {
    return this.container.resolve<WorkerExecutionEngine>('WorkerExecutionEngine');
  }

  getMissionDecomposer(): MissionDecomposer {
    return this.container.resolve<MissionDecomposer>('MissionDecomposer');
  }

  getTaskAssignmentEngine(): TaskAssignmentEngine {
    return this.container.resolve<TaskAssignmentEngine>('TaskAssignmentEngine');
  }

  getWorkerDispatcher(): DefaultWorkerDispatcher {
    return this.container.resolve<DefaultWorkerDispatcher>('WorkerDispatcher');
  }

  getMissionExecutionOrchestrator(): MissionExecutionOrchestrator {
    return this.container.resolve<MissionExecutionOrchestrator>('MissionExecutionOrchestrator');
  }

  getProjectLifecycleStrategy(): DefaultProjectLifecycleStrategy {
    return this.container.resolve<DefaultProjectLifecycleStrategy>('ProjectLifecycleStrategy');
  }

  getProjectLifecycleOrchestrator(): ProjectLifecycleOrchestrator {
    return this.container.resolve<ProjectLifecycleOrchestrator>('ProjectLifecycleOrchestrator');
  }

  getVerificationPipeline(): VerificationPipeline {
    return this.container.resolve<VerificationPipeline>('VerificationPipeline');
  }

  getTelemetryAggregator(): TelemetryAggregator {
    return this.container.resolve<TelemetryAggregator>('TelemetryAggregator');
  }

  getTaskOutcomeProjector(): TaskOutcomeProjector {
    return this.container.resolve<TaskOutcomeProjector>('TaskOutcomeProjector');
  }

  getProviderRegistry(): ProviderRegistry {
    return this.container.resolve<ProviderRegistry>('ProviderRegistry');
  }

  getTelemetry(): TelemetryService {
    return this.container.resolve<TelemetryService>('TelemetryService');
  }

  isReady(): boolean {
    return this.isBooted;
  }
}
