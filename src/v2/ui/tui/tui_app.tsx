import React, { useState, useEffect } from 'react';
import * as fs from 'fs';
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
import { openPath, spawnDetached } from './safe_process.js';
import { PhysicalTerminalLauncher } from '../../infrastructure/dashboard/physical_terminal_launcher.js';
import { findLatestCodexRateLimit } from '../../application/telemetry/codex_rate_limit_reader.js';
import { aggregateClaudeTranscriptUsage } from '../../application/telemetry/claude_transcript_usage.js';
import { fetchClaudeUsageSummary } from '../../application/telemetry/claude_usage_api.js';
import { findAntigravityQuotaStatus } from '../../application/telemetry/antigravity_quota_reader.js';
import { fetchAntigravityQuotaSummary } from '../../application/telemetry/antigravity_quota_api.js';
import { UsagePanelData } from './components/UsagePanel.js';
import { extractExistingPaths } from '../../application/reasoning/extract_existing_paths.js';
import { getWorkerSpecialtyProfile } from '../../application/worker/worker_specialty_profiles.js';

interface TuiAppProps {
  telemetryAggregator: TelemetryAggregator;
  kernel?: Kernel;
  /** Real async shutdown work (closes physical terminal windows, tears down the kernel) — every
   *  caller must await it before triggering Ink's exit(), see SimpleTerminalDashboard's onExit doc. */
  onExit?: () => void | Promise<void>;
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
  const [activeProjectId, setActiveProjectId] = useState<string | undefined>(() => {
    if (kernel) {
      const projects = kernel.getProjectLifecycleOrchestrator().listProjects();
      if (projects.length > 0) {
        return projects[0].state.projectId;
      }
    }
    return undefined;
  });
  const [draftGoal, setDraftGoal] = useState<string | undefined>(undefined);
  // selected; storing messages here prevents Esc -> Dashboard -> Chat from losing the session.
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => {
    const messages: ChatMessage[] = [
      {
        id: 'm1',
        sender: 'SYSTEM',
        text: 'SE-OS Interactive Chat Session Ready. Type any feature request to evolve project.',
        timestamp: new Date().toLocaleTimeString(),
      },
    ];
    if (kernel) {
      const projects = kernel.getProjectLifecycleOrchestrator().listProjects();
      if (projects.length > 0) {
        const activeProj = projects[0];
        activeProj.state.conversationHistory.forEach((turn, idx) => {
          messages.push({
            id: `turn-goal-${idx}`,
            sender: 'USER',
            text: turn.goal || 'Goal executed',
            timestamp: new Date(turn.timestamp).toLocaleTimeString(),
          });
          if (turn.summary) {
            messages.push({
              id: `turn-summary-${idx}`,
              sender: 'SYSTEM',
              text: `🤖 Alice: ${turn.summary}`,
              timestamp: new Date(turn.timestamp).toLocaleTimeString(),
            });
          }
        });
      }
    }
    return messages;
  });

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
      // Await real shutdown work (closes physical terminal windows) before exit() lets the
      // process wind down — same fix as SimpleTerminalDashboard's Ctrl+C/quit handlers.
      if (onExit) void Promise.resolve(onExit()).finally(() => exit());
      else exit();
    }
  });

  const navigate = (screen: TuiScreenType) => {
    screenManager.navigateTo(screen);
    setCurrentScreen(screen);
  };

  const handleChatGoal = async (chatPrompt: string, recentHistory?: Array<{ sender: string; text: string }>): Promise<ChatSubmitResult> => {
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
      };
      const providerId = providerAliases[providerToken] || providerToken;
      const provider = kernel.getProviderRegistry().listProviders().find((candidate) => candidate.id === providerId);
      if (!worker) return { success: false, summary: `Worker bulunamadı: ${workerCommand[1]}. Kullanım: /worker Alice antigravity`, sender: 'SYSTEM' };
      if (!provider) return { success: false, summary: `Provider bulunamadı: ${workerCommand[2]}. Kullanılabilir: Claude, Codex, Antigravity`, sender: 'SYSTEM' };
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

      // No auto-opened browser URL for ANY provider here — see antigravity's earlier fix
      // (M30.31): this installation's real accounts are logged in via OAuth (verified: Claude's
      // `authMethod: "claude.ai"`, Codex's `codex login status` → "Logged in using ChatGPT"), not
      // an API key. Auto-opening console.anthropic.com/settings/keys or
      // platform.openai.com/api-keys sends the user to a *different product* (a separate,
      // credit-card-billed API-console account, unrelated to their existing claude.ai/ChatGPT
      // subscription) — that's real, confusing, "why doesn't this log me in" behavior, the exact
      // same bug class already fixed for Antigravity. Each real CLI's own login command already
      // opens the *correct* browser flow itself; SE-OS guessing a URL can only get it wrong for
      // whichever auth mode the user isn't currently using.
      // These are supplementary details ONLY — never "go type this yourself" instructions. The
      // actual login command is spawned automatically below (spawnDetached), so telling the user
      // to also run it manually would be confusing/contradictory ("bu islemleri bana yaptirsin,
      // sanki baska biyerde yapmisim gibi" — the user wants this hands-off, not a copy-paste step).
      const guides: Record<string, string> = {
        claude: `Ayrı bir API-console hesabı kullanmak isterseniz ANTHROPIC_API_KEY ortam değişkenini tanımlayabilirsiniz (console.anthropic.com — farklı, ayrı faturalanan bir hesap).\nProfil konumu: ~/.claude/.credentials.json\nTest etmek için: '/worker Alice claude'`,
        codex: `Ayrı bir API-console hesabı kullanmak isterseniz OPENAI_API_KEY ortam değişkenini tanımlayabilirsiniz (platform.openai.com — farklı, ayrı faturalanan bir hesap).\nProfil konumu: ~/.codex/auth.json\nTest etmek için: '/worker Bob codex'`,
        antigravity: `Profil konumu: ~/.gemini/antigravity-cli/antigravity-oauth-token\nTest etmek için: '/worker Charlie antigravity'`,
      };

      // Actually runs the real login command instead of only printing instructions — this is
      // what "selecting a provider should really do something" means concretely: each of these
      // is the CLI's own verified real command (claude auth login / codex login), which opens
      // its own correct browser OAuth flow. agy has no login subcommand (verified via --help),
      // so `agy models` (a lightweight, real, read-only command) is run instead — it triggers
      // agy's own interactive Google sign-in if not yet authenticated, and is harmless (just
      // lists models) if already logged in.
      const loginCommands: Record<string, { command: string; args: string[]; describesBrowser: string }> = {
        claude: { command: 'claude', args: ['auth', 'login'], describesBrowser: 'claude.ai hesabınızla' },
        codex: { command: 'codex', args: ['login'], describesBrowser: 'ChatGPT hesabınızla' },
        antigravity: { command: 'agy', args: ['models'], describesBrowser: 'Google hesabınızla' },
      };

      const key = Object.keys(guides).find((k) => providerArg.includes(k)) || providerArg;
      const guide = guides[key] || `Bilinmeyen sağlayıcı: ${providerArg}. Kullanılabilir: claude, codex, antigravity`;

      let actionMsg = '';
      const loginCmd = loginCommands[key];
      if (loginCmd) {
        try {
          spawnDetached(loginCmd.command, loginCmd.args);
          actionMsg = `▶ '${loginCmd.command} ${loginCmd.args.join(' ')}' otomatik başlatıldı — ${loginCmd.describesBrowser} tarayıcı üzerinden giriş isteyecek (zaten giriş yapılmışsa sadece durumu doğrular, siz bir şey yapmanıza gerek yok).\n\n`;
        } catch (err: any) {
          actionMsg = `⚠ '${loginCmd.command} ${loginCmd.args.join(' ')}' çalıştırılamadı: ${err?.message || 'bilinmeyen hata'} — CLI kurulu olmayabilir.\n\n`;
        }
      }

      return { success: true, summary: `${actionMsg}${guide}`, sender: 'SYSTEM' };
    }

    if (/^\/(help|yardim)/i.test(lowerPrompt)) {
      return {
        success: true,
        summary: `SE-OS ile şunları yapabilirsiniz:\n• Gerçek AI ile sohbet edin (Örn: 'Sen hangi ajansın?', 'React mı Vue mu seçelim?')\n• Proje başlatın (Örn: 'Create REST API' veya sohbet edip 'Başlayalım' yazın)\n• Ekip üyesi sağlayıcısını değiştirin ('/worker Alice antigravity')\n• Ekip durumunu görün ('/status')\n• Fiziksel 5 pencere açın ('/terminals')`,
        sender: 'SYSTEM',
      };
    }

    if (/^\/(usage|kullanim|kullanım)/i.test(lowerPrompt)) {
      const registry = kernel.getProviderRegistry();
      const providers = registry.listProviders();
      const accountLines = providers.map((p) => {
        const account = registry.getAccountInfo(p.id);
        const authBadge = p.authentication === 'AUTHENTICATED' ? '🟢' : p.authentication === 'NOT_AUTHENTICATED' ? '⚪️' : '❔';
        const accountText = account?.email
          ? `${account.email}${account.subscriptionType ? ` · ${account.subscriptionType}` : ''}${account.orgName ? ` · ${account.orgName}` : ''}`
          : p.authenticationDetail || (p.installed ? 'hesap bilgisi bu CLI tarafından sunulmuyor' : 'kurulu değil');
        return `${authBadge} ${p.name}: ${accountText}`;
      }).join('\n');

      // Real, local, credential-free readings — Codex writes its own server-reported rate-limit
      // percentages into its session logs; Claude's transcripts carry real token usage but no
      // limit %, since Anthropic doesn't publish per-plan numeric caps to compute one from.
      const formatResetUnixSeconds = (unixSeconds?: number) =>
        unixSeconds ? new Date(unixSeconds * 1000).toLocaleString('tr-TR') : 'bilinmiyor';
      // Codex's own "primary"/"secondary" labels don't map to fixed durations (a live reading can
      // report primary as a 7-day window with no secondary present at all) — derive the human
      // label from the real windowMinutes value every time instead of assuming primary=hours.
      const formatWindowLabel = (minutes?: number) => {
        if (!minutes) return 'pencere';
        const hours = minutes / 60;
        return hours < 48 ? `${Math.round(hours)} saatlik pencere` : `${Math.round(hours / 24)} günlük pencere`;
      };

      const codexRateLimit = findLatestCodexRateLimit();
      const codexLines = codexRateLimit
        ? [
            `📟 Codex CLI kalan kota (${codexRateLimit.planType || 'plan bilinmiyor'}, ${new Date(codexRateLimit.observedAt || Date.now()).toLocaleString('tr-TR')} itibarıyla):`,
            codexRateLimit.primary
              ? `  · ${formatWindowLabel(codexRateLimit.primary.windowMinutes)}: %${(100 - codexRateLimit.primary.usedPercent).toFixed(1)} kaldı (sıfırlanma: ${formatResetUnixSeconds(codexRateLimit.primary.resetsAt)})`
              : undefined,
            codexRateLimit.secondary
              ? `  · ${formatWindowLabel(codexRateLimit.secondary.windowMinutes)}: %${(100 - codexRateLimit.secondary.usedPercent).toFixed(1)} kaldı (sıfırlanma: ${formatResetUnixSeconds(codexRateLimit.secondary.resetsAt)})`
              : undefined,
          ].filter(Boolean).join('\n')
        : '📟 Codex CLI: yerel session logunda henüz bir rate-limit kaydı bulunamadı (en az bir gerçek Codex çağrısı yapılmış olması gerekir).';

      const claude5h = aggregateClaudeTranscriptUsage(5 * 60 * 60 * 1000, 'son 5 saat');
      const claude7d = aggregateClaudeTranscriptUsage(7 * 24 * 60 * 60 * 1000, 'son 7 gün');
      // Real percent, straight from Anthropic's own account usage endpoint (ported from OMP's
      // real claude.ts — see claude_usage_api.ts) — NOT an estimate based on an assumed typical
      // plan limit. Could not be verified end-to-end in this dev session (the harness blocks
      // reading anything under ~/.claude, the one directory this exact class of read succeeded
      // for Codex/Antigravity but is blocked for). Falls back to real-token-counts-only (no
      // percentage at all) if the live call fails, same honesty convention as everywhere else.
      const claudeUsage = await fetchClaudeUsageSummary().catch(() => undefined);
      const claudeLines = claude5h && claude7d
        ? [
            `🧠 Claude Code gerçek kullanım (bu makinedeki tüm projeler, transkript dosyalarından):`,
            `  · ${claude5h.windowLabel}: ${claude5h.messageCount} yanıt · ↑${claude5h.inputTokens} girdi · ↓${claude5h.outputTokens} çıktı · ⇄${claude5h.cacheReadTokens + claude5h.cacheCreationTokens} önbellek`,
            `  · ${claude7d.windowLabel}: ${claude7d.messageCount} yanıt · ↑${claude7d.inputTokens} girdi · ↓${claude7d.outputTokens} çıktı · ⇄${claude7d.cacheReadTokens + claude7d.cacheCreationTokens} önbellek`,
            claudeUsage
              ? `  (Gerçek kalan kota: aşağıdaki bar'a bakın — Anthropic'in kendi hesap API'sinden.)`
              : `  (Not: Anthropic plan başına ham token tavanını yayınlamıyor — bu yüzden burada bir "%kullanılan limit" hesaplamıyoruz, sadece gerçek kullanım.)`,
          ].join('\n')
        : '🧠 Claude Code: yerel transkript dizini (~/.claude/projects) bu makinede bulunamadı.';

      // Real quota straight from Google's Code Assist backend — the same call `agy` itself makes
      // (loadCodeAssist → retrieveUserQuotaSummary), ported from the real, published `agy-usage`
      // package. Falls back to the log-based confirmed-exhausted-or-unknown reading
      // (antigravity_quota_reader.ts) only if the live API call fails (offline, token refresh
      // blocked, etc.) — never fabricates a percentage in between.
      const antigravitySummary = await fetchAntigravityQuotaSummary().catch(() => undefined);
      // Carries the *group* name alongside each bucket — the same generic "Weekly Limit"/"Five
      // Hour Limit" bucket name repeats once per model group (e.g. Gemini 3 Pro vs. Flash), so
      // without the group name two real, different quotas render as confusing identical-looking
      // duplicate rows.
      const antigravityBuckets = antigravitySummary?.groups.flatMap((g) =>
        g.buckets.filter((b) => !b.disabled && b.remainingFraction !== undefined).map((b) => ({ ...b, groupName: g.displayName }))
      ) || [];
      const antigravityQuota = antigravitySummary ? undefined : findAntigravityQuotaStatus();
      const antigravityLine = antigravitySummary
        ? antigravityBuckets.length > 0
          ? `🌌 Antigravity (${antigravitySummary.plan || 'plan bilinmiyor'}):\n${antigravityBuckets.map((b) => `  · ${b.groupName} — ${b.displayName}${b.window ? ` (${b.window})` : ''}: %${(100 - (b.remainingFraction! * 100)).toFixed(1)} kaldı${b.resetTime ? ` (sıfırlanma: ${new Date(b.resetTime).toLocaleString('tr-TR')})` : ''}`).join('\n')}`
          : '🌌 Antigravity: gerçek kota API\'sinden yanıt alındı ama kullanılabilir bucket bulunamadı.'
        : antigravityQuota
          ? `🌌 Antigravity: kota tükenmiş görünüyor (son gerçek 429 kaydına göre), sıfırlanma: ${new Date(antigravityQuota.resetsAt).toLocaleString('tr-TR')}`
          : '🌌 Antigravity: gerçek kota API\'sine ulaşılamadı ve son loglarda kota tükenme kaydı yok — kalan yüzde bilinmiyor.';

      const usage = snapshot.usage;
      const sessionUsageText = usage.source === 'UNAVAILABLE'
        ? 'Bu SE-OS oturumunda henüz ölçülmüş token kullanımı yok.'
        : `↑${usage.inputTokens} girdi · ↓${usage.outputTokens} çıktı${usage.cachedInputTokens ? ` · ⇄${usage.cachedInputTokens} önbellek` : ''} · toplam ${usage.totalTokens} token · ~$${usage.estimatedCostUSD.toFixed(4)}${usage.source !== 'PROVIDER' ? ' (tahmini)' : ''}`;

      const usagePanel: UsagePanelData = {
        accounts: providers.map((p) => {
          const account = registry.getAccountInfo(p.id);
          const authBadge = p.authentication === 'AUTHENTICATED' ? '🟢' : p.authentication === 'NOT_AUTHENTICATED' ? '⚪️' : '❔';
          const accountText = account?.email
            ? `${account.email}${account.subscriptionType ? ` · ${account.subscriptionType}` : ''}${account.orgName ? ` · ${account.orgName}` : ''}`
            : p.authenticationDetail || (p.installed ? 'hesap bilgisi bu CLI tarafından sunulmuyor' : 'kurulu değil');
          return { authBadge, providerName: p.name, accountText };
        }),
        percentBars: [
          // Only rendered when the real Anthropic usage API actually returned a value — no row
          // at all otherwise (the claudeActivity token-composition bars below still show real
          // usage regardless; this is purely additive when the live percent is available).
          ...(claudeUsage?.fiveHour
            ? [{
                label: 'Claude Code · 5 saatlik pencere',
                usedPercent: claudeUsage.fiveHour.utilizationPercent,
                detail: claudeUsage.fiveHour.resetsAt ? `sıfırlanma: ${new Date(claudeUsage.fiveHour.resetsAt).toLocaleString('tr-TR')}` : 'Anthropic hesap API\'sinden',
              }]
            : []),
          ...(claudeUsage?.sevenDay
            ? [{
                label: 'Claude Code · 7 günlük pencere',
                usedPercent: claudeUsage.sevenDay.utilizationPercent,
                detail: claudeUsage.sevenDay.resetsAt ? `sıfırlanma: ${new Date(claudeUsage.sevenDay.resetsAt).toLocaleString('tr-TR')}` : 'Anthropic hesap API\'sinden',
              }]
            : []),
          ...(codexRateLimit
            ? [codexRateLimit.primary, codexRateLimit.secondary]
                .filter((w): w is NonNullable<typeof w> => !!w)
                .map((w) => ({
                  label: `Codex CLI · ${formatWindowLabel(w.windowMinutes)}`,
                  usedPercent: w.usedPercent,
                  detail: `plan: ${codexRateLimit.planType || 'bilinmiyor'} · sıfırlanma: ${formatResetUnixSeconds(w.resetsAt)}`,
                }))
            : [{ label: 'Codex CLI', usedPercent: undefined, detail: 'yerel session logunda henüz rate-limit kaydı yok' }]),
          ...(antigravityBuckets.length > 0
            ? antigravityBuckets.map((b) => ({
                label: `Antigravity · ${b.groupName} — ${b.displayName}${b.window ? ` (${b.window})` : ''}`,
                usedPercent: (1 - (b.remainingFraction ?? 1)) * 100,
                detail: `plan: ${antigravitySummary?.plan || 'bilinmiyor'}${b.resetTime ? ` · sıfırlanma: ${new Date(b.resetTime).toLocaleString('tr-TR')}` : ''}`,
              }))
            : antigravityQuota
              ? [{
                  label: 'Antigravity AI Engine',
                  usedPercent: 100,
                  detail: `gerçek 429 kaydına göre kota tükenmiş · sıfırlanma: ${new Date(antigravityQuota.resetsAt).toLocaleString('tr-TR')}`,
                }]
              : [{ label: 'Antigravity AI Engine', usedPercent: undefined, detail: 'gerçek kota API\'sine ulaşılamadı, loglarda da kota tükenme kaydı yok' }]),
        ],
        claudeActivity: claude5h && claude7d
          ? [
              { windowLabel: claude5h.windowLabel, inputTokens: claude5h.inputTokens, outputTokens: claude5h.outputTokens, cacheTokens: claude5h.cacheReadTokens + claude5h.cacheCreationTokens, messageCount: claude5h.messageCount },
              { windowLabel: claude7d.windowLabel, inputTokens: claude7d.inputTokens, outputTokens: claude7d.outputTokens, cacheTokens: claude7d.cacheReadTokens + claude7d.cacheCreationTokens, messageCount: claude7d.messageCount },
            ]
          : [],
        sessionUsageText: `Bu SE-OS oturumunun token kullanımı: ${sessionUsageText}`,
      };

      return {
        success: true,
        summary:
          `📊 HESAP & KULLANIM DURUMU\n\n${accountLines}\n\n` +
          `${codexLines}\n\n${claudeLines}\n\n${antigravityLine}\n\n` +
          `Bu SE-OS oturumunun token kullanımı:\n${sessionUsageText}`,
        sender: 'SYSTEM',
        usagePanel,
      };
    }

    if (/^\/(status|durum)/i.test(lowerPrompt)) {
      // Real per-worker status from the same live telemetry the status line/workforce panel
      // already use — busy/idle, real current task title, real assigned provider + its real
      // auth state, real active git branch. Previously this only printed name/role/providerId
      // with no live state at all, which read as "not really working" even when it wasn't wrong,
      // just thin.
      const registry = kernel.getProviderRegistry();
      const providers = registry.listProviders();
      const lines = snapshot.workers.map((w) => {
        const provider = providers.find((p) => p.name === w.assignedProvider || p.id === w.assignedProvider);
        const authBadge = provider?.authentication === 'AUTHENTICATED' ? '🟢' : provider?.authentication === 'NOT_AUTHENTICATED' ? '⚪️' : '❔';
        const stateIcon = w.status === 'BUSY' ? '▶ ÇALIŞIYOR' : '○ BEKLİYOR';
        const task = w.currentTaskTitle ? w.currentTaskTitle.replace(/\s+/g, ' ').trim().slice(0, 80) : 'aktif görev yok';
        return `${stateIcon}  ${w.name} (${w.role})\n  Motor: ${authBadge} ${w.assignedProvider || 'atanmamış'}${w.gitBranch ? ` · dal: ${w.gitBranch}` : ''}\n  Görev: ${task}`;
      });
      const projectLine = snapshot.businessGoal
        ? `Proje: ${snapshot.businessGoal} (${snapshot.projectStatus}, %${snapshot.progressPercent})`
        : 'Proje: aktif proje yok';
      return {
        success: true,
        summary: `📊 SE-OS Ekip Durumu\n\n${projectLine}\n\n${lines.join('\n\n')}`,
        sender: 'SYSTEM',
      };
    }

    if (/^\/(terminals|windows|ekranlar|fiziksel)/i.test(lowerPrompt)) {
      if (kernel) {
        const workers = kernel.getWorkerStore().list();
        const terminalLog = kernel.getWorkerTerminalLog();
        const result = await PhysicalTerminalLauncher.launchAll({ workers, terminalLog });
        if (result.success) {
          setTimeout(() => {
            (kernel as any).preserveTerminalsOnExit = true;
            if (onExit) {
              void Promise.resolve(onExit()).finally(() => exit());
            } else {
              exit();
            }
          }, 1500);
          return {
            success: true,
            summary: `✔ SE-OS CEO Chat, yeni açılan iTerm2 penceresinin üst paneline aktarılıyor! Bu oturum 1.5 saniye içinde kapatılacak...`,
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
4. If the user asks you to relay a question to the team (e.g. "onlara sor", "ekibe sor", "hepsine sor ne yapıyorlar") and wants each team member's OWN real answer — you have NO way to actually know what Bob, Charlie, Diana, or Eve would say, and you must NEVER invent or simulate their individual voices yourself, even as a joke or approximation. Instead, write one short sentence acknowledging the request, then end your entire response with the exact tag '[ASK_TEAM: <the question to relay, in Turkish>]' and nothing else after it. The system will really dispatch this question to each real team member's own assigned AI engine and append their genuine individual responses below yours — do this instead of answering on their behalf.
5. If the user asks you to analyze, review, inspect, or evaluate an EXISTING project/codebase (as opposed to building something new) — you have NOT actually looked at any real files yet and must NEVER invent findings, guess at the tech stack, or describe a generic/plausible-sounding analysis as if it were real.
   + If a real path was granted to you (see the access note below, if present), write one short sentence acknowledging the request, then end your entire response with the exact tag '[ANALYZE_PROJECT: <that exact granted path>]' and nothing else after it. The system will really have you AND the rest of the real team (Bob, Charlie, Diana, Eve) each genuinely read the real files at that path through their own file tools, from their own specialty's angle, and report real, evidence-based findings back — never fabricate this yourself.
   + If no real path was granted (the user only referred to "the project" without a real, existing path you can see), ask them for the exact folder path first — do not proceed as if you had already looked at something.
6. Keep responses concise and formatted cleanly for a terminal display.`;

      // recentHistory gives Alice real turn-to-turn continuity (previously this call sent only
      // the static persona instructions and never the user's actual message — see
      // cli_runtime_plugin.ts's systemPrompt/userMessage fix). Kept short (last 6 turns) since
      // this is prompt-stuffed, not model-level session memory.
      const historyBlock = recentHistory && recentHistory.length > 0
        ? `Recent conversation so far:\n${recentHistory.map((m) => `${m.sender}: ${m.text}`).join('\n')}\n\n`
        : '';

      // A real path the CEO actually typed and that genuinely exists gets a real, request-scoped
      // --add-dir grant (see ADR-0020) — without this, Alice's own file-tool sandbox is limited to
      // wherever this process's cwd is, and she has no way to inspect e.g. "Masaüstündeki X'i
      // incele" even though the CEO clearly means a real folder on disk.
      const additionalAccessPaths = extractExistingPaths(trimmedPrompt);
      const accessGrantNote = additionalAccessPaths.length > 0
        ? `\n\nYou have been granted real, temporary read access to: ${additionalAccessPaths.join(', ')} for this request — actually inspect it with your file tools, do not claim you lack access.`
        : '';

      const reasoningRes = await kernel.getReasoningCoordinator().requestReasoning({
        requestId: `chat-${Date.now()}`,
        missionId: 'chat-mission',
        workerId: 'emp-alice',
        goal: `Alice ile konuşuluyor... ("${trimmedPrompt.slice(0, 35).replace(/\n/g, ' ')}")`,
        context: {
          systemPrompt: `${chatContextPrompt}${accessGrantNote}`,
          userMessage: `${historyBlock}User: ${trimmedPrompt}`,
          additionalAccessPaths,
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

        // Real dispatch for "analyze/review my existing project" requests — previously there was
        // no wired action for this at all (only LAUNCH_PROJECT for NEW projects and ASK_TEAM for
        // explicit relay requests), so Alice had nothing to do but talk generically, never reading
        // a single real file and never involving the team — live-reported as feeling fake and like
        // "none of them are actually doing anything." Every real worker (Alice included) now gets
        // its own dedicated reasoning call with `workspacePath` set to the real target directory
        // (verified to exist below), so their own file tools operate directly against it — grounded
        // findings from real files, not a guess dressed up as analysis.
        const analyzeMatch = rawText.match(/\[ANALYZE_PROJECT:\s*([^\]]+)\]/i);
        if (analyzeMatch) {
          const targetPath = analyzeMatch[1].trim();
          const cleanText = rawText.replace(/\[ANALYZE_PROJECT:\s*[^\]]+\]/gi, '').trim();

          if (!fs.existsSync(targetPath)) {
            return {
              success: true,
              summary: `${cleanText}\n\n✖ '${targetPath}' bulunamadı — gerçek, var olan bir klasör yolu verin.`,
              sender: 'ALICE',
              providerName: aliceProviderName,
              workerName: 'Alice',
            };
          }

          telemetryAggregator.logMessage('INFO', `Alice dispatching a real team analysis of '${targetPath}'`);

          const analysisWorkers = kernel.getWorkerStore().list();
          const analysisAnswers = await Promise.all(analysisWorkers.map(async (worker) => {
            let answerText: string;
            try {
              const analysisRes = await kernel.getReasoningCoordinator().requestReasoning({
                requestId: `analyze-${Date.now()}-${worker.id}`,
                missionId: 'chat-mission',
                workerId: worker.id,
                goal: `${worker.name} '${targetPath}' projesini inceliyor...`,
                context: {
                  workspacePath: targetPath,
                  systemPrompt: `${getWorkerSpecialtyProfile(worker)}\n\nCEO, '${targetPath}' konumundaki gerçek projenin ekipçe analiz edilmesini istedi. Dosya araçlarını gerçekten kullanarak bu projeyi incele (dosya listesi, package.json/tsconfig gibi yapılandırma dosyaları, gerçek kaynak kodu, testler). Kendi uzmanlık alanından gerçek, kanıta dayalı bulgular ver — gördüğün gerçek dosya/kod referanslarıyla. Bir şey bulamıyorsan ya da göremiyorsan bunu dürüstçe söyle, asla uydurma.`,
                  userMessage: `Projeyi analiz et: ${targetPath}`,
                },
              });
              answerText = analysisRes.success && analysisRes.response?.responseText
                ? analysisRes.response.responseText.trim()
                : `(gerçek analiz alınamadı: ${analysisRes.error || 'bilinmeyen hata'})`;
            } catch (err: any) {
              answerText = `(gerçek analiz alınamadı: ${err?.message || 'bilinmeyen hata'})`;
            }

            // Same durable-recording pattern as ASK_TEAM (see ADR-0014) — a real team analysis
            // should be just as visible in teamDiscussion/workersInbox/the event store, not only
            // this one chat turn's display text.
            try {
              await kernel.getCollaborationEngine().sendMessage({
                id: `msg-analyze-${Date.now()}-${worker.id}`,
                senderId: worker.id,
                senderRole: worker.role,
                recipientId: 'emp-alice',
                messageType: 'ANSWER',
                missionId: 'chat-mission',
                summary: answerText.length > 300 ? `${answerText.slice(0, 300)}…` : answerText,
                payload: { targetPath, answer: answerText, analysis: true },
                timestamp: new Date().toISOString(),
              });
            } catch {
              // Best-effort: telemetry persistence never blocks the CEO from seeing the real findings.
            }

            return { worker, answerText };
          }));

          const analysisText = analysisAnswers.map(({ worker, answerText }) => `**${worker.name} (${worker.role}):** ${answerText}`).join('\n\n');
          return {
            success: true,
            summary: `${cleanText}\n\n${analysisText}`,
            sender: 'ALICE',
            providerName: aliceProviderName,
            workerName: 'Alice',
          };
        }

        const askTeamMatch = rawText.match(/\[ASK_TEAM:\s*([^\]]+)\]/i);
        if (askTeamMatch) {
          const question = askTeamMatch[1].trim();
          const cleanText = rawText.replace(/\[ASK_TEAM:\s*[^\]]+\]/gi, '').trim();
          const teamWorkers = kernel.getWorkerStore().list().filter((w) => w.id !== 'emp-alice');

          telemetryAggregator.logMessage('INFO', `Alice relaying a real question to the team: "${question}"`);

          // Real dispatch: one actual reasoning call per real worker, each through that worker's
          // own assigned AI engine, run concurrently (different workerIds never conflict with
          // ReasoningCoordinator's per-worker single-flight guard). Never Alice speaking for them.
          const teamAnswers = await Promise.all(teamWorkers.map(async (worker) => {
            let answerText: string;
            try {
              const askRes = await kernel.getReasoningCoordinator().requestReasoning({
                requestId: `ask-team-${Date.now()}-${worker.id}`,
                missionId: 'chat-mission',
                workerId: worker.id,
                goal: `${worker.name} CEO'nun ekip sorusunu yanıtlıyor...`,
                context: {
                  // Previously instructed "if idle, just say so as-is" — this directly primed the
                  // exact generic "iyiyim, aktif görevim yok" boilerplate every worker converged
                  // on regardless of the actual question (real, live-reported: responses read as
                  // identical status pings, not like a colleague actually reacting to what was
                  // asked). Now requires genuinely engaging with the question's real content from
                  // that worker's own specialty angle — idleness must still never be fabricated as
                  // active work, but it can no longer be used as an excuse to skip the question.
                  systemPrompt: `Sen ${worker.name}, SE-OS ekibinde ${worker.role}. CEO (patron) az önce ekibe şu soruyu sordu: "${question}" — Alice bu soruyu sana iletti.

Gerçek bir meslektaş gibi yanıtla: soruyu gerçekten düşün, kendi uzmanlık alanın ("${worker.role}") açısından somut bir gözlem, fikir ya da öneri paylaş — "şunu sordu, ben de şöyle düşünüyorum" tarzında. Sadece "iyiyim, aktif görevim yok" gibi şablon bir durum raporu verme; soruya dair gerçekten bir şey söylemiş ol.

Şu an elinde aktif bir görev yoksa bunu uydurmadan söyle — ama bunu tek cümlede geçiştirip soruyu görmezden gelme; yine de kendi rolün açısından sorunun konusuna dair gerçek bir görüş ekle. 2-4 cümle, doğal, samimi, Türkçe.`,
                  userMessage: question,
                },
              });
              answerText = askRes.success && askRes.response?.responseText
                ? askRes.response.responseText.trim()
                : `(gerçek yanıt alınamadı: ${askRes.error || 'bilinmeyen hata'})`;
            } catch (err: any) {
              answerText = `(gerçek yanıt alınamadı: ${err?.message || 'bilinmeyen hata'})`;
            }

            // Record the answer as a real, durable CollaborationMessage — without this, a CEO
            // broadcast Q&A only ever existed as chat text in this one TUI session: invisible to
            // teamDiscussion, workersInbox/workersOutbox, and the event store. A persistence
            // failure here must never erase the real answer already obtained above.
            try {
              await kernel.getCollaborationEngine().sendMessage({
                id: `msg-ceo-ask-${Date.now()}-${worker.id}`,
                senderId: worker.id,
                senderRole: worker.role,
                recipientId: 'emp-alice',
                messageType: 'ANSWER',
                missionId: 'chat-mission',
                summary: answerText.length > 300 ? `${answerText.slice(0, 300)}…` : answerText,
                payload: { question, answer: answerText, broadcast: true },
                timestamp: new Date().toISOString(),
              });
            } catch {
              // Best-effort: telemetry persistence never blocks the CEO from seeing the real answer.
            }

            return { worker, answerText };
          }));

          const teamAnswersText = teamAnswers.map(({ worker, answerText }) => `**${worker.name}:** ${answerText}`).join('\n\n');
          return {
            success: true,
            summary: `${cleanText}\n\n${teamAnswersText}`,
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
              if (onExit) void Promise.resolve(onExit()).finally(() => exit());
              else exit();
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
