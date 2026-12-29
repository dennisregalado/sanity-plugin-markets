import {describe, expect, test} from 'vitest'

import {defineMarkets} from '../src/core/config'
import {
  generatePolicy,
  policyModule,
  type SchemaEntry,
  type SchemaNode,
} from '../src/policy/generate'

// --- A schema extract, in the shape `sanity schema extract` writes --------------------------------

const attr = (value: SchemaNode, optional = true) => ({
  type: 'objectAttribute',
  value,
  ...(optional ? {optional} : {}),
})
const string = (): SchemaNode => ({type: 'string'})
const literal = (value: string): SchemaNode => ({type: 'string', value})
const inline = (name: string): SchemaNode => ({type: 'inline', name})
const options = (...values: string[]): SchemaNode => ({type: 'union', of: values.map(literal)})
const keyed = (name: string): SchemaNode => ({
  type: 'object',
  attributes: {_key: attr(string(), false)},
  rest: inline(name),
})
const reference = (to: string): SchemaEntry => ({
  name: `${to}.reference`,
  type: 'type',
  value: {
    type: 'object',
    attributes: {_ref: attr(string(), false), _type: attr(literal('reference'), false)},
  },
})
const named = (name: string, value: SchemaNode): SchemaEntry => ({name, type: 'type', value})
const object = (type: string, attributes: Record<string, SchemaNode>): SchemaNode => ({
  type: 'object',
  attributes: {
    _type: attr(literal(type), false),
    ...Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key, attr(value)])),
  },
})

const schema: SchemaEntry[] = [
  {
    name: 'page',
    type: 'document',
    attributes: {
      _id: attr(string(), false),
      _type: attr(literal('page'), false),
      language: attr(string()),
      title: attr(string()),
      slug: attr(inline('slug')),
      theme: attr(options('light', 'dark')),
      body: attr(inline('richText')),
      sections: attr(inline('sections')),
      parent: attr(inline('page.reference')),
      contactEmail: attr(string()),
      editorNote: attr(inline('note')),
      gallery: attr({
        type: 'array',
        of: {
          type: 'object',
          attributes: {
            asset: attr(inline('sanity.imageAsset.reference')),
            alt: attr(string()),
            _type: attr(literal('image'), false),
          },
          rest: {type: 'object', attributes: {_key: attr(string(), false)}},
        },
      }),
      tags: attr({type: 'array', of: {type: 'string'}}),
    },
  },
  {
    name: 'settings',
    type: 'document',
    attributes: {
      _type: attr(literal('settings'), false),
      language: attr(string()),
      siteName: attr(string()),
      menu: attr({type: 'array', of: keyed('link')}),
    },
  },
  {
    name: 'designer',
    type: 'document',
    attributes: {_type: attr(literal('designer'), false), name: attr(string())},
  },
  named('slug', object('slug', {current: string(), source: string()})),
  named('note', object('note', {text: string()})),
  named(
    'link',
    object('link', {label: string(), url: string(), reference: inline('page.reference')}),
  ),
  named(
    'hero',
    object('hero', {heading: string(), hidden: {type: 'boolean'}, link: inline('link')}),
  ),
  named('spacer', object('spacer', {size: options('s', 'm', 'l')})),
  named('sections', {type: 'array', of: {type: 'union', of: [keyed('hero'), keyed('spacer')]}}),
  named('richText', {
    type: 'array',
    of: {
      type: 'union',
      of: [
        {
          type: 'object',
          attributes: {
            children: attr({type: 'array', of: object('span', {text: string()})}),
            style: attr(options('normal', 'h2')),
            _type: attr(literal('block'), false),
          },
          rest: {type: 'object', attributes: {_key: attr(string(), false)}},
        },
      ],
    },
  }),
  reference('page'),
]

const config = defineMarkets({
  languages: [
    {id: 'en', title: 'English'},
    {id: 'fr', title: 'French'},
  ],
  types: ['page', 'settings'],
  fieldRoles: {'page.contactEmail': 'shared', 'note': 'shared'},
})

describe('generatePolicy', () => {
  const policy = generatePolicy(schema, config)
  const page = policy.documents.page as {o: Record<string, unknown>}

  test('free strings and Portable Text are text; option strings, references and assets are shared', () => {
    expect(page.o.title).toBe('text')
    expect(page.o.theme).toBe('shared')
    expect(page.o.parent).toBe('shared')
    expect(page.o.body).toBe('text')
    expect(policy.types.richText).toBeUndefined()
    expect(page.o.tags).toBe('shared')
  })

  test('the language field, i18n and slugs are local', () => {
    expect(page.o.language).toBe('local')
    expect(page.o.slug).toBe('local')
  })

  test('arrays of objects keep a role per item type; all-shared ones collapse to shared', () => {
    expect(page.o.sections).toBe('#sections')
    expect(policy.types.sections).toEqual({a: {hero: '#hero', spacer: 'shared'}})
    expect(policy.types.hero).toEqual({o: {heading: 'text', hidden: 'shared', link: '#link'}})
    expect(page.o.gallery).toEqual({a: {image: {o: {asset: 'shared', alt: 'text'}}}})
  })

  test('strings named url are shared; fieldRoles override fields and whole types', () => {
    expect(policy.types.link).toEqual({o: {label: 'text', url: 'shared', reference: 'shared'}})
    expect(page.o.contactEmail).toBe('shared')
    expect(page.o.editorNote).toBe('shared')
    expect(policy.types.note).toBeUndefined()
  })

  test('adapt wraps a field’s own node, so text inside keeps its role', () => {
    const adapted = generatePolicy(schema, {
      ...config,
      fieldRoles: {
        ...config.fieldRoles,
        'page.sections': 'adapt',
        'page.theme': 'adapt',
        'hero': 'adapt',
      },
    })
    const fields = (adapted.documents.page as {o: Record<string, unknown>}).o
    expect(fields.sections).toEqual({adapt: '#sections'})
    expect(fields.theme).toEqual({adapt: 'shared'})
    expect(adapted.types.sections).toEqual({a: {hero: {adapt: '#hero'}, spacer: 'shared'}})
    expect(adapted.types.hero).toEqual({o: {heading: 'text', hidden: 'shared', link: '#link'}})
    expect(Object.keys(adapted.types).sort()).toEqual(['hero', 'link', 'sections'])
  })

  test('only synced types and the named types they reach are kept', () => {
    expect(Object.keys(policy.documents).sort()).toEqual(['page', 'settings'])
    expect(Object.keys(policy.types).sort()).toEqual(['hero', 'link', 'sections'])
    expect(policy.documents.settings).toEqual({
      o: {language: 'local', siteName: 'text', menu: {a: {link: '#link'}}},
    })
  })

  test('a custom language field is local, and the default one is then ordinary text', () => {
    const custom = generatePolicy(schema, {...config, languageField: 'locale'})
    expect((custom.documents.page as {o: Record<string, unknown>}).o.language).toBe('text')
  })

  test('a synced type missing from the extract is an error', () => {
    expect(() => generatePolicy(schema, {...config, types: ['article']})).toThrow(
      /article is not in the schema extract/,
    )
  })

  test('policyModule writes an importable TypeScript module', () => {
    const module = policyModule(policy)
    expect(module).toContain(`import type {Policy} from 'sanity-plugin-markets/core'`)
    expect(module).toContain('export const POLICY: Policy = {')
  })
})
