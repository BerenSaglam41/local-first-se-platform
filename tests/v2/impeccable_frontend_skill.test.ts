import { Worker } from '../../src/v2/domain/employees/worker';
import {
  IMPECCABLE_FRONTEND_SKILL,
  installImpeccableSkill,
  shouldUseImpeccableFrontendSkill,
} from '../../src/v2/application/worker/impeccable_frontend_skill';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

describe('Impeccable frontend skill routing', () => {
  it('routes UI work by capability, regardless of provider', () => {
    const backend = new Worker('bob', 'Bob', 'Backend Engineer', 'Backend', ['backend']);
    expect(shouldUseImpeccableFrontendSkill(backend, 'Implement responsive dashboard layout')).toBe(true);
    expect(IMPECCABLE_FRONTEND_SKILL).toContain('.agents/skills/impeccable/SKILL.md');
  });

  it('does not load frontend playbook for backend-only work', () => {
    const backend = new Worker('bob', 'Bob', 'Backend Engineer', 'Backend', ['backend']);
    expect(shouldUseImpeccableFrontendSkill(backend, 'Add database schema and JWT middleware')).toBe(false);
  });

  it('does not load the browser design workflow for a QA documentation task', () => {
    const diana = new Worker('diana', 'Diana', 'QA & Accessibility Engineer', 'QA', ['QA', 'accessibility', 'screenshot']);
    expect(shouldUseImpeccableFrontendSkill(diana, 'Generate API documentation and OpenAPI specifications')).toBe(false);
  });

  it('installs the complete skill package into the worker workspace', () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'seos-impeccable-'));
    expect(installImpeccableSkill(workspace)).toBe(true);
    expect(fs.existsSync(path.join(workspace, '.agents/skills/impeccable/SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(workspace, '.agents/skills/impeccable/reference/craft-floor.md'))).toBe(true);
  });
});
