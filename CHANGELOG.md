# sanity-plugin-markets

## 6.3.1

### Patch Changes

- A twin keeps text the source has no value for. On the first sync of a twin (after `migrateFromDocumentInternationalization`, or any twin with no `i18n.fields` entry for the field), text the twin had where the source's field was unset was dropped, for example a market's own `seo.title` when the source's search listing had none. It is now kept and recorded as translated, against the empty source, so it is flagged once the source gets a value. This holds at every depth, text inside objects and array items included. Steady state is unchanged: text that still follows the source is cleared when the source clears it, and translated text whose source is cleared stays, flagged.

## 6.3.0

### Minor Changes

- A new field role, `adapt`, for content that differs by market rather than by language, after Shopify's market overrides: `fieldRoles: {'page.sections': 'adapt'}`. An adapt field follows the source in every twin (arrays keep the source's items and order, text inside stays translatable) until a market changes it: adding, removing or reordering items, or changing a shared value inside. From then on the sync keeps the twin's value and flags it when the source changes. The state is derived from the value, as for text: an `i18n.fields` entry with `role: 'adapt'` hashes the value's shape (`shapeOf`, everything but text and local values). In the Studio an adapt field is editable in twins, arrays unlocked, its diamond marks an override (amber once the source changed) and offers **Reset to** the source or **Keep**; the structure guard lets its changes through. The policy writes it as `{adapt: node}`; new core exports `entryState`, `shapeOf`, `shapeHash`, `adaptEntryFor` and `isAdaptNode`.
- `migrateFromDocumentInternationalization` keeps a twin's differing adapt values as the market's overrides, and reads other metadata shapes: `metadataType` (default `translation.metadata`), `metadataField` (default `translations`) and `metadataLanguageKey` (default: the entry's `language`, else its `_key`).

## 6.2.0

### Minor Changes

- The document header's language picker is now a market picker, drawn like the perspective switcher and like `sanity-plugin-visual-editor`'s preview bar: a pill with the document's market as its country's flag emoji and code (`🇫🇷 FR`), and beside it the language as plain text (`FR`). The menu lists each market by country with where its document stands against the source (source, up to date, to review) and its publishing state as the Studio's green and yellow dots (published, draft), a small caution rhombus from the field marks on the pill flags that the open document has fields to review, and past three markets the menu gets a search field over a list that scrolls after five rows. Languages take an optional `country` (an ISO code) for when the flag isn't the market's; `marketsLocalization()` passes it on.

## 6.1.0

### Minor Changes

- `marketsLocalization(config)` in `sanity-plugin-markets/core`: the Markets config as the `localization` option of `sanity-plugin-search-listing`, `sanity-plugin-link-picker` and `sanity-plugin-visual-editor` (the language field, the source language, the languages, each language's path prefix and the twin group expression), so one object sets languages for every plugin.

## 6.0.0

### Major Changes

- `marketList` is now a plain Sanity document list (`S.documentTypeList`), and the package no longer uses `sanity-plugin-pinned-list` at all. The `pinned` option is gone: pass `list` to build the pane yourself (it gets the language's filter, params and title), for example with `sanity-plugin-pinned-list` installed in your Studio. `MarketListPane` and `MarketListBuilder` are exported for it.

## 5.0.1

### Patch Changes

- `sanity-plugin-pinned-list` is now an optional peer dependency instead of a dependency. As a dependency, its `sanity` peer was installed into the sync Function too, and Sanity refused to deploy it (native modules). Studios that use `marketList` install `sanity-plugin-pinned-list` themselves.

## 5.0.0

### Major Changes

- Rebuilt as Markets: a source document per page and a twin per language kept in step by a Sanity Function, with a language picker in the document header, per-language lists and singletons, field states for translated and outdated text, a structure lock on twins, a field policy generated from the schema, and a migration from document-internationalization. Replaces the document-internationalization fork entirely; see the README.
