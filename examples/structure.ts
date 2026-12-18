import {inMarketLanguage, marketList, marketSingleton} from 'sanity-plugin-markets'
import type {StructureResolver} from 'sanity/structure'

/**
 * One row and one list per synced type, in the language picked in the document header. Twins are
 * made by the sync Function, so lists only create documents in the source language.
 */
export const structure: StructureResolver = (S) =>
  S.list()
    .id('root')
    .title('Content')
    .items([
      S.listItem()
        .id('settings')
        .title('Settings')
        .schemaType('settings')
        .child(marketSingleton(S, 'settings')),
      S.divider(),
      S.listItem()
        .id('pages')
        .title('Pages')
        .schemaType('page')
        .child(
          marketList(S, {
            id: 'pages',
            title: 'Pages',
            schemaType: 'page',
            // Pinned rows are built per language: here, that language's settings.
            pinned: (language) => [
              S.listItem()
                .id(`settings-${language}`)
                .title('Settings')
                .schemaType('settings')
                .child(S.document().schemaType('settings').documentId(`settings-${language}`)),
            ],
          }),
        ),
      S.listItem()
        .id('articles')
        .title('Articles')
        .schemaType('article')
        .child(marketList(S, {id: 'articles', title: 'Articles', schemaType: 'article'})),
      S.listItem()
        .id('homepage')
        .title('Homepage')
        .child(
          inMarketLanguage((language) =>
            S.document().schemaType('settings').documentId(`settings-${language}`),
          ),
        ),
    ])
