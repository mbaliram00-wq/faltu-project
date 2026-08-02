import { describe, it, expect, vi } from 'vitest';
import { ScimProvisioning, memScimKv, ScimError } from './index.js';

function setup() {
  const kv = memScimKv();
  const onProvisioned = vi.fn(async () => ({ userId: 'internal-1' }));
  const onDeactivate = vi.fn(async () => {});
  const onDeleted = vi.fn(async () => {});
  const scim = new ScimProvisioning(kv, { onProvisioned, onDeactivate, onDeleted });
  return { kv, scim, onProvisioned, onDeactivate, onDeleted };
}

describe('ScimProvisioning users', () => {
  it('creates a user, maps internal id, idempotent-ish on duplicate userName', async () => {
    const { scim, onProvisioned } = setup();
    const u = await scim.createUser({ externalId: 'ext-1', userName: 'Alice@acme.com', displayName: 'Alice' });
    expect(u.userName).toBe('alice@acme.com');
    expect(u.internalUserId).toBe('internal-1');
    expect(u.active).toBe(true);
    expect(onProvisioned).toHaveBeenCalledTimes(1);
    await expect(
      scim.createUser({ userName: 'ALICE@acme.com' }),
    ).rejects.toBeInstanceOf(ScimError);
  });

  it('rejects duplicate externalId', async () => {
    const { scim } = setup();
    await scim.createUser({ externalId: 'ext-1', userName: 'a@x.com' });
    await expect(
      scim.createUser({ externalId: 'ext-1', userName: 'b@x.com' }),
    ).rejects.toBeInstanceOf(ScimError);
  });

  it('lists with filter', async () => {
    const { scim } = setup();
    await scim.createUser({ userName: 'a@x.com', externalId: 'e1' });
    await scim.createUser({ userName: 'b@x.com', externalId: 'e2' });
    expect(await scim.listUsers('userName eq "b@x.com"')).toHaveLength(1);
    expect(await scim.listUsers('active eq true')).toHaveLength(2);
  });

  it('deactivate fires onDeactivate; reactivate not', async () => {
    const { scim, onDeactivate } = setup();
    const u = await scim.createUser({ userName: 'a@x.com' });
    await scim.patchUser(u.id, [{ op: 'replace', path: 'active', value: false }]);
    expect(onDeactivate).toHaveBeenCalledTimes(1);
    expect((await scim.getUser(u.id))?.active).toBe(false);
    await scim.patchUser(u.id, [{ op: 'replace', path: 'active', value: true }]);
    expect(onDeactivate).toHaveBeenCalledTimes(1);
  });

  it('deleteUser fires onDeleted and clears indexes', async () => {
    const { scim, onDeleted } = setup();
    const u = await scim.createUser({ userName: 'a@x.com', externalId: 'e1' });
    expect(await scim.deleteUser(u.id)).toBe(true);
    expect(await scim.getUser(u.id)).toBeNull();
    expect(await scim.getUserByUserName('a@x.com')).toBeNull();
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });
});

describe('ScimProvisioning groups', () => {
  it('creates group, syncs membership to users, patches membership', async () => {
    const { scim } = setup();
    const u1 = await scim.createUser({ userName: 'a@x.com' });
    const u2 = await scim.createUser({ userName: 'b@x.com' });
    const g = await scim.createGroup({ displayName: 'Finance', members: [{ value: u1.id }] });
    expect(g.members).toHaveLength(1);
    expect((await scim.getUser(u1.id))?.groups).toContainEqual(expect.objectContaining({ value: g.id }));
    await scim.patchGroup(g.id, [
      { op: 'add', path: 'members', value: [{ value: u2.id }] },
    ]);
    expect((await scim.getGroup(g.id))?.members).toHaveLength(2);
    await scim.patchGroup(g.id, [
      { op: 'remove', path: `members[value eq "${u1.id}"]` },
    ]);
    expect((await scim.getGroup(g.id))?.members.map((m) => m.value)).toEqual([u2.id]);
  });

  it('deletes group', async () => {
    const { scim } = setup();
    const g = await scim.createGroup({ displayName: 'Ops' });
    expect(await scim.deleteGroup(g.id)).toBe(true);
    expect(await scim.getGroup(g.id)).toBeNull();
    expect(await scim.listGroups()).toHaveLength(0);
  });
});
