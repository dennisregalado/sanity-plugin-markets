# sanity-plugin-markets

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
