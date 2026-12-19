# sanity-plugin-markets

## 5.0.1

### Patch Changes

- `sanity-plugin-pinned-list` is now an optional peer dependency instead of a dependency. As a dependency, its `sanity` peer was installed into the sync Function too, and Sanity refused to deploy it (native modules). Studios that use `marketList` install `sanity-plugin-pinned-list` themselves.

## 5.0.0

### Major Changes

- d3d88c2: Rebuilt as Markets: a source document per page and a twin per language kept in step by a Sanity Function, with a language picker in the document header, per-language lists and singletons, field states for translated and outdated text, a structure lock on twins, a field policy generated from the schema, and a migration from document-internationalization. Replaces the document-internationalization fork entirely; see the README.
