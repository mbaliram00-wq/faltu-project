// Source-contract regressions for buyer screens that previously bypassed LocaleProvider.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const favorites = read('./FavoritesScreen.tsx');
const notifications = read('./NotificationsScreen.tsx');
const notificationSettings = read('./NotificationSettingsScreen.tsx');
const settings = read('./SettingsScreen.tsx');

describe('buyer auxiliary screen localization', () => {
  it('uses localized Favourites title, actions, accessibility labels and empty state', () => {
    expect(favorites).toContain("import { useLocale } from '../i18n/LocaleProvider'");
    expect(favorites).toContain("t('favorites.title')");
    expect(favorites).toContain("t('favorites.addAll')");
    expect(favorites).toContain("t('favorites.emptyTitle')");
    expect(favorites).toContain("t('favorites.openItemA11y')");
    expect(favorites).toContain("t('favorites.removeA11y')");
  });

  it('uses selected locale for notification inbox labels and timestamp formatting', () => {
    expect(notifications).toContain("import { useLocale } from '../i18n/LocaleProvider'");
    expect(notifications).toContain("t('notifications.title')");
    expect(notifications).toContain("t('notifications.unread')");
    expect(notifications).toContain("t('notifications.emptyTitle')");
    expect(notifications).toContain("locale === 'en' ? 'en-IN' : 'hi-IN'");
  });

  it('separates device permission from server notification channel choices', () => {
    expect(notificationSettings).toContain("t('notificationSettings.devicePermission')");
    expect(notificationSettings).toContain("t('notificationSettings.permissionIntro')");
    expect(notificationSettings).toContain("t('notificationSettings.channels')");
    expect(notificationSettings).toContain("t(`notificationSettings.${c.key}Description`)");
    expect(notificationSettings).toContain("t('notificationSettings.quietBody')");
    expect(notificationSettings).toContain("t('notificationSettings.saveFailed')");
  });

  it('localizes the remaining support, account and developer sections in Settings', () => {
    expect(settings).toContain("t('settings.support')");
    expect(settings).toContain("t('settings.reportIssue')");
    expect(settings).toContain("t('settings.accountDeviceOnly')");
    expect(settings).toContain("t('settings.developer')");
    expect(settings).toContain("t('settings.staySignedIn')");
  });
});
