import { Capacitor } from '@capacitor/core';

/**
 * True inside the installed Capacitor app (Android/iOS), false in a browser. Used to hide things that only make
 * sense on the website, such as the "Download the app" link: the app is already installed.
 */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * True only inside the installed Android app. The Android header shows the menu button alone (the account actions
 * live in that menu); the website and iOS keep their own header. Same Capacitor check as isNativeApp(), no second
 * detection mechanism.
 */
export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}
