import { Worker } from '../../domain/employees/worker';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Small, provider-neutral skill manifest. Only the assigned worker's skills are
 * copied into an isolated workspace; the full skill text is never pasted into a
 * provider prompt.
 */
export const WORKER_SKILL_MANIFEST: Record<string, string[]> = {
  alice: ['define-goal', 'brainstorming', 'writing-plans'],
  bob: ['test-driven-development', 'systematic-debugging'],
  charlie: ['security-threat-model', 'security-best-practices', 'verification-before-completion'],
  diana: ['playwright', 'screenshot', 'impeccable'],
  eve: ['verification-before-completion'],
};

function workerKey(worker?: Worker): string {
  return worker?.name.trim().toLowerCase().split(/\s+/)[0] || '';
}

export function getAssignedSkillNames(worker?: Worker): string[] {
  return WORKER_SKILL_MANIFEST[workerKey(worker)] || [];
}

export function getWorkerSkillBootstrap(worker?: Worker): string {
  const skills = getAssignedSkillNames(worker);
  if (skills.length === 0) return '';
  return `\nASSIGNED SKILLS: Read only the relevant installed SKILL.md files before acting: ${skills.map((name) => `.agents/skills/${name}/SKILL.md`).join(', ')}. Follow their workflow, but keep output compact and work only within the assigned task.`;
}

/** Copy the selected, already-installed skills to the worker's isolated workspace. */
export function installWorkerSkills(workspacePath: string, worker?: Worker): string[] {
  const sourceRoot = path.resolve(process.cwd(), '.agents/skills');
  const installed: string[] = [];
  for (const skill of getAssignedSkillNames(worker)) {
    const source = path.join(sourceRoot, skill);
    const marker = path.join(source, 'SKILL.md');
    if (!fs.existsSync(marker)) continue;
    const target = path.join(workspacePath, '.agents/skills', skill);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.cpSync(source, target, { recursive: true, force: true });
    if (fs.existsSync(path.join(target, 'SKILL.md'))) installed.push(skill);
  }
  return installed;
}
