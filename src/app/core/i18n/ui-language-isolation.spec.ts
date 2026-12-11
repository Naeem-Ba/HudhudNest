// Suite-wide isolation of the UI-language state.
//
// LanguageService.use() writes document-wide state that outlives a TestBed: <html lang>, <html dir> and the
// rtl/ltr class on <body>. Production code reads it (currentUiLanguage() decides, among other things, whether an
// Arabic API message may be shown). Any spec that builds the service, or a localised pipe that does, changes it
// (BookingThreadComponent's specs leave <html lang="en"> behind), so a spec that runs later saw a different
// language depending on the random order: ShortStayReviewDialog "shows the API refusal" failed for 5 of 6 seeds.
//
// The two hooks below are registered at the root of the Jasmine run, so they wrap EVERY spec: the state is saved
// before each spec and put back after it, also when it fails, exactly as it was (an absent attribute stays
// absent). No spec has to remember to clean up and none depends on the order.

interface UiLanguageState {
  lang: string | null;
  dir: string | null;
  rtl: boolean;
  ltr: boolean;
}

function capture(): UiLanguageState {
  return {
    lang: document.documentElement.getAttribute('lang'),
    dir: document.documentElement.getAttribute('dir'),
    rtl: document.body.classList.contains('rtl'),
    ltr: document.body.classList.contains('ltr')
  };
}

function restore(saved: UiLanguageState): void {
  const root = document.documentElement;
  for (const [name, value] of [['lang', saved.lang], ['dir', saved.dir]] as const) {
    if (value === null) root.removeAttribute(name);
    else root.setAttribute(name, value);
  }
  document.body.classList.toggle('rtl', saved.rtl);
  document.body.classList.toggle('ltr', saved.ltr);
}

let beforeSpec: UiLanguageState;
beforeEach(() => { beforeSpec = capture(); });
afterEach(() => restore(beforeSpec));

describe('UI-language isolation between specs', () => {
  it('puts back a language that was set, and removes one that was absent', () => {
    const saved = capture();
    document.documentElement.setAttribute('lang', 'zz');
    document.documentElement.setAttribute('dir', 'rtl');
    document.body.classList.add('rtl');

    restore(saved);

    expect(document.documentElement.getAttribute('lang')).toBe(saved.lang);
    expect(document.documentElement.getAttribute('dir')).toBe(saved.dir);
    expect(document.body.classList.contains('rtl')).toBe(saved.rtl);
  });

  it('restores an absent attribute as absent, not as an empty one', () => {
    document.documentElement.removeAttribute('lang');
    const saved = capture();
    document.documentElement.setAttribute('lang', 'en');

    restore(saved);

    expect(document.documentElement.hasAttribute('lang')).toBeFalse();
  });

  it('restores both directions of the body class', () => {
    document.body.classList.remove('rtl', 'ltr');
    const saved = capture();
    document.body.classList.add('ltr');

    restore(saved);

    expect(document.body.classList.contains('ltr')).toBeFalse();
    expect(document.body.classList.contains('rtl')).toBeFalse();
  });
});
