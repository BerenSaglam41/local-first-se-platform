import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Worker } from '../../src/v2/domain/employees/worker';
import { getAssignedSkillNames, installWorkerSkills, WORKER_SKILL_MANIFEST } from '../../src/v2/application/worker/worker_skill_manifest';

describe('role-specific worker skills', () => {
  it('assigns a small, distinct skill set to each default worker', () => {
    expect(getAssignedSkillNames(new Worker('a', 'Alice', 'Planner / Architect', 'Architecture'))).toEqual(
      WORKER_SKILL_MANIFEST.alice
    );
    expect(getAssignedSkillNames(new Worker('b', 'Bob', 'Software Engineer', 'Backend'))).toEqual(
      WORKER_SKILL_MANIFEST.bob
    );
    expect(getAssignedSkillNames(new Worker('c', 'Charlie', 'Security & Reliability Engineer', 'QA'))).toEqual(
      WORKER_SKILL_MANIFEST.charlie
    );
    expect(getAssignedSkillNames(new Worker('d', 'Diana', 'QA & Accessibility Engineer', 'QA'))).toEqual(
      WORKER_SKILL_MANIFEST.diana
    );
    expect(getAssignedSkillNames(new Worker('e', 'Eve', 'Research & Release Verification Engineer', 'Research'))).toEqual(
      WORKER_SKILL_MANIFEST.eve
    );
  });

  it('copies only assigned skills and proves every copied package has SKILL.md', () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'se-os-skills-'));
    try {
      const worker = new Worker('d', 'Diana', 'QA & Accessibility Engineer', 'QA');
      const installed = installWorkerSkills(workspace, worker);
      expect(installed).toEqual(WORKER_SKILL_MANIFEST.diana);
      for (const skill of installed) {
        expect(fs.existsSync(path.join(workspace, '.agents', 'skills', skill, 'SKILL.md'))).toBe(true);
      }
      expect(fs.existsSync(path.join(workspace, '.agents', 'skills', 'security-threat-model'))).toBe(false);
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });

  it('falls back to role matching for configured workers with custom names', () => {
    const worker = new Worker('custom-qa', 'Test Specialist', 'QA & Accessibility Engineer', 'QA');
    expect(getAssignedSkillNames(worker)).toEqual(WORKER_SKILL_MANIFEST.diana);
  });
});
