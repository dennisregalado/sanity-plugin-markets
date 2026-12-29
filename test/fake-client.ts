import type {SyncDocument} from '../src/core/sync'

export type Doc = SyncDocument & {_id: string; _type: string}

/**
 * An in-memory dataset with the client calls the sync makes: the queries it sends, `getDocument`
 * and transactions with `createIfNotExists`, `patch` (`ifRevisionId`, `set`, `unset`) and `delete`.
 */
export function fakeClient(docs: Doc[]) {
  const store = new Map(docs.map((doc) => [doc._id, structuredClone(doc)]))
  let revision = 0
  const commits: string[][] = []
  const all = () => [...store.values()]
  const sourceRef = (doc: Doc) => doc.i18n?.source?._ref

  const client = {
    withConfig() {
      return client
    },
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
      if (query === '*[_type == $metadataType]') {
        return all().filter((doc) => doc._type === params.metadataType)
      }
      if (query.startsWith('*[_type in $types')) {
        return all().filter(
          (doc) =>
            (params.types as string[]).includes(doc._type) && !doc._id.startsWith('versions.'),
        )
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
          const spec: {
            rev?: string
            setIfMissing: Record<string, unknown>
            set: Record<string, unknown>
            unset: string[]
          } = {setIfMissing: {}, set: {}, unset: []}
          const builder = {
            ifRevisionId(rev: string) {
              spec.rev = rev
              return builder
            },
            setIfMissing(values: Record<string, unknown>) {
              Object.assign(spec.setIfMissing, values)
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
            const next: Record<string, unknown> = {...doc, _rev: `r${++revision}`}
            for (const [key, value] of Object.entries(spec.setIfMissing))
              if (next[key] === undefined) next[key] = structuredClone(value)
            // Dotted paths one level deep (`i18n.source`), as the migration writes them.
            for (const [key, value] of Object.entries(spec.set)) {
              const [head, tail] = key.split('.')
              if (tail) next[head] = {...(next[head] as object), [tail]: structuredClone(value)}
              else next[key] = structuredClone(value)
            }
            for (const key of spec.unset) delete next[key]
            store.set(id, next as Doc)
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
