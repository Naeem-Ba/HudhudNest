// Save / restore of the document-wide UI-language state, for specs. LanguageService.use() writes <html lang>,
// <html dir> and the rtl/ltr class on <body>; production code reads it (currentUiLanguage()), so a spec that
// leaves it changed changes the next spec. Plain functions (no Jasmine globals) so any spec can use them:
//   let saved: UiLanguageState;
//   beforeEach(() => { saved = captureUiLanguageState(); });
//   afterEach(() => restoreUiLanguageState(saved));
// The suite-wide hook in ui-language-isolation.spec.ts does the same around every spec.

export interface UiLanguageState {
  lang: string | null;
  dir: string | null;
  rtl: boolean;
  ltr: boolean;
}

export function captureUiLanguageState(): UiLanguageState {
  return {
    lang: document.documentElement.getAttribute('lang'),
    dir: document.documentElement.getAttribute('dir'),
    rtl: document.body.classList.contains('rtl'),
    ltr: document.body.classList.contains('ltr')
  };
}

/** Puts the state back exactly as captured, an absent attribute staying absent. */
export function restoreUiLanguageState(saved: UiLanguageState): void {
  const root = document.documentElement;
  for (const [name, value] of [['lang', saved.lang], ['dir', saved.dir]] as const) {
    if (value === null) root.removeAttribute(name);
    else root.setAttribute(name, value);
  }
  document.body.classList.toggle('rtl', saved.rtl);
  document.body.classList.toggle('ltr', saved.ltr);
}
