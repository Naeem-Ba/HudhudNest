import { registerPlugin } from '@capacitor/core';

import { PushNativeGateway, loadMessaging } from './push-native.gateway';

/**
 * These specs use Capacitor's REAL plugin proxy (registerPlugin from @capacitor/core), not a Promise-returning stub:
 * the bug they guard is a property of that proxy. It answers every property, `then` included, with a plugin call, so a
 * promise resolved with the proxy treats it as a thenable, calls `proxy.then(resolve, reject)`, and nobody ever calls
 * back: the promise stays pending for ever (no error, no timeout). On Android that froze every PushNativeGateway call,
 * sign-out included, because the loader returned the plugin straight out of a promise.
 */
describe('PushNativeGateway and the Capacitor plugin proxy', () => {
  type TestPlugin = {
    getToken(): Promise<{ token: string }>;
    deleteToken(): Promise<void>;
    checkPermissions(): Promise<{ receive: string }>;
    requestPermissions(): Promise<{ receive: string }>;
    createChannel(options: { id: string; name: string; importance: number }): Promise<void>;
  };

  let pluginCounter = 0;
  const calls: string[] = [];

  /** A real proxy whose methods answer like the Firebase plugin would. */
  function realProxy(overrides: Partial<Record<keyof TestPlugin, () => Promise<unknown>>> = {}): TestPlugin {
    pluginCounter++;
    return registerPlugin<TestPlugin>(`PushGatewayTestPlugin${pluginCounter}`, {
      web: {
        getToken: overrides.getToken ?? (async () => { calls.push('getToken'); return { token: 'fcm-1' }; }),
        deleteToken: overrides.deleteToken ?? (async () => { calls.push('deleteToken'); }),
        checkPermissions: overrides.checkPermissions ?? (async () => { calls.push('checkPermissions'); return { receive: 'granted' }; }),
        requestPermissions: overrides.requestPermissions ?? (async () => { calls.push('requestPermissions'); return { receive: 'granted' }; }),
        createChannel: overrides.createChannel ?? (async () => { calls.push('createChannel'); })
      }
    });
  }

  const settledWithin = async <T>(promise: Promise<T>, ms = 1000): Promise<{ settled: boolean; value?: T }> =>
    Promise.race([
      promise.then(value => ({ settled: true, value })),
      new Promise<{ settled: boolean }>(resolve => setTimeout(() => resolve({ settled: false }), ms))
    ]);

  function gatewayWith(proxy: TestPlugin, platform: 'android' | 'ios' = 'android'): PushNativeGateway {
    const gateway = new PushNativeGateway();
    gateway.loadPlugin = async () => ({ plugin: proxy as never });
    spyOn(gateway, 'platform').and.returnValue(platform);
    return gateway;
  }

  beforeEach(() => { calls.length = 0; });

  it('documents the hazard: a Capacitor plugin proxy answers `then` with a function, so it is a thenable', () => {
    const proxy = realProxy() as unknown as Record<string, unknown>;

    expect(typeof proxy['then']).toBe('function');
  });

  it('the loader hands the plugin out inside an object that is not a thenable', async () => {
    const result = await settledWithin(loadMessaging());

    expect(result.settled).withContext('loadMessaging() must settle').toBeTrue();
    expect((result.value as unknown as Record<string, unknown>)['then']).toBeUndefined();
    expect(result.value?.plugin).toBeDefined();
  });

  it('wrapping a real proxy in an object lets a promise settle (the pattern the gateway uses)', async () => {
    const proxy = realProxy();
    const load = async () => ({ plugin: proxy });

    const loaded = await settledWithin(load());
    expect(loaded.settled).toBeTrue();

    const token = await settledWithin(loaded.value!.plugin.getToken());
    expect(token.value).toEqual({ token: 'fcm-1' });
  });

  it('getToken answers through a real proxy', async () => {
    expect(await settledWithin(gatewayWith(realProxy()).getToken())).toEqual({ settled: true, value: 'fcm-1' });
  });

  it('getToken: an empty token is null', async () => {
    const gateway = gatewayWith(realProxy({ getToken: async () => ({ token: '' }) }));

    expect(await settledWithin(gateway.getToken())).toEqual({ settled: true, value: null });
  });

  it('getToken: a rejecting plugin rejects (callers decide), it does not hang', async () => {
    const gateway = gatewayWith(realProxy({ getToken: async () => { throw new Error('no play services'); } }));
    let rejected = false;

    const result = await settledWithin(gateway.getToken().catch(() => { rejected = true; return null; }));

    expect(result.settled).toBeTrue();
    expect(rejected).toBeTrue();
  });

  it('checkPermission maps granted / denied / anything else to prompt, and never asks the system', async () => {
    for (const [receive, expected] of [['granted', 'granted'], ['denied', 'denied'], ['prompt', 'prompt'], ['prompt-with-rationale', 'prompt']] as const) {
      const gateway = gatewayWith(realProxy({ checkPermissions: async () => ({ receive }) }));

      expect(await settledWithin(gateway.checkPermission())).withContext(receive).toEqual({ settled: true, value: expected });
    }
    expect(calls).not.toContain('requestPermissions');
  });

  it('requestPermission asks once and reports whether it was granted', async () => {
    const granted = gatewayWith(realProxy());
    const denied = gatewayWith(realProxy({ requestPermissions: async () => ({ receive: 'denied' }) }));

    expect(await settledWithin(granted.requestPermission())).toEqual({ settled: true, value: true });
    expect(await settledWithin(denied.requestPermission())).toEqual({ settled: true, value: false });
  });

  it('deleteToken settles through a real proxy', async () => {
    const result = await settledWithin(gatewayWith(realProxy()).deleteToken());

    expect(result.settled).toBeTrue();
    expect(calls).toContain('deleteToken');
  });

  it('ensureAndroidChannel creates the channel on Android only', async () => {
    const android = gatewayWith(realProxy(), 'android');
    const ios = gatewayWith(realProxy(), 'ios');

    expect((await settledWithin(android.ensureAndroidChannel('Name'))).settled).toBeTrue();
    expect((await settledWithin(ios.ensureAndroidChannel('Name'))).settled).toBeTrue();
    expect(calls.filter(call => call === 'createChannel').length).toBe(1);
  });

  it('loading the plugin never asks for the notification permission', async () => {
    await settledWithin(loadMessaging());

    expect(calls).not.toContain('requestPermissions');
  });
});
