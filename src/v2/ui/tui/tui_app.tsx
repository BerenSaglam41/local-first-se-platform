import React, { useState, useEffect } from 'react';
import * as os from 'os';
import * as path from 'path';
import { Box, Text, useApp, useInput } from 'ink';
import { TelemetryAggregator } from '../../application/telemetry/telemetry_aggregator.js';
import { TelemetrySnapshot } from '../../contracts/itelemetry_aggregator.js';
import { ScreenManager, TuiScreenType } from './managers/screen_manager.js';
import { StartupScreen } from './components/StartupScreen.js';
import { RuntimeSelector } from './components/RuntimeSelector.js';
import { MainMenu } from './components/MainMenu.js';
import { ProjectExecutionScreen } from './components/ProjectExecutionScreen.js';
import { TabHeader, SeOsTabType } from './components/tabs/TabHeader.js';
import { DashboardTab } from './components/tabs/DashboardTab.js';
import { WorkersTab } from './components/tabs/WorkersTab.js';
import { WorkspaceTab } from './components/tabs/WorkspaceTab.js';
import { TerminalsTab } from './components/tabs/TerminalsTab.js';
import { ChatMessage, ChatTab } from './components/tabs/ChatTab.js';
import { VerificationTab } from './components/tabs/VerificationTab.js';
import { LogsTab } from './components/tabs/LogsTab.js';
import { SimpleTerminalDashboard } from './components/SimpleTerminalDashboard.js';
import { ProjectWizard } from './components/ProjectWizard.js';
import { ProjectSelector } from './components/ProjectSelector.js';
import { Kernel } from '../../kernel/kernel.js';
import { openPath } from './safe_process.js';

interface TuiAppProps {
  telemetryAggregator: TelemetryAggregator;
  kernel?: Kernel;
  onExit?: () => void;
}

