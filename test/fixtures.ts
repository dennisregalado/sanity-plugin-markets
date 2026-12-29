import {defineMarkets} from '../src/core/config'
import type {Policy} from '../src/core/policy'
import type {SyncDocument} from '../src/core/sync'

export const config = defineMarkets({
  languages: [
    {id: 'en', title: 'English', icon: '🇺🇸'},
    {id: 'fr', title: 'French', icon: '🇫🇷'},
  ],
  types: ['doc'],
})

/** A hand-written policy, the shape `generatePolicy` returns. */
export const policy: Policy = {
  documents: {
    doc: {
      o: {
        language: 'local',
        slug: 'local',
        title: 'text',
        body: '#richText',
        visibility: 'shared',
        hero: {o: {image: 'shared', altText: 'text'}},
        related: 'shared',
        cta: '#link',
        sections: {a: {hero: '#hero', image: 'shared'}},
        i18n: 'local',
      },
    },
  },
  types: {
    richText: 'text',
    hero: {o: {heading: 'text', hidden: 'shared'}},
    link: {o: {label: 'text', url: 'shared', reference: 'shared'}},
  },
}

export const block = (text: string) => [
  {
    _type: 'block',
    _key: 'b1',
    style: 'normal',
    markDefs: [],
    children: [{_type: 'span', _key: 's1', text, marks: []}],
  },
]

/** The source document (English). */
export const source = (): SyncDocument & {_id: string; _type: string} => ({
  _id: 'abc',
  _type: 'doc',
  _rev: 'r1',
  language: 'en',
  slug: {_type: 'slug', current: 'about'},
  title: 'About',
  body: block('We restore chairs.'),
  visibility: 'public',
  hero: {image: {_type: 'image', asset: {_ref: 'image-1'}}, altText: 'A chair'},
  related: {_type: 'reference', _ref: 'project-en'},
  cta: {_type: 'link', label: 'Contact', reference: {_type: 'reference', _ref: 'contact-en'}},
  sections: [
    {_type: 'hero', _key: 'h1', heading: 'Welcome', hidden: false},
    {_type: 'image', _key: 'i1', url: 'https://example.com/a.jpg'},
  ],
})

export const syncOptions = {
  language: 'fr',
  id: 'abc-fr',
  mapRef: (id: string) => id.replace(/-en$/, '-fr'),
}

/**
 * The same policy with adapt fields: the sections array, a setting and a reference follow the
 * source until a market overrides them.
 */
export const adaptPolicy: Policy = {
  documents: {
    doc: {
      o: {
        ...(policy.documents.doc as {o: Record<string, Policy['types'][string]>}).o,
        visibility: {adapt: 'shared'},
        related: {adapt: 'shared'},
        sections: {adapt: {a: {hero: '#hero', image: 'shared'}}},
      },
    },
  },
  types: policy.types,
}
