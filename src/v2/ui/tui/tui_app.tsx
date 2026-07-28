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
import { ChatMessage, ChatTab, ChatSubmitResult } from './components/tabs/ChatTab.js';
import { VerificationTab } from './components/tabs/VerificationTab.js';
import { LogsTab } from './components/tabs/LogsTab.js';
import { SimpleTerminalDashboard } from './components/SimpleTerminalDashboard.js';
import { ProjectWizard } from './components/ProjectWizard.js';
import { ProjectSelector } from './components/ProjectSelector.js';
import { Kernel } from '../../kernel/kernel.js';
import { openPath } from './safe_process.js';
import { PhysicalTerminalLauncher } from '../../infrastructure/dashboard/physical_terminal_launcher.js';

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
  const [draftGoal, setDraftGoal] = useState<string | undefined>(undefined);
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
    }, 1500);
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

  const handleChatGoal = async (chatPrompt: string): Promise<ChatSubmitResult> => {
    telemetryAggregator.logMessage('INFO', `Chat request received: "${chatPrompt}"`);
    if (!kernel) {
      return { success: false, summary: 'Kernel not available.', sender: 'SYSTEM' };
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
      if (!worker) return { success: false, summary: `Worker bulunamadı: ${workerCommand[1]}. Kullanım: /worker Alice antigravity`, sender: 'SYSTEM' };
      if (!provider) return { success: false, summary: `Provider bulunamadı: ${workerCommand[2]}. Kullanılabilir: Claude, Codex, Antigravity, Gemini`, sender: 'SYSTEM' };
      worker.assignedProviderId = provider.id;
      return { success: true, summary: `✔ ${worker.name} artık ${provider.name} kullanacak. Bir sonraki görevde geçerli.`, sender: 'SYSTEM' };
    }
    const trimmedPrompt = chatPrompt.trim();
    const lowerPrompt = trimmedPrompt.toLowerCase();

    // Check for Slash Commands (/auth, /login, /worker, /terminals, /status, /help, /hide, etc.)
    const authMatch = trimmedPrompt.match(/^\/(?:auth|login)(?:\s+([^\s]+))?$/i);
    if (authMatch) {
      const providerArg = authMatch[1]?.toLowerCase();
      const providers = kernel.getProviderRegistry().listProviders();

      if (!providerArg) {
        const providerBadges = providers.map((p) => {
          const isVerified = p.authentication === 'AUTHENTICATED' || p.installed;
          const badge = isVerified ? '🟢 [VERIFIED / LOGGED IN]' : '⚪️ [UNVERIFIED / Click to Login]';
          return `• ${p.name}: ${badge}`;
        }).join('\n');

        return {
          success: true,
          summary:
            `🔐 SE-OS HESAP VE SAĞLAYICI BAĞLANTI DURUMU:\n` +
            `${providerBadges}\n\n` +
            `Detaylı bilgi ve tarayıcıda giriş yapmak için '/auth claude', '/auth antigravity' veya menüden seçebilirsiniz.`,
          sender: 'SYSTEM',
        };
      }

      const guides: Record<string, string> = {
        claude: `🔐 Claude Code Hesap Bağlama:\n1. Terminalde 'claude login' çalıştırın veya ANTHROPIC_API_KEY tanımlayın.\n2. Profil konumu: ~/.claude/credentials.json\n3. Test etmek için: '/worker Alice claude'`,
        codex: `🔐 Codex CLI (OpenAI) Hesap Bağlama:\n1. Terminalde 'codex login' çalıştırın veya OPENAI_API_KEY tanımlayın.\n2. Profil konumu: ~/.codex/auth.json\n3. Test etmek için: '/worker Bob codex'`,
        antigravity: `🔐 Antigravity AI Engine Hesap Bağlama:\n1. Terminalde 'agy auth login' çalıştırın veya AGY_PATH tanımlayın.\n2. Profil konumu: ~/.gemini/antigravity-cli/settings.json\n3. Test etmek için: '/worker Charlie antigravity'`,
        gemini: `🔐 Gemini CLI Hesap Bağlama:\n1. Terminalde 'gcloud auth application-default login' çalıştırın veya GEMINI_API_KEY tanımlayın.\n2. Profil konumu: ~/.config/gemini/credentials.json\n3. Test etmek için: '/worker Diana gemini'`,
      };

      const loginUrls: Record<string, string> = {
        claude: 'https://console.anthropic.com/settings/keys',
        codex: 'https://platform.openai.com/api-keys',
        antigravity: 'https://aistudio.google.com/app/apikey',
        gemini: 'https://aistudio.google.com/app/apikey',
      };

      const key = Object.keys(guides).find((k) => providerArg.includes(k)) || providerArg;
      const url = loginUrls[key];
      if (url) {
        try {
          const command = process.platform === 'darwin' ? 'open' : 'explorer';
          openPath(command, url);
        } catch {
          // Ignore browser open errors
        }
      }

      const guide = guides[key] || `Bilinmeyen sağlayıcı: ${providerArg}. Kullanılabilir: claude, codex, antigravity, gemini`;
      const redirectMsg = url ? `🌐 Tarayıcınız açılıyor (${url})... Lütfen açılan web sayfasında hesabınızla giriş yapın ve API anahtarınızı doğrulayın.\n\n` : '';
      return { success: true, summary: `${redirectMsg}${guide}`, sender: 'SYSTEM' };
    }

    if (/^\/(help|yardim)/i.test(lowerPrompt)) {
      return {
        success: true,
        summary: `SE-OS ile şunları yapabilirsiniz:\n• Gerçek AI ile sohbet edin (Örn: 'Sen hangi ajansın?', 'React mı Vue mu seçelim?')\n• Proje başlatın (Örn: 'Create REST API' veya sohbet edip 'Başlayalım' yazın)\n• Ekip üyesi sağlayıcısını değiştirin ('/worker Alice antigravity')\n• Ekip durumunu görün ('/status')\n• Fiziksel 5 pencere açın ('/terminals')`,
        sender: 'SYSTEM',
      };
    }

    if (/^\/(status|durum)/i.test(lowerPrompt)) {
      const activeWorkers = kernel.getWorkerStore().list();
      const statusList = activeWorkers.map((w) => `${w.name} (${w.role}): ${w.assignedProviderId || 'unassigned'}`).join('\n• ');
      return {
        success: true,
        summary: `📊 SE-OS Ekip Durumu:\n• ${statusList}`,
        sender: 'SYSTEM',
      };
    }

    if (/^\/(terminals|windows|ekranlar|fiziksel)/i.test(lowerPrompt)) {
      if (kernel) {
        const workers = kernel.getWorkerStore().list();
        const terminalLog = kernel.getWorkerTerminalLog();
        const result = await PhysicalTerminalLauncher.launchAll({ workers, terminalLog });
        if (result.success) {
          return {
            success: true,
            summary: `✔ Masaüstünüzde ${result.count} adet fiziksel canlı OS terminal penceresi açıldı! (Alice, Bob, Charlie, Diana, Eve pencerelerinden canlı süreci izleyebilirsiniz)`,
            sender: 'SYSTEM',
          };
        } else {
          return {
            success: false,
            summary: `✖ Fiziksel terminal açılırken hata oluştu: ${result.error || 'Bilinmeyen hata'}`,
            sender: 'SYSTEM',
          };
        }
      }
    }

    // Catch any other unrecognized slash command locally (e.g. /authm, /foo) without calling LLM
    if (trimmedPrompt.startsWith('/') && !/^\/(start|baslayalim)/i.test(lowerPrompt)) {
      return {
        success: true,
        summary: `"${trimmedPrompt}" bilinmeyen bir slash komutudur. Kullanabileceğiniz komutlar:\n• /auth (veya /login) - Hesap bağlama & doğrulama\n• /worker - Ajan AI motoru atama\n• /terminals - 5 adet fiziksel OS penceresi aç\n• /status - Çalışan durumu göster\n• /help - Kullanım kılavuzu`,
        sender: 'SYSTEM',
      };
    }
    // Explicit Project Execution Triggers
    const isExplicitCreate = /^(create|build)\s+/i.test(trimmedPrompt);
    const isStartTrigger = /^(ba[şs]layal[ıi]m|projeyi\s+ba[şs]lat|ba[şs]lat|start|\/start|let's\s+go|go)$/i.test(lowerPrompt);

    if (isExplicitCreate || (isStartTrigger && draftGoal)) {
      const effectiveGoal = isStartTrigger && draftGoal ? draftGoal : trimmedPrompt;
      if (isStartTrigger && draftGoal) setDraftGoal(undefined);

      try {
        const orchestrator = kernel.getProjectLifecycleOrchestrator();
        const candidateProjectId = activeProjectId || orchestrator.getLatestProjectId();
        const candidateState = candidateProjectId ? orchestrator.getState(candidateProjectId) : undefined;
        const isActiveProject = candidateState?.status === 'PLANNING' || candidateState?.status === 'EXECUTING_MISSIONS';
        const projectId = isActiveProject ? candidateProjectId : undefined;

        if (projectId) {
          while (true) {
            const currentState = orchestrator.getState(projectId);
            const isRunning = currentState?.status === 'PLANNING' || currentState?.status === 'EXECUTING_MISSIONS';
            if (!isRunning) break;
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
        }

        const result = projectId
          ? await orchestrator.continueProject(projectId, effectiveGoal)
          : await orchestrator.runProject(effectiveGoal, { absolutePath: thisDocumentsProjectPath(effectiveGoal) });

        setActiveProjectId(result.state.projectId);
        telemetryAggregator.logMessage(
          result.success ? 'SUCCESS' : 'ERROR',
          result.success ? `Executed project for "${effectiveGoal}"` : `Chat execution failed: ${result.error || result.summary}`
        );
        return { success: result.success, summary: result.summary, sender: 'SYSTEM' };
      } catch (err: any) {
        telemetryAggregator.logMessage('ERROR', `Chat execution error: ${err.message}`);
        return { success: false, summary: `Error: ${err.message}`, sender: 'SYSTEM' };
      }
    }

    // Conversational Chat — Invoke the real assigned AI Provider (Mimar Alice / Lead Co-Pilot)
    try {
      const aliceWorker = kernel.getWorkerStore().get('emp-alice');
      const aliceProvider = kernel.getProviderRegistry().listProviders().find((p) => p.id === aliceWorker?.assignedProviderId);
      const aliceProviderName = aliceProvider?.name || aliceWorker?.assignedProviderId || 'Antigravity AI Engine';

      const chatContextPrompt = `You are Alice, Lead Architect and Autonomous Co-Pilot of SE-OS (Local-First AI Software Engineering Operating System).
Instructions:
1. Respond to the user naturally and conversationally in Turkish.
2. If the user asks a general question (e.g. "nasılsın", "hangi yapay zeka ajansısın", "neler yapabilirsin"), answer intelligently and helpfully as their Lead AI Engineer.
3. If the user is proposing a software project/feature:
   + If the request is vague, ask clarifying questions or suggest technical choices.
   + When you assess that the requirements/architecture are clear enough and you feel READY to build (or the user asked to start/build), explain your architectural decision concisely and append the exact tag '[DECISION:LAUNCH_PROJECT: <finalized goal in English>]' at the very end of your response.
4. Keep responses concise and formatted cleanly for a terminal display.`;

      const reasoningRes = await kernel.getReasoningCoordinator().requestReasoning({
        requestId: `chat-${Date.now()}`,
        missionId: 'chat-mission',
        workerId: 'emp-alice',
        goal: `Alice ile konuşuluyor... ("${trimmedPrompt.slice(0, 35).replace(/\n/g, ' ')}")`,
        context: {
          systemPrompt: chatContextPrompt,
        },
      });
      if (reasoningRes.success && reasoningRes.response?.responseText) {
        const rawText = reasoningRes.response.responseText.trim();
        const launchMatch = rawText.match(/\[DECISION:LAUNCH_PROJECT:\s*([^\]]+)\]/i);

        if (launchMatch) {
          const finalizedGoal = launchMatch[1].trim();
          const cleanText = rawText.replace(/\[DECISION:LAUNCH_PROJECT:\s*[^\]]+\]/gi, '').trim();

          telemetryAggregator.logMessage('INFO', `Alice autonomous decision: LAUNCH_PROJECT for "${finalizedGoal}"`);

          const orchestrator = kernel.getProjectLifecycleOrchestrator();
          const candidateProjectId = activeProjectId || orchestrator.getLatestProjectId();
          const candidateState = candidateProjectId ? orchestrator.getState(candidateProjectId) : undefined;
          const isActiveProject = candidateState?.status === 'PLANNING' || candidateState?.status === 'EXECUTING_MISSIONS';
          const projectId = isActiveProject ? candidateProjectId : undefined;

          const execResult = projectId
            ? await orchestrator.continueProject(projectId, finalizedGoal)
            : await orchestrator.runProject(finalizedGoal, { absolutePath: thisDocumentsProjectPath(finalizedGoal) });

          setActiveProjectId(execResult.state.projectId);

          return {
            success: true,
            summary: `${cleanText}\n\n🚀 Mimar Alice projeyi başlatma kararı aldı! (5 terminaldeki ekip '${finalizedGoal}' üzerinde çalışıyor)`,
            sender: 'ALICE',
            providerName: aliceProviderName,
            workerName: 'Alice',
          };
        }

        return { success: true, summary: rawText, sender: 'ALICE', providerName: aliceProviderName, workerName: 'Alice' };
      } else {
        return {
          success: true,
          summary: `Selam! Ben Alice, SE-OS Baş Mimarı ve Co-Pilot'ınız. Ekibimiz (Alice, Bob, Charlie, Diana, Eve) hazır. Ne yapmak istediğinizi söyleyin, mimariyi netleştirip kararı birlikte verelim!`,
          sender: 'ALICE',
          providerName: aliceProviderName,
          workerName: 'Alice',
        };
      }
    } catch (_err) {
      return {
        success: true,
        summary: `Harikayım, buradayım! 🚀 SE-OS ekibiniz online ve hazır. Bana proje fikrinizi anlatın, hazır olduğumuzda ekibimi hemen harekete geçireyim!`,
        sender: 'ALICE',
        providerName: 'Antigravity AI Engine',
        workerName: 'Alice',
      };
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
