# Property-type and currency names: translation review (UI audit, batch 1)

Status: **open, needs a native speaker for German and Turkish.** Nobody on the project has reviewed these words as real-estate vocabulary.

## What the app does now

The API sends property types and currencies with an Arabic and an English name only (`nameAr`, `nameEn`). German and Turkish lists therefore showed English (audit issue G-01). `src/app/core/i18n/lookup-names.ts` is now the one place that names them:

- **Arabic and English** keep exactly the names the API stores, so those lists did not change.
- **German and Turkish** use existing keys: `AI.TYPE.<CODE>` for the 13 property types and `SHORTSTAY.CURRENCY.<CODE>` for SYP, USD and EUR. No key was added or changed.
- Anything without a usable key (unknown code, other currency, translations not loaded) shows the English API name, then the Arabic one. Never a key and never "undefined".

The `AI.TYPE.*` keys were written for the Hudhud AI chips, not for category lists, so each value was read before it was adopted.

## Held back (shown in English until settled)

| Code | Turkish key value | Why it is not adopted |
|---|---|---|
| `hotel-apartment` | "Otel dairesi" | Not the usual Turkish term. Listings say "apart otel" (or "otel apartmanı"); "otel dairesi" reads like "an apartment of a hotel". |
| `agricultural-land` | "Tarla" | A crop field. Agricultural land in general is "tarım arazisi"; "Tarla" is one narrower category on Turkish portals. |

Held back means: `UNSETTLED_PROPERTY_TYPE_NAMES` in `lookup-names.ts` lists these two Turkish codes and the list shows "Hotel Apartment" and "Agricultural Land" (the API English name), exactly as before this batch. To adopt a settled wording, correct the value in `public/i18n/tr.json` and delete the entry from that constant.

## Adopted, but a native speaker should confirm

| Code | German | Turkish | Question |
|---|---|---|---|
| `apartment` | Wohnung | Daire | none known |
| `hotel-apartment` | Hotelapartment | held back | "Apartmenthotel" is also used in German |
| `villa` | Villa | Villa | none known |
| `house` (Arabic: freestanding house) | Haus | Müstakil ev | German "Einfamilienhaus" is more precise than "Haus" |
| `studio` | Studio | Stüdyo | Turkish portals often say "stüdyo daire" |
| `residential-land` | Wohngrundstück | Konut arsası | none known |
| `agricultural-land` | Landwirtschaftliches Grundstück | held back | none known |
| `industrial-land` | Industriegrundstück | Sanayi arsası | none known |
| `commercial-land` | Gewerbegrundstück | Ticari arsa | none known |
| `shop` | Laden | Dükkan | Turkish spelling "Dükkân" also exists |
| `office` | Büro | Ofis | "Büro" is also common in Turkish |
| `warehouse` | Lager | Depo | German "Lagerhalle" for a hall |
| `hotel` | Hotel | Otel | none known |

Currencies (`SHORTSTAY.CURRENCY.*`): "Syrisches Pfund", "US-Dollar", "Euro" and "Suriye lirası", "ABD doları", "Euro" look standard and are already used by the short-stay forms.

## Not covered by this batch

- Currencies other than SYP, USD and EUR still show the English API name in German and Turkish. `Intl.DisplayNames` (already used in `preferences-card.component.ts`) would name them without new translations; that is a separate decision.
- Only the lists built from the property-type catalog were changed (main search, search filters, add-listing form, valuation request, price estimate, my search requests, public request, offices directory, office leads, valuation inbox). Every other reader of `getPropertyTypeCatalog` is the admin social-distribution page (below).
- Admin pages that list the catalog (social distribution) stay Arabic; that is the separate E-01 work.
