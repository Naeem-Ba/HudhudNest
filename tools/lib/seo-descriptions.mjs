// Page descriptions are cut by PageMetaService at MAX_DESCRIPTION_LENGTH (160), which can end a sentence in
// the middle. Above 160 is an error; above 155 is only reported, as a quality hint: a longer text is allowed
// when shortening it would lose accuracy.
export const DESCRIPTION_LIMIT = 160;
export const DESCRIPTION_HINT = 155;

/** `translations` is the parsed i18n JSON of one language. Returns { errors, hints } of 'SEO.<PAGE>.DESCRIPTION' keys. */
export function descriptionLengthIssues(translations) {
  const errors = [];
  const hints = [];
  for (const [page, entry] of Object.entries(translations.SEO ?? {})) {
    const description = entry?.DESCRIPTION;
    if (typeof description !== 'string') continue;
    const issue = { key: `SEO.${page}.DESCRIPTION`, length: description.length };
    if (description.length > DESCRIPTION_LIMIT) errors.push(issue);
    else if (description.length > DESCRIPTION_HINT) hints.push(issue);
  }
  return { errors, hints };
}
