# sanity-plugin-markets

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

- d3d88c2: Rebuilt as Markets: a source document per page and a twin per language kept in step by a Sanity Function, with a language picker in the document header, per-language lists and singletons, field states for translated and outdated text, a structure lock on twins, a field policy generated from the schema, and a migration from document-internationalization. Replaces the document-internationalization fork entirely; see the README.
