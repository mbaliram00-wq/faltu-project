import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const APPS = join(ROOT, 'apps');
const mobile = ['buyer-mobile', 'delivery-mobile', 'restaurant-mobile', 'dark-store-mobile', 'picker-mobile'];
const web = ['buyer-web', 'admin-web', 'restaurant-web', 'dark-store-web', 'manager-web', 'support-web', 'supplier-web'];
const removed = [
  'admin-mobile', 'manager-mobile', 'support-mobile', 'supplier-mobile',
  'picker-web', 'rider-web',
];
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

describe('Faltu active client portfolio', () => {
  it('contains exactly the approved deployable client workspaces', () => {
    const found = readdirSync(APPS, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /-(?:mobile|web)$/.test(entry.name))
      .filter((entry) => existsSync(join(APPS, entry.name, 'package.json')))
      .map((entry) => entry.name)
      .sort();
    expect(found).toEqual([...mobile, ...web].sort());

    for (const app of removed) {
      expect(existsSync(join(APPS, app))).toBe(false);
    }
    for (const app of mobile) {
      expect(existsSync(join(APPS, app, 'android/settings.gradle'))).toBe(true);
    }
  });

  it('keeps valid Make targets and treats cleanup as non-destructive', () => {
    const makefile = read('Makefile');
    for (const app of [...mobile, ...web]) {
      expect(makefile).toContain('\n' + app + ':\n');
      expect(makefile).toContain('make ' + app + ' —');
    }
    expect(makefile.split('\n').filter((line) => line.trim() === ':')).toEqual([]);
    expect(makefile).not.toContain('make  —');
    expect(makefile).not.toContain('pnpm --filter @faltu/ dev');
    expect(makefile).not.toContain('pnpm --filter @faltu/ start');

    const start = makefile.indexOf('\nclean:\n');
    expect(start).toBeGreaterThanOrEqual(0);
    const clean = makefile.slice(start);
    expect(clean).not.toMatch(/docker compose down -v|db:seed|db:init|db:deploy/);
  });

  it('retains source-call seams for critical former role workflows', () => {
    // This is a static deletion guard, not behavioral parity or role-authorization proof.
    const expectedCalls = [
      ['apps/admin-web/src/main.ts', ['cancelOrder', 'refundPayment', 'assignDispatch', 'resolveReturnRequest']],
      ['apps/manager-web/src/main.ts', ['restockInventory', 'assignDispatch', 'transitionOrderStatus']],
      ['apps/support-web/src/main.ts', ['listSupportCases', 'refundPayment', 'cancelOrder']],
      ['apps/supplier-web/src/main.ts', ['listReplenishments', 'createReplenishment', 'receiveReplenishment']],
      ['apps/picker-mobile/src/hooks/usePicker.ts', ['getOrderPicklist', 'setPickItemPickedQty', 'substituteOrderItem', 'scanStoreBarcode']],
      ['apps/delivery-mobile/src/useRiderData.ts', ['acceptDispatchOffer', 'declineDispatchOffer', 'transitionOrderStatus', 'updateDispatchLocation']],
    ];
    for (const [path, calls] of expectedCalls) {
      const source = read(path);
      for (const name of calls) {
        expect(source, path + ' lost critical workflow call ' + name).toContain(name);
      }
    }
  });

  it('does not keep removed workspaces in live build/test manifests', () => {
    const liveConfigs = [
      'Makefile',
      'package.json',
      '.github/workflows/android-apk-build.yml',
      '.github/workflows/mobile-ci.yml',
      '.github/workflows/ci.yml',
      'docs/EXPO_SDK58_UPGRADE.md',
    ];
    for (const path of liveConfigs) {
      const contents = read(path);
      for (const app of removed) {
        expect(contents, path + ' still mentions removed workspace ' + app).not.toContain(app);
      }
    }

    const lockfile = read('pnpm-lock.yaml');
    for (const app of removed) {
      expect(lockfile).not.toContain('\n  apps/' + app + ':');
    }
    for (const app of mobile) {
      expect(read('.github/workflows/android-apk-build.yml')).toContain(app);
      expect(read('.github/workflows/mobile-ci.yml')).toContain(app);
    }
  });
});
