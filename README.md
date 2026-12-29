# sanity-plugin-markets

**Translate a Sanity Studio the way Shopify does: one source document, a twin per language that
follows it, and a language switch in the document header.**

Editors create and edit content in one language. Every other language gets a **twin**: its own
document, kept in step by a Sanity Function. Structure, images, references and settings follow the
source. Text is translated, by an editor or by machine, and never overwritten once a person has
written it. The Studio shows one language at a time, picked in the document header, like
Shopify's market switcher.

- [Why](#why)
- [What editors see](#what-editors-see)
- [Install](#install)
- [Configure](#configure)
- [The sync Function](#the-sync-function)
- [The field policy](#the-field-policy)
- [Structure](#structure)
- [Frontends](#frontends)
- [Migrating from document-internationalization](#migrating-from-document-internationalization)
- [Custom array inputs](#custom-array-inputs)
- [API](#api)
- [Data model](#data-model)
- [Limits](#limits)

## Why

Document-per-language setups (`@sanity/document-internationalization`) copy a document once, when
an editor makes a translation, and then nothing keeps the two in step. Add a section in English
and the French page doesn't have it; swap an image and French keeps the old one. Nobody can tell
which French fields are behind. Field-level setups (`{en, fr}` objects) keep structure in step but
double every field in the form and change every query.

Markets keeps the document per language, which is what frontends read and cache, and makes the
source the only document anyone structures:

|                                      | Document per language | Field-level          | **Markets**                              |
| ------------------------------------ | --------------------- | -------------------- | ---------------------------------------- |
| Structure stays in step              | No                    | Yes                  | **Yes**                                  |
| Untranslated text falls back         | No                    | Per query            | **Yes, stored in the twin**              |
| Machine translation that stays fresh | By hand               | By hand              | **Automatic; never replaces a person's** |
| Knows when a translation is behind   | No                    | No                   | **Yes, per field**                       |
| Per-language drafts and publishing   | Yes                   | No                   | **Yes**                                  |
| Studio                               | Every language listed | Every field doubled  | **One language at a time**               |
| Queries                              | Filter by `language`  | Pick a key per field | **Filter by `language`**                 |

## What editors see

- **A market picker in the document header**, drawn like the perspective switcher: a pill with the
  document's market as its country's flag and code (`🇫🇷 FR`), and beside it the language (`FR`).
  The menu lists each market (France, Canada…) with where its document stands against the source
  (the source, up to date, to review) and, beside its language code, its publishing state as the
  Studio's dots: green for published, yellow for a draft. A small rhombus, the field marks' amber,
  on the pill marks that the open document has fields to review. Past three markets the
  menu gets a search field. Picking a market opens that language's document in the same pane and
  switches the whole Studio to it, lists included. A market's country is the language's `country`,
  else its flag `icon`'s; flags are emoji, so nothing is loaded for them.
- **One list per type**, in the picked language. No per-language rows or panes. In other languages
  the list menu has **Show only to review**.
- **Field marks**, after Shopify's market overrides. A field that follows the source shows nothing.
  - grey outline diamond: machine translated; it still follows the source;
  - green diamond: translated by a person; click it to go back to the source (or a machine
    translation);
  - amber diamond: translated, and the source changed since; click it to see the new source text,
    then **Keep** or replace it.
  - on an `adapt` field (below), green means the market overrode it and amber that the source
    changed since; click it to **Reset to** the source, or **Keep** the override.

  Marks roll up to the objects and array items that contain them, and amber documents are badged
  in lists.

- **A locked structure.** In a twin, arrays can't be added to, removed from or reordered; shared
  fields (images, numbers, references, settings) are read-only. Text inside them stays editable.
  Fields you mark `adapt` are the exception: a market can change them, sections included, as a
  Shopify market overrides a theme setting.
- **No delete, duplicate or unpublish on twins**: the Function makes and deletes them with their
  source.

## Install

```sh
npm install sanity-plugin-markets
```

Needs Sanity Studio 7 and Sanity Functions (Blueprints) for the sync. The Function installs the
same package; its dependencies are only `@sanity/client`, `@sanity/functions`, `@sanity/image-url`
and `rxjs`, and the Studio packages are optional peers, so the Function's install stays free of the
Studio and its native build tools (Sanity refuses to deploy a Function whose `node_modules` holds
native modules).

## Configure

Put the config in a file with no other imports, so the Function can bundle it:

```ts
// markets.config.ts
import {defineMarkets} from 'sanity-plugin-markets/core'

export default defineMarkets({
  languages: [
    {id: 'en', title: 'English', icon: '🇺🇸'},
    {id: 'fr', title: 'French', icon: '🇫🇷'},
  ],
  types: ['page', 'article', 'settings'],
})
```

| Option               | Default                                        | What it does                                                                                                                  |
| -------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `languages`          | (required)                                     | Every language, the source included: `{id, title, icon?, country?}`. `country` is an ISO code (`FR`) for the market pickers.  |
| `sourceLanguage`     | the first language                             | The language editors create documents in.                                                                                     |
| `types`              | (required)                                     | Document types that get a twin per language.                                                                                  |
| `languageField`      | `'language'`                                   | The field that holds a document's language. The plugin adds it (hidden) when a type doesn't have it.                          |
| `fieldRoles`         | `{}`                                           | Roles the schema can't show, by `'<type>.<field>'` or `'<type>'`: `{'settings.contactEmail': 'shared', note: 'shared'}`.      |
| `keepReferencesIn`   | `[]`                                           | Object types whose references stay on the source document, for frontends that resolve them per language (a link picker).      |
| `machineTranslation` | `false`                                        | `{styleGuide?, protectedPhrases?}` turns on machine translation of the text twins follow.                                     |
| `singletons`         | `[]`                                           | Per-language singletons, `{id, type, title}`: documents `<id>-<language>`, registered as Studio singletons `<id>.<language>`. |
| `twinId`             | `<id>-<lang>`, or a swapped `-<source>` suffix | The ID of a new twin. Twins are always found by `i18n.source`, never by ID.                                                   |

Then add the plugin, with the generated [field policy](#the-field-policy):

```ts
// sanity.config.ts
import {markets} from 'sanity-plugin-markets'

import {POLICY} from './functions/markets-sync/policy'
import config from './markets.config'

export default defineConfig({
  // …
  plugins: [structureTool({structure}), markets({...config, policy: POLICY})],
})
```

The plugin adds the language field and the hidden `i18n` state field to each synced type, the
header picker, the field marks and locks, hides delete, duplicate and unpublish on twins, and
registers the per-language singletons.

## The sync Function

The Function runs on publish of a source document. For each other language it creates or updates
the twin, published and draft:

- shared content and structure are copied from the source; references point at the target
  language's twin once that one is published;
- text nobody translated follows the source, or a machine translation of it, and is refreshed
  when the source changes;
- text a person translated is kept, and flagged when its source changes, or is cleared;
- `adapt` fields follow the source until a market changes them, then are kept, and flagged when
  the source changes;
- local fields (the language, slugs) are each language's own;
- nothing is written when nothing changed, so reruns are free.

When the source is deleted or unpublished, its twins are deleted. The Function's filter only
matches the source language, and it only writes twins, so it can't trigger itself.

```ts
// functions/markets-sync/index.ts
import {createMarketsHandler} from 'sanity-plugin-markets/function'

import config from '../../markets.config'
import {POLICY} from './policy'

export const handler = createMarketsHandler({...config, policy: POLICY})
```

```json
// functions/markets-sync/package.json
{
  "name": "markets-sync",
  "private": true,
  "type": "module",
  "main": "index.ts",
  "dependencies": {"sanity-plugin-markets": "^5.0.0"}
}
```

```ts
// sanity.blueprint.ts
import {defineBlueprint, defineDocumentFunction} from '@sanity/blueprints'
import {marketsFunctionEvent} from 'sanity-plugin-markets/core'

import config from './markets.config'

export default defineBlueprint({
  resources: [
    defineDocumentFunction({
      name: 'markets-sync',
      src: './functions/markets-sync',
      memory: 1,
      timeout: 120,
      event: marketsFunctionEvent(config),
    }),
  ],
})
```

Deploy with `sanity blueprints deploy`. `sanity functions test markets-sync` runs it locally as a
dry run: it reads, reports and translates nothing. A Function's filter isn't per dataset, so deploy
with care while testing on a copy of production.

**Machine translation.** With `machineTranslation` set, the default translator is Sanity Agent
Actions (`prompt`, JSON output, temperature 0), billed to the project as AI credits. It needs no
deployed schema and writes nothing itself, so the sync stays the only writer. Pass your own
`Translator` to use another service:

```ts
export const handler = createMarketsHandler({
  ...config,
  policy: POLICY,
  translator: async (items, from, to) => myService.translate(items, from.id, to.id),
})
```

A `Translator` gets `{id, text, group?}` items (pieces of one Portable Text block share a `group`)
and returns `{[id]: translation}`. A missing or failed translation leaves the field on the source
text, and it is asked for again at the next sync. URL handles and other local fields are never
translated.

## The field policy

Which fields are text, shared or local is read from the schema, so new types and fields need no
configuration. A Function can't load the Studio schema, so the policy is generated from the schema
extract and imported by both the Function and the Studio:

```ts
// scripts/markets-policy.ts — run after `sanity schema extract`
import {writePolicy} from 'sanity-plugin-markets/policy'

import config from '../markets.config'

await writePolicy(config, {schema: 'schema.json', out: 'functions/markets-sync/policy.ts'})
```

Run it whenever the schema changes, next to TypeGen: `sanity schema extract && node
scripts/markets-policy.ts`.

| Role      | Default for                                                                                        | In a twin                                                        |
| --------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `text`    | strings without an options list, text, Portable Text                                               | editable; follows the source until edited                        |
| `shared`  | everything else: images, files, numbers, booleans, option strings, references, strings named `url` | read-only copy of the source                                     |
| `local`   | the language field, `i18n`, slugs                                                                  | each language's own; copied once                                 |
| `adapt`   | nothing; opt in with `fieldRoles`                                                                  | follows the source until a market overrides it; reset to go back |
| container | objects and arrays that hold text                                                                  | arrays keep the source's items and order                         |

Override with `fieldRoles` (an email field is a string, but not prose), and pass
`sharedFieldNames` or `localTypes` to `writePolicy` to change the defaults.

### Market overrides (`adapt`)

Some content differs by market, not by language: a homepage's sections, a collection's grid, a
page's visibility. Mark those fields `adapt` and they work like Shopify's market overrides:

```ts
// markets.config.ts
fieldRoles: {
  'page.sections': 'adapt', // one field of a type
  'collection.grid': 'adapt',
  visibility: 'adapt', // every use of a named type
}
```

- **Until a market changes it**, the field follows the source as it otherwise would: shared values
  are copied, references mapped, an array keeps the source's items and order, and text inside
  stays translatable per item. Translating that text is not an override.
- **A market changes it** by editing it in the twin: adding, removing or reordering items,
  changing a shared value inside, setting or clearing it. From then on the sync keeps the twin's
  value, and flags it amber when the source changes. Text entries inside an overridden value are
  dropped: the whole value is the market's.
- **Reset to source** (the field's diamond) drops the override in the twin's draft, and the field
  follows the source again from the next publish. **Keep** clears the amber flag and keeps the
  override.

In the policy an adapt field is `{adapt: node}`: the node it would have had, wrapped, so the text
inside keeps its role. Regenerate the policy after changing `fieldRoles`.

## Structure

`marketList` is a synced type's list in the Studio's language: a plain Sanity document list of
that language's documents, retitled per language (`Pages · French`), with **Show only to review**
in its menu outside the source language:

```ts
import {inMarketLanguage, marketList, marketSingleton} from 'sanity-plugin-markets'

export const structure: StructureResolver = (S) =>
  S.list()
    .title('Content')
    .items([
      S.listItem().id('settings').title('Settings').child(marketSingleton(S, 'settings')),
      S.listItem()
        .id('pages')
        .title('Pages')
        .schemaType('page')
        .child(
          marketList(S, {
            id: 'pages',
            title: 'Pages',
            schemaType: 'page',
            filter: 'archived != true',
          }),
        ),
    ])
```

- `marketList(S, {id, title, schemaType, filter?, create?, defaultOrdering?, list?})`: the + button
  only shows in the source language.
- `list` builds the pane yourself, for anything other than a plain document list. It gets the
  current language's `MarketListPane` (`id`, `title`, `schemaType`, `language`, `filter`, `params`,
  `create`, `defaultOrdering`) and returns a builder or an Observable of one; `marketList` still
  adds the language switching, the review menu and intent handling. For example, rows pinned above
  the documents with [`sanity-plugin-pinned-list`](https://github.com/dennisregalado/sanity-plugin-pinned-list),
  installed in your Studio:

  ```ts
  import {pinnedDocumentList} from 'sanity-plugin-pinned-list'

  marketList(S, {
    id: 'pages',
    title: 'Pages',
    schemaType: 'page',
    list: (pane) =>
      pinnedDocumentList(S, {
        ...pane,
        pinned: [S.listItem().id(`landing-${pane.language}`).title('Landing page') /* … */],
      })(),
  })
  ```

- `inMarketLanguage((language) => child)`: any child that follows the Studio's language.
- `marketSingleton(S, id)`: a per-language singleton's editor.
- `useMarketLanguage()`, `setMarketLanguage(id)`, `marketLanguage$`: the Studio's language, for
  your own components. It is kept per browser.

## Frontends

Twins are complete documents, so frontends filter by language as they would with any
document-per-language setup: `*[_type == "page" && language == $language]`. Nothing else changes.
`sanity-plugin-markets/core` has no imports, so a frontend, a Worker or a Function can use its
helpers:

```ts
import {createDocumentPaths, sameGroup, inLanguage} from 'sanity-plugin-markets/core'

// '/about', '/fr/about', '/journal/chair', '/fr/journal/chair'; an empty page slug is '/' or '/fr'.
export const documentPath = createDocumentPaths({
  defaultLanguage: 'en',
  routes: {page: '/', article: '/journal/'},
})

// A page's other languages, for hreflang and a language switcher.
const alternates = `*[${sameGroup}]{language, "slug": slug.current}`

// A reference to a source document, swapped for its twin in $language.
const link = `link{label, "target": reference->${inLanguage()}{_type, "slug": slug.current}}`
```

### Other plugins

`marketsLocalization(config)` gives the config in the shape other plugins take as `localization`:
the language field, the source language (served without a prefix), the languages with their
titles and icons, the prefix of each other language (`/fr`, or pass `{languagePrefix}` as to
`createDocumentPaths`) and `group`, a GROQ expression shared by a document and its twins.

```ts
import {marketsLocalization} from 'sanity-plugin-markets/core'

const localization = marketsLocalization(markets)

searchListing({localization, site: {document: (language) => `settings-${language}`}})
linkPicker(routes, {localization})
// sanity-plugin-visual-editor: the preview bar's market picker
createPreviewBar({/* … */, localization})
```

- [`sanity-plugin-search-listing`](https://github.com/dennisregalado/sanity-plugin-search-listing):
  listings show `acme.com › fr › about`, handles are unique per language, and each language falls
  back to its own settings document.
- [`sanity-plugin-link-picker`](https://github.com/dennisregalado/sanity-plugin-link-picker):
  the picker lists source documents; in a twin, a link's card and label show the target (and its
  section) in that language, and a pasted `/fr/…` URL links to the source document.
- [`sanity-plugin-visual-editor`](https://github.com/dennisregalado/sanity-plugin-visual-editor):
  a market picker in the preview bar, like the header's, opens the same page in another language,
  at its translation's own URL. In the Visual Editor tool it takes the place of the header's.

## Migrating from document-internationalization

`sanity-plugin-markets/migrate` moves translations made with `@sanity/document-internationalization`
(or a fork of it, such as this package before version 5) to Markets. Export the dataset first.

```ts
// scripts/migrate.ts
import {migrateFromDocumentInternationalization} from 'sanity-plugin-markets/migrate'
import {getCliClient} from 'sanity/cli'

import {POLICY} from '../functions/markets-sync/policy'
import config from '../markets.config'

await migrateFromDocumentInternationalization(getCliClient({apiVersion: '2026-06-02'}), {
  ...config,
  policy: POLICY,
  apply: process.argv.includes('--apply'),
})
```

```sh
sanity exec scripts/migrate.ts --with-user-token            # report only
sanity exec scripts/migrate.ts --with-user-token -- --apply # write
```

1. Each translation in a `translation.metadata` document becomes a twin of its source: it keeps its
   ID and gets `i18n.source`. Array keys are matched to the source's where the arrays hold the same
   item types in the same order, so translated text lands on the right item.
2. Every published source document is synced, twice: the second pass maps references to twins the
   first one made. Text that differs from the source is kept, as translated, also where the source
   has none (it is flagged once the source gets one); `adapt` fields that
   differ from it are kept, as the market's overrides. Missing twins are made.
3. The metadata documents are deleted, unless a sync failed; a rerun finishes.

Content a translation had and its source doesn't (an extra section) follows the source, unless
the field is `adapt`; the export keeps it.

Groups stored another way, such as `market.metadata` documents with a `markets` array, are read
with `metadataType` and `metadataField`. Each entry's language is its `language`, else its
`_key`; name another field with `metadataLanguageKey`.

````ts
await migrateFromDocumentInternationalization(client, {
  ...config,
  policy: POLICY,
  metadataType: 'market.metadata', // default 'translation.metadata'
  metadataField: 'markets', // default 'translations'
})
``` Then remove `documentInternationalization()` from the Studio, add `markets()`,
and deploy the Function.

## Custom array inputs

On twins, the plugin passes each array input a schema type with `options.sortable: false` and
`options.disableActions: ['add', 'addBefore', 'addAfter', 'remove', 'duplicate', 'copy']`, which
Sanity's own array inputs honour: no drag handles, no item menu actions, no "Add item".

A custom array input (a sortable tree, a grid) may ignore those options and still show its
controls. The plugin also checks every change such an input makes on a twin before it is applied:
changes inside text, local and adapt fields go through, and anything that would add, remove, move
or change shared content is dropped, with a notice that the structure follows the source language. So
item labels stay translatable, and the structure can't drift.

To hide the controls as well, read the options in your input:

```ts
const options = props.schemaType.options as {sortable?: boolean; disableActions?: string[]}
const locked = options?.sortable === false
````

The check itself is exported as `isPatchAllowed` / `arePatchesAllowed` from
`sanity-plugin-markets/core`.

## API

| Import                           | Exports                                                                                                                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sanity-plugin-markets`          | `markets`, `marketList`, `inMarketLanguage`, `marketSingleton`, `useMarketLanguage`, `setMarketLanguage`, `marketLanguage$`, `withMarkets`, `defineMarkets`                                                  |
| `sanity-plugin-markets/core`     | `defineMarkets`, `resolveMarkets`, `marketsFunctionEvent`, `createDocumentPaths`, `marketsLocalization`, GROQ helpers, `syncTwin`, `fieldState`, `entryState`, `shapeOf`, `fieldRole`, `isTwin`, translators |
| `sanity-plugin-markets/function` | `createMarketsHandler`, `syncAll`, `syncLanguage`, `deleteTwins`, `referenceMap`, `findTwinId`                                                                                                               |
| `sanity-plugin-markets/policy`   | `writePolicy`, `generatePolicy`, `policyModule`                                                                                                                                                              |
| `sanity-plugin-markets/migrate`  | `migrateFromDocumentInternationalization`, `findPairs`, `alignKeys`                                                                                                                                          |

Only public Sanity APIs are used, plus `document.unstable_languageFilter` for the header picker
(the slot document-internationalization uses). The plugin doesn't touch
`sanity/_dangerously_use_private_internals_that_do_not_follow_semver`.

## Data model

A twin is an ordinary document of the same type, with its language and an `i18n` object:

```ts
i18n: {
  _type: 'i18n'
  // The source document. Weak, so deleting it isn't blocked; the Function deletes the twins.
  source: {_type: 'reference', _ref: string, _weak: true}
  // One entry per text or adapt field the sync wrote.
  fields: Array<{
    _key: string
    _type: 'i18nField'
    path: string // 'title', 'sections[_key=="a1"].heading'
    role?: 'adapt' // an adapt field; absent for text
    mode: 'fallback' | 'auto' // the source itself, or a machine translation of it
    sourceHash: string // hash of the source value this field was written from
    valueHash: string // hash of the value the sync wrote (of its shape, for adapt)
    outdated: boolean // the source changed after a person translated (or a market overrode) it
    sourceText?: string
  }>
}
```

A field's state is derived from its value, never stored as a flag to forget: if the value still
hashes to `valueHash`, it follows the source (or is machine translated); otherwise a person
translated it, and `outdated` means the source has changed since. An adapt field hashes its
shape (`shapeOf`): everything but the text and local values inside, so item keys, types and order
and every shared value count, and translated text doesn't. A shape that no longer matches is an
override. Array items keep the source's
`_key`s, which is how a translated heading follows its section through reorders.

## Limits

- One source language. Twins are made from it, not from each other.
- Sync runs on publish of the source. A twin's preview shows the source's last published
  structure while the source is being edited.
- Content Releases: twins of documents in a release (`versions.*`) aren't synced.
- Machine translations go live with the twin, unreviewed. Edit a field to replace one.
- The default translator uses Sanity Agent Actions, served only on the experimental `vX` API
  version, and billed as AI credits. Another service plugs in as a `Translator`.
- List rows show amber (to review) only; telling translated from untranslated would mean reading
  every field in the list preview.
- `adapt` is per field, not per item: an overridden array is the market's whole, so a later
  section added in the source doesn't reach it (it is flagged; reset to take it). Items can't be
  pinned to the source one by one.
- Reset to source writes the twin's draft; the published twin follows once the draft is
  published.
- Every editor of a twin can override its `adapt` fields; there is no per-field permission.
- `document.unstable_languageFilter` is a beta Studio API. It has been stable since Studio v3.

## License

MIT © Dennis Regalado
