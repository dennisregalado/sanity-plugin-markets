import {describe, expect, test} from 'vitest'

import {fieldState, getAt, type SyncDocument} from '../src/core/sync'
import type {Translator} from '../src/core/translate'
import {deleteTwins, referenceMap, syncAll} from '../src/function/run'
import {config, policy, source} from './fixtures'

type Doc = SyncDocument & {_id: string; _type: string}

/**
 * An in-memory dataset with the client calls the sync makes: the queries it sends, `getDocument`
 * and transactions with `createIfNotExists`, `patch` (`ifRevisionId`, `set`, `unset`) and `delete`.
 */
function fakeClient(docs: Doc[]) {
  const store = new Map(docs.map((doc) => [doc._id, structuredClone(doc)]))
  let revision = 0
  const commits: string[][] = []
  const all = () => [...store.values()]
  const sourceRef = (doc: Doc) => doc.i18n?.source?._ref

  const client = {
    async getDocument(id: string) {
      return structuredClone(store.get(id))
    },
    async fetch(query: string, params: Record<string, unknown>) {
      if (query.includes('"from": i18n.source._ref')) {
        const ids = params.ids as string[]
        return all()
          .filter(
            (doc) =>
              ids.includes(sourceRef(doc) ?? '') &&
              doc.language === params.language &&
              !doc._id.startsWith('drafts.'),
          )
          .map((doc) => ({from: sourceRef(doc), to: doc._id}))
      }
      if (query.startsWith('*[_id in $ids]._id')) {
        return (params.ids as string[]).filter((id) => store.has(id))
      }
      if (query.includes('| order(')) {
        const found = all()
          .filter(
            (doc) =>
              doc._type === params.type &&
              doc.language === params.language &&
              sourceRef(doc) === params.id,
          )
          .sort((a, b) => Number(a._id.startsWith('drafts.')) - Number(b._id.startsWith('drafts.')))
        return found[0]?._id ?? null
      }
      if (query.startsWith('*[i18n.source._ref == $id]._id')) {
        return all()
          .filter((doc) => sourceRef(doc) === params.id)
          .map((doc) => doc._id)
      }
      throw new Error(`unexpected query: ${query}`)
    },
    transaction() {
      const ops: (() => void)[] = []
      const log: string[] = []
      const transaction = {
        createIfNotExists(doc: Doc) {
          log.push(`create ${doc._id}`)
          ops.push(() => {
            if (!store.has(doc._id))
              store.set(doc._id, {...structuredClone(doc), _rev: `r${++revision}`})
          })
          return transaction
        },
        delete(id: string) {
          log.push(`delete ${id}`)
          ops.push(() => store.delete(id))
          return transaction
        },
        patch(id: string, build: (patch: unknown) => unknown) {
          const spec: {rev?: string; set: Record<string, unknown>; unset: string[]} = {
            set: {},
            unset: [],
          }
          const builder = {
            ifRevisionId(rev: string) {
              spec.rev = rev
              return builder
            },
            set(values: Record<string, unknown>) {
              Object.assign(spec.set, values)
              return builder
            },
            unset(keys: string[]) {
              spec.unset.push(...keys)
              return builder
            },
          }
          build(builder)
          log.push(`patch ${id}`)
          ops.push(() => {
            const doc = store.get(id)!
            if (spec.rev && doc._rev !== spec.rev)
              throw Object.assign(new Error('conflict'), {statusCode: 409})
            const next = {...doc, ...structuredClone(spec.set), _rev: `r${++revision}`}
            for (const key of spec.unset) delete (next as Record<string, unknown>)[key]
            store.set(id, next)
          })
          return transaction
        },
        async commit() {
          for (const op of ops) op()
          commits.push(log)
        },
      }
      return transaction
    },
  }
  return {client: client as never, store, commits}
}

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
