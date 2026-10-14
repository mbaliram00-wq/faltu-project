import { describe, it, expect } from 'vitest';
import { assertPublicWebhookUrl, assertPublicResolvedHost, isBlockedIp, isBlockedHostname, } from './url-guard.js';
describe('url-guard (webhook SSRF, audit H3)', () => {
    it('rejects private IPv4 ranges and loopback', () => {
        expect(isBlockedIp('127.0.0.1')).toBe(true);
        expect(isBlockedIp('10.0.0.5')).toBe(true);
        expect(isBlockedIp('172.16.0.1')).toBe(true);
        expect(isBlockedIp('172.31.255.255')).toBe(true);
        expect(isBlockedIp('192.168.1.1')).toBe(true);
        expect(isBlockedIp('169.254.169.254')).toBe(true);
        expect(isBlockedIp('0.0.0.0')).toBe(true);
    });
    it('allows public IPv4', () => {
        expect(isBlockedIp('8.8.8.8')).toBe(false);
        expect(isBlockedIp('1.1.1.1')).toBe(false);
        expect(isBlockedIp('93.184.216.34')).toBe(false);
    });
    it('rejects loopback and IPv6 private ranges', () => {
        expect(isBlockedIp('::1')).toBe(true);
        expect(isBlockedIp('::ffff:127.0.0.1')).toBe(true);
        expect(isBlockedIp('fc00::1')).toBe(true);
        expect(isBlockedIp('fe80::1')).toBe(true);
        expect(isBlockedIp('::')).toBe(true);
    });
    it('allows public IPv6', () => {
        expect(isBlockedIp('2606:4700:4700::1111')).toBe(false);
    });
    it('blocks localhost / .local / .internal hostnames', () => {
        expect(isBlockedHostname('localhost')).toBe(true);
        expect(isBlockedHostname('db.internal')).toBe(true);
        expect(isBlockedHostname('printer.local')).toBe(true);
        expect(isBlockedHostname('webhook.example.com')).toBe(false);
        expect(isBlockedHostname('[::1]')).toBe(true);
        expect(isBlockedHostname('[fe80::1]')).toBe(true);
    });
    it('assertPublicWebhookUrl rejects private/bad urls, accepts public', () => {
        expect(() => assertPublicWebhookUrl('http://127.0.0.1:5432/hook')).toThrow();
        expect(() => assertPublicWebhookUrl('http://10.0.0.1/hook')).toThrow();
        expect(() => assertPublicWebhookUrl('http://169.254.169.254/latest/meta-data')).toThrow();
        expect(() => assertPublicWebhookUrl('http://db.internal/hook')).toThrow();
        expect(() => assertPublicWebhookUrl('ftp://example.com/hook')).toThrow();
        expect(() => assertPublicWebhookUrl('not a url')).toThrow();
        expect(() => assertPublicWebhookUrl('https://hooks.example.com/pay')).not.toThrow();
        expect(() => assertPublicWebhookUrl('http://93.184.216.34:8080/hook')).not.toThrow();
        expect(() => assertPublicWebhookUrl('http://[::1]:8080/hook')).toThrow();
        expect(() => assertPublicWebhookUrl('http://[fe80::1]/hook')).toThrow();
        expect(() => assertPublicWebhookUrl('http://[2606:2800:220:1:248:1893:25c8:1946]/hook')).not.toThrow();
    });
    it('assertPublicResolvedHost rejects hosts resolving into private space', async () => {
        await expect(assertPublicResolvedHost('127.0.0.1')).rejects.toThrow();
        await expect(assertPublicResolvedHost('8.8.8.8')).resolves.toBeUndefined();
    });
});
//# sourceMappingURL=url-guard.test.js.map