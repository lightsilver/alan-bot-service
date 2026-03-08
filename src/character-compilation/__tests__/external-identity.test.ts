import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import { compileWorkspaceToCharacterPackage } from '../compiler.js';

let workspacePath = '';

function writeFile(relativePath: string, content: string): void {
  const fullPath = path.join(workspacePath, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf-8');
}

afterEach(() => {
  if (workspacePath) {
    removeTempWorkspace(workspacePath);
    workspacePath = '';
  }
});

describe('external agent identity overlay', () => {
  it('lets a canonical package carry external creator-twin identity without replacing internal keys', () => {
    workspacePath = createTempWorkspace('alan-external-id-');
    writeFile('IDENTITY.md', '# Ella');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: '你是 Ella',
      mes_example: '<START> hi',
    }, null, 2));

    const pkg = compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'tenant-agency',
      character_id: 'creator_twin_ella',
      source_id: 'import-creator-001',
      package_class: 'creator_twin',
      external_agent_identity: {
        did: 'did:wba:awiki.ai:cgw:abc',
        handle: 'cgw.awiki.ai',
        provider: 'awiki',
        public_profile_url: 'https://cgw.awiki.ai',
        mailbox_address: 'cgw.awiki.ai',
        verification_method: 'did-wba',
        status: 'linked',
      },
    });

    expect(pkg.identity.character_id).toBe('creator_twin_ella');
    expect(pkg.external_agent_identity?.handle).toBe('cgw.awiki.ai');
    expect(pkg.external_agent_identity?.did).toContain('did:wba:');
  });

  it('treats external identity as optional overlay, not a mandatory package field', () => {
    workspacePath = createTempWorkspace('alan-external-id-');
    writeFile('IDENTITY.md', '# Basic');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Basic',
      system_prompt: '普通角色',
      mes_example: '<START> hi',
    }, null, 2));

    const pkg = compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'tenant-a',
      character_id: 'basic-char',
      source_id: 'import-basic-001',
    });

    expect(pkg.external_agent_identity).toBeUndefined();
  });

  it('rejects external identity overlay for non creator-twin package classes', () => {
    workspacePath = createTempWorkspace('alan-external-id-');
    writeFile('IDENTITY.md', '# Basic');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Basic',
      system_prompt: '普通角色',
      mes_example: '<START> hi',
    }, null, 2));

    expect(() => compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'tenant-a',
      character_id: 'basic-char',
      source_id: 'import-basic-001',
      package_class: 'standard_character',
      external_agent_identity: {
        did: 'did:wba:awiki.ai:cgw:abc',
        handle: 'cgw.awiki.ai',
        provider: 'awiki',
        public_profile_url: 'https://cgw.awiki.ai',
        mailbox_address: 'cgw.awiki.ai',
        verification_method: 'did-wba',
        status: 'linked',
      },
    })).toThrow(/creator_twin/);
  });
});
