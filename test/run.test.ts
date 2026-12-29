import {describe, expect, test} from 'vitest'

import {fieldState, getAt} from '../src/core/sync'
import type {Translator} from '../src/core/translate'
import {deleteTwins, referenceMap, syncAll} from '../src/function/run'
import {fakeClient} from './fake-client'
import {config, policy, source} from './fixtures'

const context = {config, policy}

/** A twin's `i18n` state with no field entries yet. */
const state = (ref: string) => ({
  _type: 'i18n' as const,
  source: {_type: 'reference' as const, _ref: ref, _weak: true as const},
  fields: [],
})

describe('syncAll', () => {
  test('creates a missing twin with the configured ID, then changes nothing on a rerun', async () => {
    const {client, store, commits} = fakeClient([source()])
    const [report] = await syncAll(client, source(), context)
    expect(report).toMatchObject({language: 'fr', twinId: 'abc-fr', created: true, patched: []})
    expect(store.get('abc-fr')?.title).toBe('About')

    const [again] = await syncAll(client, source(), context)
    expect(again).toMatchObject({created: false, patched: []})
    expect(commits).toHaveLength(1)
  })

  test('patches the published twin and its open draft, keeping the draft’s translation', async () => {
    const {client, store} = fakeClient([source()])
    await syncAll(client, source(), context)
    const published = store.get('abc-fr')!
    store.set('drafts.abc-fr', {
      ...structuredClone(published),
      _id: 'drafts.abc-fr',
      title: 'À propos',
    })

    const next = {...source(), title: 'About us', visibility: 'hidden'}
    const [report] = await syncAll(client, next, context)
    expect(report.patched).toEqual(['abc-fr', 'drafts.abc-fr'])
    expect(store.get('abc-fr')).toMatchObject({title: 'About us', visibility: 'hidden'})
    const draft = store.get('drafts.abc-fr')!
    expect(draft).toMatchObject({title: 'À propos', visibility: 'hidden'})
    const entry = draft.i18n!.fields.find((field) => field.path === 'title')!
    expect(fieldState(entry, draft.title)).toBe('changed')
  })

  test('finds an existing twin by i18n.source, whatever its ID', async () => {
    const {client, store} = fakeClient([source()])
    await syncAll(client, source(), context)
    const twin = store.get('abc-fr')!
    store.delete('abc-fr')
    store.set('legacy-123', {...twin, _id: 'legacy-123'})

    const [report] = await syncAll(client, {...source(), title: 'About us'}, context)
    expect(report).toMatchObject({twinId: 'legacy-123', created: false, patched: ['legacy-123']})
    expect(store.has('abc-fr')).toBe(false)
  })

  test('machine-translates the text twins follow, and reports it', async () => {
    const translator: Translator = async (items) =>
      Object.fromEntries(items.map((item) => [item.id, `[fr] ${item.text}`]))
    const {client, store} = fakeClient([source()])
    const [report] = await syncAll(client, source(), {...context, translator})
    expect(report.translated).toContain('title')
    expect(report.untranslated).toEqual([])
    expect(store.get('abc-fr')?.title).toBe('[fr] About')
  })

  test('a dry run reads and reports but writes nothing, and translates nothing', async () => {
    const translator: Translator = async () => {
      throw new Error('should not be called')
    }
    const {client, store, commits} = fakeClient([source()])
    const [report] = await syncAll(client, source(), {
      ...context,
      translator,
      dryRun: true,
    })
    expect(report.created).toBe(true)
    expect(report.untranslated).toContain('title')
    expect(store.has('abc-fr')).toBe(false)
    expect(commits).toHaveLength(0)
  })

  test('singleton IDs swap their language suffix', async () => {
    const singleton = {...source(), _id: 'settings-en'}
    const {client, store} = fakeClient([singleton])
    await syncAll(client, singleton, context)
    expect(store.has('settings-fr')).toBe(true)
  })

  test('references point at published twins only', async () => {
    const project = {_id: 'project-en', _type: 'doc', language: 'en'}
    const twin = {
      _id: 'project-fr',
      _type: 'doc',
      language: 'fr',
      i18n: state('project-en'),
    }
    const {client, store} = fakeClient([source(), project, twin])
    await syncAll(client, source(), context)
    expect(getAt(store.get('abc-fr'), 'related._ref')).toBe('project-fr')
  })
})

describe('referenceMap', () => {
  test('leaves draft-only twins on the source', async () => {
    const draftOnly = {
      _id: 'drafts.contact-fr',
      _type: 'doc',
      language: 'fr',
      i18n: state('contact-en'),
    }
    const published = {
      _id: 'project-fr',
      _type: 'doc',
      language: 'fr',
      i18n: state('project-en'),
    }
    const {client} = fakeClient([draftOnly, published])
    const map = await referenceMap(client, ['project-en', 'contact-en'], 'fr')
    expect([...map]).toEqual([['project-en', 'project-fr']])
  })
})

describe('deleteTwins', () => {
  test('deletes every twin, published and draft', async () => {
    const {client, store} = fakeClient([source()])
    await syncAll(client, source(), context)
    store.set('drafts.abc-fr', {...store.get('abc-fr')!, _id: 'drafts.abc-fr'})
    expect((await deleteTwins(client, 'abc')).sort()).toEqual(['abc-fr', 'drafts.abc-fr'])
    expect(store.has('abc-fr') || store.has('drafts.abc-fr')).toBe(false)
    expect(store.has('abc')).toBe(true)
  })
})
