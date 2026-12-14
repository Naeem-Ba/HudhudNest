import { resolveStagingAppleConfig } from './environment.model';
import { environment as productionEnvironment } from './environment.prod';
import { generatedEnv } from './env.generated';

// The same table drives tools/lib/apple-staging.test.mjs (the build-time check), so the two implementations agree.
import appleCases from '../../tools/lib/apple-staging-cases.json';

interface AppleCase {
  name: string;
  clientId: string;
  redirectUri: string;
  siteUrl?: string;
  ok: boolean;
  expect?: { clientId: string; redirectUri: string };
  error?: string;
}

describe('resolveStagingAppleConfig (Staging never falls back to the Production Apple callback)', () => {
  for (const entry of appleCases.cases as AppleCase[]) {
    it(entry.name, () => {
      const run = () =>
        resolveStagingAppleConfig({
          clientId: entry.clientId,
          redirectUri: entry.redirectUri,
          siteUrl: entry.siteUrl ?? appleCases.siteUrl
        });
      if (entry.ok) {
        expect(run()).toEqual(entry.expect!);
      } else {
        expect(run).toThrowError(new RegExp(entry.error!));
      }
    });
  }

  it('an undefined client id or callback behaves like an empty one', () => {
    expect(resolveStagingAppleConfig({ siteUrl: appleCases.siteUrl })).toEqual({ clientId: '', redirectUri: '' });
    expect(() => resolveStagingAppleConfig({ clientId: 'svc.id', siteUrl: appleCases.siteUrl })).toThrowError(/is missing/);
  });

  it('the failure message names the fix and never contains the Production callback', () => {
    try {
      resolveStagingAppleConfig({ clientId: 'svc.id', siteUrl: appleCases.siteUrl });
      fail('expected a throw');
    } catch (error) {
      expect((error as Error).message).toContain('APPLE_REDIRECT_URI');
      expect((error as Error).message).not.toContain('https://hudhudnest.com');
    }
  });

  it('does not touch Production: its Apple callback default is unchanged', () => {
    const configured = (generatedEnv.APPLE_REDIRECT_URI ?? '').trim();
    expect(productionEnvironment.appleRedirectUri).toBe(configured || 'https://hudhudnest.com/auth/apple/callback');
  });
});
