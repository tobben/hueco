import { describe, expect, it } from 'vitest';
import { installKind, type InstallContext } from './installHint';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0 Mobile/15E148 Safari/604.1';
const IPHONE_WEBVIEW = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0 Mobile Safari/537.36';
const DESKTOP = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0 Safari/537.36';

const ctx = (o: Partial<InstallContext>): InstallContext => ({ userAgent: DESKTOP, standalone: false, isWeb: true, canPrompt: false, ...o });

describe('installKind', () => {
  it('visar Dela-menyn på iPhone i Safari och i Chrome på iOS', () => {
    expect(installKind(ctx({ userAgent: IPHONE }))).toBe('ios');
    expect(installKind(ctx({ userAgent: IPHONE_CHROME }))).toBe('ios');
  });
  it('känner igen en iPad som utger sig för att vara en Mac', () => {
    expect(installKind(ctx({ userAgent: DESKTOP.replace('X11; Linux x86_64', 'Macintosh; Intel Mac OS X 10_15_7'), touchMac: true }))).toBe('ios');
  });
  it('visar inget i en inbyggd webbvy på iOS (där finns ingen Dela-meny för det)', () => {
    expect(installKind(ctx({ userAgent: IPHONE_WEBVIEW }))).toBeNull();
  });
  it('föredrar den riktiga installationsknappen när webbläsaren erbjuder den', () => {
    expect(installKind(ctx({ userAgent: ANDROID, canPrompt: true }))).toBe('prompt');
    expect(installKind(ctx({ userAgent: DESKTOP, canPrompt: true }))).toBe('prompt');
  });
  it('visar menystegen på Android utan prompt', () => {
    expect(installKind(ctx({ userAgent: ANDROID }))).toBe('android');
  });
  it('visar inget på en dator utan prompt', () => {
    expect(installKind(ctx({ userAgent: DESKTOP }))).toBeNull();
  });
  it('visar inget när appen redan är installerad eller körs som native-app', () => {
    expect(installKind(ctx({ userAgent: IPHONE, standalone: true }))).toBeNull();
    expect(installKind(ctx({ userAgent: ANDROID, canPrompt: true, standalone: true }))).toBeNull();
    expect(installKind(ctx({ userAgent: IPHONE, isWeb: false }))).toBeNull();
  });
});