function thisDocumentsProjectPath(goal: string): string {
  const named = goal.match(/(?:adında|isimli|named|called)\s+["']?([a-zA-Z0-9][a-zA-Z0-9_-]*)/i)?.[1];
  const fallback = goal.toLowerCase().includes('todo') ? 'ceo-todo-app' : `se-os-project-${Date.now()}`;
  const slug = (named || fallback).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
  return path.join(os.homedir(), 'Documents', slug);
}

export const TuiApp: React.FC<TuiAppProps> = ({ telemetryAggregator, kernel, onExit }) => {
  const { exit } = useApp();
  const [screenManager] = useState(() => new ScreenManager());
  const [currentScreen, setCurrentScreen] = useState<TuiScreenType>('PROJECT_EXECUTION');
  const [activeTab, setActiveTab] = useState<SeOsTabType>('DASHBOARD');
  const [snapshot, setSnapshot] = useState<TelemetrySnapshot>(() => telemetryAggregator.getSnapshot());
  // The project this conversation is about. Set once by the first runProject() call and reused
  // by every subsequent chat turn via continueProject() — this is what makes the chat an ongoing
  // conversation against one real workspace instead of a fresh project per message.
  const [activeProjectId, setActiveProjectId] = useState<string | undefined>(undefined);
  // Keep chat history above ChatTab. ChatTab is intentionally unmounted when another tab is
  // selected; storing messages here prevents Esc -> Dashboard -> Chat from losing the session.
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'm1',
      sender: 'SYSTEM',
      text: 'SE-OS Interactive Chat Session Ready. Type any feature request to evolve project.',
      timestamp: new Date().toLocaleTimeString(),
    },
  ]);

  useEffect(() => {
    const timer = setInterval(() => {
      setSnapshot(telemetryAggregator.getSnapshot());
    }, 500);
    return () => clearInterval(timer);
  }, [telemetryAggregator]);

  useInput((input: string, key: any) => {
    const char = input.toLowerCase();

    if (currentScreen === 'PROJECT_EXECUTION') {
      if (key.escape) {
        setActiveTab('DASHBOARD');
        return;
      }

      if (key.tab) {
        const order: SeOsTabType[] = ['DASHBOARD', 'WORKERS', 'WORKSPACE', 'TERMINALS', 'CHAT', 'VERIFICATION', 'LOGS'];
        const idx = order.indexOf(activeTab);
        setActiveTab(order[(idx + 1) % order.length]);
        return;
      }

      if (activeTab !== 'CHAT') {
        if (char === '1') setActiveTab('DASHBOARD');
        else if (char === '2') setActiveTab('WORKERS');
        else if (char === '3') setActiveTab('WORKSPACE');
        else if (char === '4') setActiveTab('TERMINALS');
        else if (char === '5') setActiveTab('CHAT');
        else if (char === '6') setActiveTab('VERIFICATION');
        else if (char === '7') setActiveTab('LOGS');
        else if (char === 'v') {
          const wsPath = snapshot.verification?.workspacePath;
          if (!wsPath) return;
          openPath('code', wsPath);
        } else if (char === 'f') {
          const wsPath = snapshot.verification?.workspacePath;
          if (!wsPath) return;
          const cmd = process.platform === 'darwin' ? `open "${wsPath}"` : `explorer "${wsPath}"`;
          process.platform === 'darwin' ? openPath('open', wsPath) : openPath('explorer', wsPath);
        }
      }
    }

    if (char === 'q' && currentScreen !== 'NEW_PROJECT_PROMPT' && activeTab !== 'CHAT') {
      if (onExit) onExit();
      exit();
    }
  });

  const navigate = (screen: TuiScreenType) => {
    screenManager.navigateTo(screen);
    setCurrentScreen(screen);
  };

  const handleChatGoal = async (chatPrompt: string): Promise<{ success: boolean; summary: string }> => {
    telemetryAggregator.logMessage('INFO', `Chat request received: "${chatPrompt}"`);
    if (!kernel) {
      return { success: false, summary: 'Kernel not available.' };
    }

    // The simplified CEO terminal has no separate Workers tab. Keep provider changes as a
    // local command so the operator can hot-swap one worker without starting an AI mission.
    const workerCommand = chatPrompt.trim().match(/^\/worker\s+([^\s]+)\s+([^\s]+)$/i);
    if (workerCommand) {
      const workerToken = workerCommand[1].toLowerCase();
      const providerToken = workerCommand[2].toLowerCase();
      const worker = kernel.getWorkerStore().list().find((candidate) =>
        candidate.id.toLowerCase() === workerToken || candidate.name.toLowerCase() === workerToken
      );
      const providerAliases: Record<string, string> = {
        claude: 'plugin-claude-code',
        codex: 'plugin-codex-cli',
        antigravity: 'plugin-antigravity',
        agy: 'plugin-antigravity',
        gemini: 'plugin-gemini-cli',
      };
      const providerId = providerAliases[providerToken] || providerToken;
      const provider = kernel.getProviderRegistry().listProviders().find((candidate) => candidate.id === providerId);
      if (!worker) return { success: false, summary: `Worker bulunamadı: ${workerCommand[1]}. Kullanım: /worker Alice antigravity` };
      if (!provider) return { success: false, summary: `Provider bulunamadı: ${workerCommand[2]}. Kullanılabilir: Claude, Codex, Antigravity, Gemini` };
      worker.assignedProviderId = provider.id;
      return { success: true, summary: `✔ ${worker.name} artık ${provider.name} kullanacak. Bir sonraki görevde geçerli.` };
    }
    // Conversational Intent Detection (greetings, general chat, status questions)
    const trimmedPrompt = chatPrompt.trim();
    const lowerPrompt = trimmedPrompt.toLowerCase();

    if (/^(nas[ıi]ls[ıi]n|nasılsın|burda\s*m[ıi]s[ıi]n|burada\s*mısın)/i.test(lowerPrompt)) {
      return {
        success: true,
        summary: `Harikayım, buradayım! 🚀 SE-OS mühendislik ekibiniz (Alice, Bob, Charlie, Diana, Eve) online ve hazır. Bana yapmak istediğiniz projeyi veya özelliği söyleyin (Örn: 'REST API oluştur', 'JWT auth ekle'), ekibiniz hemen kodlamaya başlasın!`,
      };
    }

    if (/^(selam|merhaba|hello|hi|hey)/i.test(lowerPrompt) && lowerPrompt.length < 25) {
      return {
        success: true,
        summary: `Selam! 👋 SE-OS İşletim Sistemi hazır. Ekibinizle yeni bir proje başlatmak veya mevcut projeyi geliştirmek için hedefinizi yazabilirsiniz.`,
      };
    }

    if (/^(neler\s+yapabilirsin|yard[ıi]m|help|\/help|\/yardim)/i.test(lowerPrompt)) {
      return {
        success: true,
        summary: `SE-OS ile şunları yapabilirsiniz:\n• Yeni proje/API oluşturma (Örn: 'Create REST API')\n• Özellik ekleme veya geliştirme (Örn: 'Add JWT Auth', 'PostgreSQL'e geç')\n• Ekip üyesi sağlayıcısını değiştirme ('/worker Alice antigravity')\n• Durum ve çalışanları inceleme ('/status')`,
      };
    }

    if (/^(status|durum|\/status|\/durum)$/i.test(lowerPrompt)) {
      const activeWorkers = kernel.getWorkerStore().list();
      const statusList = activeWorkers.map((w) => `${w.name} (${w.role}): ${w.assignedProviderId || 'unassigned'}`).join('\n• ');
      return {
        success: true,
        summary: `📊 SE-OS Ekip Durumu:\n• ${statusList}`,
      };
    }

    try {
      const orchestrator = kernel.getProjectLifecycleOrchestrator();
      const candidateProjectId = activeProjectId || orchestrator.getLatestProjectId();
      const candidateState = candidateProjectId ? orchestrator.getState(candidateProjectId) : undefined;
      const isActiveProject = candidateState?.status === 'PLANNING' || candidateState?.status === 'EXECUTING_MISSIONS';
      const projectId = isActiveProject ? candidateProjectId : undefined;

      // A follow-up entered while the first mission is still running must not be lost. Wait for
      // the same project to leave its active state, then continue that same conversation/workspace.
      // The old behavior returned an error-like message and made the chat look broken even though
      // the first task was healthy.
      if (projectId) {
        while (true) {
          const currentState = orchestrator.getState(projectId);
          const isRunning = currentState?.status === 'PLANNING' || currentState?.status === 'EXECUTING_MISSIONS';
          if (!isRunning) break;
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }

      const result = projectId
        ? await orchestrator.continueProject(projectId, chatPrompt)
        : await orchestrator.runProject(chatPrompt, { absolutePath: thisDocumentsProjectPath(chatPrompt) });

      setActiveProjectId(result.state.projectId);
      telemetryAggregator.logMessage(
        result.success ? 'SUCCESS' : 'ERROR',
        result.success ? `Continued project for "${chatPrompt}"` : `Chat execution failed: ${result.error || result.summary}`
      );
      return { success: result.success, summary: result.summary };
    } catch (err: any) {
      telemetryAggregator.logMessage('ERROR', `Chat execution error: ${err.message}`);
      return { success: false, summary: `Error: ${err.message}` };
    }
  };

  return (
    <Box flexDirection="column" width="100%">
      {currentScreen === 'STARTUP' && (
        <StartupScreen
          snapshot={snapshot}
          onContinue={() => navigate('RUNTIME_SELECTION')}
        />
      )}

      {currentScreen === 'RUNTIME_SELECTION' && (
        <RuntimeSelector
          snapshot={snapshot}
          onSelectRuntime={(providerId: string) => {
            // Real effect (see M29.1 Fix #11 / ADR-0011): this used to only update the display —
            // it now genuinely changes which provider unassigned/planning-level reasoning calls
            // fall back to, via the kernel, not just the telemetry snapshot's "active" label.
            if (kernel) {
              kernel.setDefaultRuntimeProvider(providerId);
            } else {
              telemetryAggregator.setActiveRuntimeProvider(providerId);
            }
            navigate('MAIN_MENU');
          }}
        />
      )}

      {currentScreen === 'MAIN_MENU' && (
        <MainMenu
          onSelectOption={(option: string) => {
            if (option === 'NEW_PROJECT') {
              navigate('NEW_PROJECT_PROMPT');
            } else if (option === 'SELECT_PROJECT') {
              navigate('PROJECT_SELECTOR');
            } else if (option === 'RESUME' || option === 'WORKSPACE') {
              navigate('PROJECT_EXECUTION');
            } else if (option === 'EXIT') {
              if (onExit) onExit();
              exit();
            }
          }}
        />
      )}

      {currentScreen === 'NEW_PROJECT_PROMPT' && (
        <ProjectWizard
          onStartProject={(projectName: string, absolutePath: string) => {
            const goal = `Create ${projectName}`;
            telemetryAggregator.logMessage('INFO', `Triggering autonomous project execution at ${absolutePath}`);
            if (kernel) {
              const orchestrator = kernel.getProjectLifecycleOrchestrator();
              const execution = orchestrator.runProject(goal, { absolutePath });
              const projectId = orchestrator.getLatestProjectId();
              if (projectId) setActiveProjectId(projectId);
              execution.then((result) => {
                setActiveProjectId(result.state.projectId);
                telemetryAggregator.logMessage('SUCCESS', `Autonomous execution completed at ${absolutePath}`);
              }).catch((err: any) => {
                telemetryAggregator.logMessage('ERROR', `Execution error: ${err.message}`);
              });
            }
            navigate('PROJECT_EXECUTION');
          }}
        />
      )}

      {currentScreen === 'PROJECT_SELECTOR' && kernel && (
        <ProjectSelector
          projects={kernel.getProjectLifecycleOrchestrator().listProjects()}
          onBack={() => navigate('MAIN_MENU')}
          onSelect={(projectId) => {
            setActiveProjectId(projectId);
            navigate('PROJECT_EXECUTION');
          }}
        />
      )}

      {currentScreen === 'PROJECT_EXECUTION' && (
        <SimpleTerminalDashboard snapshot={snapshot} onSubmitGoal={handleChatGoal} onExit={() => onExit?.()} />
      )}
    </Box>
  );
};
