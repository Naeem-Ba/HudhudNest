import { Capacitor } from '@capacitor/core';

import { isNativeAndroid, isNativeApp } from './is-native-app';

// The Android header (menu button alone, no avatar) and the website/iOS header are chosen by these two functions at
// the moment the navbar is built, so a wrong answer here is a wrong header on the first frame.
describe('platform detection', () => {
  const as = (native: boolean, platform: string) => {
    spyOn(Capacitor, 'isNativePlatform').and.returnValue(native);
    spyOn(Capacitor, 'getPlatform').and.returnValue(platform);
  };

  it('Android app: native and android', () => {
    as(true, 'android');
    expect(isNativeApp()).toBeTrue();
    expect(isNativeAndroid()).toBeTrue();
  });

  it('iOS app: native, but not android', () => {
    as(true, 'ios');
    expect(isNativeApp()).toBeTrue();
    expect(isNativeAndroid()).toBeFalse();
  });

  it('website (also an Android browser): not native, so never the Android app header', () => {
    as(false, 'web');
    expect(isNativeApp()).toBeFalse();
    expect(isNativeAndroid()).toBeFalse();
  });

  it('an Android phone\'s browser that reports platform "android" without a native shell is still the website', () => {
    as(false, 'android');
    expect(isNativeAndroid()).toBeFalse();
  });

  it('a bridge that is not ready (Capacitor throws) counts as the website, never as a half-detected app', () => {
    spyOn(Capacitor, 'isNativePlatform').and.throwError('bridge not ready');
    spyOn(Capacitor, 'getPlatform').and.throwError('bridge not ready');

    expect(isNativeApp()).toBeFalse();
    expect(isNativeAndroid()).toBeFalse();
  });

  it('the platform name alone is not trusted: native with an unknown platform is not Android', () => {
    as(true, 'electron');
    expect(isNativeAndroid()).toBeFalse();
  });
});
