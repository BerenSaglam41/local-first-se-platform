import { Worker } from '../../domain/employees/worker';
import * as fs from 'fs';
import * as path from 'path';

/**
 * The complete, provider-neutral Impeccable package is vendored at
 * `.agents/skills/impeccable`. Keep the prompt small: agents read the official
 * skill and only the reference/playbook needed for their current UI task.
 */
export const IMPECCABLE_FRONTEND_SKILL = `
IMPECCABLE FRONTEND SKILL (full package installed)
LOCATION: .agents/skills/impeccable/SKILL.md
INSTRUCTION: For UI/frontend work, read SKILL.md before editing, run its context script once for the target, then load only the relevant reference file(s) and reference/craft-floor.md. Use Operate mode unless the user asks for another mode. Apply the complete workflow, commands, accessibility states, responsive checks, and bounded visual QA from the installed skill. Do not paste the skill contents into the chat; spend tokens on implementation and evidence.`;

const FRONTEND_SIGNALS = /front[- ]?end|ui|ux|css|style|design|responsive|component|landing|dashboard|form|screen|layout|visual|accessibility|mobile/i;

/** Skill follows the task capability, not merely a worker's QA/accessibility title. */
export function shouldUseImpeccableFrontendSkill(worker: Worker | undefined, goal: string): boolean {
  // A QA worker may own accessibility, screenshot, or visual skills while reviewing an API or
  // documentation task. Loading the full Impeccable package for those tasks needlessly expands
  // the prompt and can make a headless provider spend minutes on browser-oriented work.
  if (FRONTEND_SIGNALS.test(goal)) return true;
  const workerText = worker ? `${worker.role} ${worker.skills.join(' ')}` : '';
  return /frontend|front-end|product ui|ux engineer/i.test(workerText) && /ui|ux|component|screen|layout|design|style|visual/i.test(goal);
}

export function getImpeccableFrontendSkill(worker: Worker | undefined, goal: string): string {
  return shouldUseImpeccableFrontendSkill(worker, goal) ? IMPECCABLE_FRONTEND_SKILL : '';
}

/**
 * Copies the complete official skill into an isolated worker workspace.
 * This makes the same capability available to Claude, Codex, and Antigravity.
 */
export function installImpeccableSkill(workspacePath: string): boolean {
  const source = path.resolve(process.cwd(), '.agents/skills/impeccable');
  const target = path.join(workspacePath, '.agents/skills/impeccable');
  const marker = path.join(source, 'SKILL.md');

  if (!fs.existsSync(marker)) return false;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
  return fs.existsSync(path.join(target, 'SKILL.md'));
}
