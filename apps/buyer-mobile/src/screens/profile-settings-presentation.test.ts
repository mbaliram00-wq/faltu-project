// @vitest-environment node
// Source-contract checks; full account/preference journeys require runtime testing.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const edit = read('./EditProfileScreen.tsx');
const settings = read('./SettingsScreen.tsx');
const notifications = read('./NotificationSettingsScreen.tsx');
const privacy = read('./PrivacyScreen.tsx');

describe('buyer profile and settings presentation', () => {
  it('prevents editing or saving before a successful profile read and exposes retry', () => {
    expect(edit).toContain('editable={loaded && !loading && !saving}');
    expect(edit).toContain('if (!signedIn || !scope.active || scope.pending || saving || loading || !loaded) return;');
    expect(edit).toContain('testID="edit-load-retry"');
    expect(edit).toContain("t('edit.loadFailed')");
  });

  it('includes the current email in the save callback and shows saving feedback', () => {
    expect(edit).toContain('[api, name, email, navigation, saving, loading, loaded, signedIn, t]');
    expect(edit).toContain("saving ? t('edit.saving')");
    expect(edit).toContain('scope.pending = true;');
    expect(edit).toContain('scope.pending = false;');
    expect(edit).toContain('scope.active && scope.generation === owner');
    expect(edit).toContain('scope.generation += 1;');
    expect(edit).toContain('if (!current()) return;');
    expect(edit).toContain('if (current()) setStatus(errorMessage(e));');
    expect(edit).toContain('key={scope.revision} signedIn={Boolean(token)}');
    expect(edit).toContain('if (!signedIn) {');
    expect(edit).toContain('{signedIn && !loading && !loaded ? (');
  });

  it('does not interpret a failed address read as an empty address book', () => {
    expect(settings).not.toContain('api.listDeliveryPins().catch(() => ({ items: [] }))');
    expect(settings).toContain('setPinsKnown(true)');
    expect(settings).toContain("pinsKnown ? pinLabel ?? t('profile.addPin') : t('profile.unavailable')");
    expect(settings).toContain("t('settings.permissionFailed')");
    expect(settings).toContain('if (accountScope.token !== token)');
    expect(settings).toContain('setMe(null);');
    expect(settings).toContain('setPinLabel(null);');
    expect(settings).toContain('alive && activeScope.current === accountScope');
    expect(settings).toContain('if (!accountScope.token)');
    expect(settings).toContain('}, [api, accountScope])');
    expect(settings.indexOf('Location.getForegroundPermissionsAsync()')).toBeLessThan(settings.indexOf('Promise.allSettled(['));
  });

  it('distinguishes unknown notification permissions and unloaded quiet hours', () => {
    expect(notifications).toContain("t('notificationSettings.permissionUnknown')");
    expect(notifications).toContain("!prefs ? t('profile.unavailable')");
    expect(notifications).toContain('onPress={() => void recheckPermission()}');
    expect(notifications).toContain('key={scope.revision} signedIn={Boolean(token)}');
    expect(notifications).toContain('if (!signedIn) {');
    expect(notifications).toContain('request === scope.readSequence');
    expect(notifications).toContain('request === scope.permissionSequence');
    expect(notifications).toContain('scope.generation += 1;');
    expect(notifications).toContain('.then((result) => { if (current()) setPrefs(result); })');
    expect(notifications.match(/if \(!current\(\)\) return;\s*setPrefs\(saved\);/g)).toHaveLength(2);
  });

  it('presents pending preference saves and disables other visible preference controls', () => {
    expect(notifications).toContain('disabled={Boolean(busyChannel) || savingQuiet}');
    // Both mutation paths acquire the same synchronous lock before awaiting the API.
    expect(notifications).toContain('const preferenceWritePending = useRef(false)');
    expect(notifications.match(/if \(!signedIn \|\| !scope\.active \|\| !prefs \|\| loading \|\| preferenceWritePending\.current\) return;\s*preferenceWritePending\.current = true;/g)).toHaveLength(2);
    expect(notifications.match(/finally \{\s*if \(current\(\)\) \{\s*preferenceWritePending\.current = false;/g)).toHaveLength(2);
    expect(notifications).toContain('disabled={!prefs || loading || savingQuiet || Boolean(busyChannel)}');
    expect(notifications).toContain('loading={savingQuiet}');
    expect(notifications).toContain('onPress: () => applyQuiet(p.start, p.end)');
    expect(notifications).toContain('prefs?.quietStart === p.start && prefs?.quietEnd === p.end');
  });

  it('keeps privacy errors announced and retry targets accessible', () => {
    expect(privacy).toContain('minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET');
    expect(privacy).toContain('accessibilityRole="alert" accessibilityLiveRegion="polite"');
  });
});
