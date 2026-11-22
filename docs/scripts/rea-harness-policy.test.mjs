import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const readRootJson = (file) => JSON.parse(
  readFileSync(new URL('../../' + file, import.meta.url), 'utf8'),
);

describe('REA harness requires explicit client authorization', () => {
  it('does not auto-start REA for clients that trust project .mcp.json', () => {
    const mcp = readRootJson('.mcp.json');
    expect(mcp.mcpServers?.['chrome-devtools']).toBeDefined();
    expect(Object.hasOwn(mcp.mcpServers, 'rea')).toBe(false);
  });

  it('keeps the only committed REA launcher pinned and disabled in OpenCode', () => {
    const config = readRootJson('opencode.json');
    expect(config.mcp?.rea).toMatchObject({
      type: 'local',
      enabled: false,
      command: ['npx', '-y', 'rea-agents@6.10.1', 'mcp'],
    });
  });

  it('does not install the research harness as a commerce runtime dependency', () => {
    const pkg = readRootJson('package.json');
    for (const scope of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      expect(pkg[scope]?.['rea-agents']).toBeUndefined();
    }
  });
});
