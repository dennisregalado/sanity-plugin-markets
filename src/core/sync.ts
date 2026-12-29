/**
 * The core of Markets: builds a language twin from its source document. Pure and synchronous, so
 * the Function, the Studio, migrations and tests share it.
 *
 * - Structure and non-text fields follow the source (array order and membership, images,
 *   settings). References are mapped to their twins through `mapRef`, except inside the object
 *   types in `keepReferencesIn`.
 * - Text (plain strings and Portable Text) follows the source until an editor changes it. Each text
 *   path has an entry in `i18n.fields` with two hashes: the source value it was written from
 *   (`sourceHash`) and the value the sync wrote (`valueHash`). A twin value that no longer matches
 *   `valueHash` was edited, so it is kept; when the source then changes, it is flagged `outdated`.
 * - With machine translation, the text a twin follows is a translation of the source
 *   (`mode: 'auto'`) instead of the source itself (`mode: 'fallback'`). `syncTwin` lists the fields
 *   that want one (`wanted`), the caller translates them, and a second call writes them
 *   (`options.machine`).
 * - `local` fields (the language, a slug) are each language's own: copied once, never synced.
 * - `adapt` fields follow the source, as their contents would, until a market changes them, as
 *   Shopify's market overrides do. Their entry hashes the value's shape (`shapeOf`: everything
 *   but text and local values), so adding, removing or reordering items, or changing a shared value
 *   inside, is an override; translating text inside is not. An overridden value is kept, and
 *   flagged `outdated` when the source changes after that.
 */

import {isAdaptNode, nodeAt, resolveNode, type Policy, type PolicyNode} from './policy'

/** One translatable or adaptable field of a twin, as the sync last wrote it. */
export type FieldEntry = {
  _key: string
  _type: 'i18nField'
  /** `title`, `sections[_key=="a1"].heading`: Sanity's `pathToString` format. */
  path: string
  /** `adapt` for an adapt field; absent for text. */
  role?: 'adapt'
  mode: 'fallback' | 'auto'
  /** Hash of the source value this field was written from. */
  sourceHash: string
  /** Hash of the value the sync wrote; of its shape (`shapeOf`) for an adapt field. */
  valueHash: string
  /** The source changed after an editor translated (or a market overrode) this field. */
  outdated: boolean
  /** Plain text of the source value, for the "source changed" line. */
  sourceText?: string
}

/** The `i18n` object the sync writes on every twin. */
export type I18nState = {
  _type: 'i18n'
  /** The source document. Weak, so deleting it isn't blocked; the Function deletes the twins. */
  source: {_type: 'reference'; _ref: string; _weak: true}
  fields: FieldEntry[]
}

export type SyncDocument = Record<string, unknown> & {
  _id?: string
  _type?: string
  _rev?: string
  i18n?: I18nState
}

export type SyncOptions = {
  /** The twin's language. */
  language: string
  /** ID for a new twin. Ignored when the twin exists. */
  id: string
  /** The language field. Defaults to `language`. */
  languageField?: string
  /** Source document ID → its twin's ID in `language`. Unmapped IDs stay as they are. */
  mapRef?: (id: string) => string
  /** Object types whose references stay on the source document. */
  keepReferencesIn?: readonly string[]
  /** Machine translations to write: path → translated value of today's source. */
  machine?: ReadonlyMap<string, unknown>
}

export type SyncResult = {
  document: SyncDocument
  /** False when writing `document` would change nothing. */
  changed: boolean
  /** Followed text with no current machine translation: path → source value to translate. */
  wanted: Map<string, unknown>
}

// --- Hashing -------------------------------------------------------------------------------------

/** JSON with sorted keys, so equal values always hash the same. */
export function stableStringify(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const object = value as Record<string, unknown>
  return `{${Object.keys(object)
    .filter((key) => object[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`)
    .join(',')}}`
}

/** FNV-1a (32-bit) of the stable JSON, in base 36. `''` for undefined. */
export function hash(value: unknown): string {
  if (value === undefined) return ''
  const input = stableStringify(value)
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/** Readable text of a string or Portable Text value, for review lines. */
export function plainText(value: unknown, max = 500): string {
  let text = ''
  if (typeof value === 'string') text = value
  else if (Array.isArray(value)) {
    text = value
      .map((block) =>
        Array.isArray((block as {children?: unknown})?.children)
          ? (block as {children: {text?: string}[]}).children
              .map((child) => child?.text ?? '')
              .join('')
          : '',
      )
      .filter(Boolean)
      .join('\n')
  }
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

// --- Paths ---------------------------------------------------------------------------------------

export type PathSegment = string | {_key: string}

/** Same format as Sanity's `pathToString`: `sections[_key=="a1"].heading`. */
export function pathToString(path: readonly PathSegment[]): string {
  return path.reduce<string>((out, segment) => {
    if (typeof segment === 'string') return out ? `${out}.${segment}` : segment
    return `${out}[_key=="${segment._key}"]`
  }, '')
}

/** Parses `pathToString`'s output back to segments. */
export function stringToPath(path: string): PathSegment[] {
  const segments: PathSegment[] = []
  const pattern = /([^.[\]]+)|\[_key=="([^"]*)"\]/g
  for (const match of path.matchAll(pattern)) {
    segments.push(match[1] !== undefined ? match[1] : {_key: match[2]})
  }
  return segments
}

/** The value at a path, or undefined. */
export function getAt(value: unknown, path: string | readonly PathSegment[]): unknown {
  const segments = typeof path === 'string' ? stringToPath(path) : path
  let current: unknown = value
  for (const segment of segments) {
    if (current === null || typeof current !== 'object') return undefined
    if (typeof segment === 'string') current = (current as Record<string, unknown>)[segment]
    else if (Array.isArray(current))
      current = current.find((item) => (item as {_key?: string})?._key === segment._key)
    else return undefined
  }
  return current
}

const keyFor = (path: string) => `f${hash(path)}`

// --- Field states --------------------------------------------------------------------------------

/**
 * What an editor sees for a translatable field in a twin: following the source (`follows`), or a
 * machine translation of it (`machine`); edited (`translated`); edited, and the source changed
 * since (`changed`). An adapt field is `follows`, `overridden` or `changed`. Derived from the
 * value, so there is no flag to forget.
 */
export type FieldState = 'follows' | 'machine' | 'translated' | 'overridden' | 'changed'

/** The state of a text entry. Adapt entries need the policy: use `entryState`. */
export function fieldState(entry: FieldEntry, value: unknown): FieldState {
  if (value === undefined || hash(value) === entry.valueHash) {
    return entry.mode === 'auto' ? 'machine' : 'follows'
  }
  return entry.outdated ? 'changed' : 'translated'
}

/** A fresh entry for a value written from the source. */
export function entryFor(path: string, source: unknown): FieldEntry {
  const sourceHash = hash(source)
  return {
    _key: keyFor(path),
    _type: 'i18nField',
    path,
    mode: 'fallback',
    sourceHash,
    valueHash: sourceHash,
    outdated: false,
    sourceText: plainText(source),
  }
}

/** An entry for an adapt field written from `source`; `valueHash` is the written value's shape. */
export function adaptEntryFor(path: string, source: unknown, valueHash: string): FieldEntry {
  return {
    _key: keyFor(path),
    _type: 'i18nField',
    path,
    role: 'adapt',
    mode: 'fallback',
    sourceHash: hash(source),
    valueHash,
    outdated: false,
  }
}

/** An entry for a machine translation of `source`, written as `value`. */
export function machineEntryFor(path: string, source: unknown, value: unknown): FieldEntry {
  return {...entryFor(path, source), mode: 'auto', valueHash: hash(value)}
}

// --- References ----------------------------------------------------------------------------------

/** No text at all: unset, null, an empty string or an empty array. */
const isEmptyText = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0)

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const isAssetRef = (id: string) => /^(image|file)-/.test(id)

/** Document IDs referenced outside asset fields and `keep` types: the ones that may have twins. */
export function collectRefs(
  value: unknown,
  keep: readonly string[] = [],
  out = new Set<string>(),
): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => collectRefs(item, keep, out))
  else if (isObject(value)) {
    if (typeof value._type === 'string' && keep.includes(value._type)) return out
    if (typeof value._ref === 'string' && !isAssetRef(value._ref)) out.add(value._ref)
    for (const [key, child] of Object.entries(value))
      if (!key.startsWith('_')) collectRefs(child, keep, out)
  }
  return out
}

function mapRefs(
  value: unknown,
  mapRef: ((id: string) => string) | undefined,
  keep: readonly string[],
): unknown {
  if (Array.isArray(value)) return value.map((item) => mapRefs(item, mapRef, keep))
  if (!isObject(value)) return value
  if (typeof value._type === 'string' && keep.includes(value._type)) return structuredClone(value)
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) out[key] = mapRefs(child, mapRef, keep)
  if (mapRef && typeof value._ref === 'string' && !isAssetRef(value._ref))
    out._ref = mapRef(value._ref)
  return out
}

// --- Sync ----------------------------------------------------------------------------------------

/** Fields Sanity writes. Never copied or compared. */
export const SYSTEM_FIELDS: ReadonlySet<string> = new Set([
  '_id',
  '_rev',
  '_createdAt',
  '_updatedAt',
  '_system',
  '_originalId',
])

/**
 * What makes an adapt field's value the market's own: everything but its text and local values.
 * Those are left out, not nulled, so translating, clearing or filling in text inside never counts
 * as an override; item keys, types and order and every shared value do.
 */
export function shapeOf(policy: Policy, node: PolicyNode, value: unknown): unknown {
  const resolved = resolveNode(policy, node)
  if (isAdaptNode(resolved)) return shapeOf(policy, resolved.adapt, value)
  if (typeof resolved === 'string' || !value || typeof value !== 'object') return value
  if ('o' in resolved) {
    if (Array.isArray(value)) return value
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (SYSTEM_FIELDS.has(key)) continue
      if (key.startsWith('_')) {
        out[key] = child
        continue
      }
      const childNode = resolveNode(policy, resolved.o[key] ?? 'shared')
      if (childNode !== 'text' && childNode !== 'local')
        out[key] = shapeOf(policy, childNode, child)
    }
    return out
  }
  if (!Array.isArray(value)) return value
  return value.map((item) =>
    isObject(item) ? shapeOf(policy, resolved.a[String(item._type)] ?? 'shared', item) : item,
  )
}

/** Hash of `shapeOf`: an adapt entry's `valueHash`. */
export const shapeHash = (policy: Policy, node: PolicyNode, value: unknown) =>
  hash(shapeOf(policy, node, value))

/**
 * The state of any entry of `document` (a twin), text or adapt. An adapt field follows while its
 * shape still hashes to `valueHash`; otherwise it is `overridden`, or `changed` once the source
 * changed since.
 */
export function entryState(
  policy: Policy,
  type: string,
  document: unknown,
  entry: FieldEntry,
): FieldState {
  const value = getAt(document, entry.path)
  if (entry.role !== 'adapt') return fieldState(entry, value)
  const node = nodeAt(policy, type, document, stringToPath(entry.path))
  if (shapeHash(policy, node, value) === entry.valueHash) return 'follows'
  return entry.outdated ? 'changed' : 'overridden'
}

class Walker {
  readonly next = new Map<string, FieldEntry>()
  readonly wanted = new Map<string, unknown>()
  private readonly previous: Map<string, FieldEntry>

  constructor(
    private readonly policy: Policy,
    previous: FieldEntry[] | undefined,
    private readonly mapRef: ((id: string) => string) | undefined,
    private readonly keep: readonly string[],
    private readonly machine?: ReadonlyMap<string, unknown>,
  ) {
    this.previous = new Map((previous ?? []).map((entry) => [entry.path, entry]))
  }

  /** False inside a `keepReferencesIn` object: its references stay on the source. */
  private mapping = true

  private shared(source: unknown) {
    return mapRefs(source, this.mapping ? this.mapRef : undefined, this.keep)
  }

  node(node: PolicyNode, source: unknown, twin: unknown, path: PathSegment[]): unknown {
    const resolved = resolveNode(this.policy, node)
    if (isAdaptNode(resolved)) return this.adapt(resolved.adapt, source, twin, path)
    if (resolved === 'local') return twin !== undefined ? twin : structuredClone(source)
    if (resolved === 'text') return this.text(source, twin, path)
    if (typeof resolved === 'object' && 'o' in resolved)
      return this.object(resolved.o, source, twin, path)
    if (typeof resolved === 'object' && 'a' in resolved)
      return this.array(resolved.a, source, twin, path)
    return this.shared(source)
  }

  object(
    fields: Record<string, PolicyNode>,
    source: unknown,
    twin: unknown,
    path: PathSegment[],
    skip: ReadonlySet<string> = new Set(),
  ): unknown {
    // The source removed it, or it isn't an object: structure follows the source.
    if (!isObject(source)) return this.shared(source)
    if (this.mapping && typeof source._type === 'string' && this.keep.includes(source._type)) {
      this.mapping = false
      try {
        return this.object(fields, source, twin, path, skip)
      } finally {
        this.mapping = true
      }
    }
    const twinObject = isObject(twin) ? twin : undefined
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(source)) {
      if (SYSTEM_FIELDS.has(key) || skip.has(key)) continue
      if (key.startsWith('_')) {
        out[key] = structuredClone(value)
        continue
      }
      const result = this.node(fields[key] ?? 'shared', value, twinObject?.[key], [...path, key])
      if (result !== undefined) out[key] = result
    }
    // A twin's own fields stay, even where the source has none: local ones, text it has of its own,
    // and adapt ones the market set.
    for (const [key, node] of Object.entries(fields)) {
      if (skip.has(key) || key in source || twinObject?.[key] === undefined) continue
      const resolved = resolveNode(this.policy, node)
      if (resolved === 'local') out[key] = twinObject[key]
      else if (resolved === 'text') {
        const result = this.text(undefined, twinObject[key], [...path, key])
        if (result !== undefined) out[key] = result
      } else if (isAdaptNode(resolved)) {
        const result = this.adapt(resolved.adapt, undefined, twinObject[key], [...path, key])
        if (result !== undefined) out[key] = result
      }
    }
    return out
  }

  /**
   * An adapt field: walked as `inner` while the twin's shape is the one the sync last wrote (or,
   * with no entry yet, the source's), else kept as the market's own. Nested text entries of an
   * overridden value are dropped: the whole value is the market's.
   */
  adapt(inner: PolicyNode, source: unknown, twin: unknown, segments: PathSegment[]): unknown {
    if (source === undefined && twin === undefined) return undefined
    const path = pathToString(segments)
    const previous = this.previous.get(path)
    const entry = previous?.role === 'adapt' ? previous : undefined
    const twinShape = shapeHash(this.policy, inner, twin)
    const fromSource = () => shapeHash(this.policy, inner, this.shared(source))
    // No entry: a twin from before the field was adapt, or a migrated one. Unset follows.
    const follows = entry
      ? twinShape === entry.valueHash
      : twin === undefined || twinShape === fromSource()

    if (follows) {
      const value = this.node(inner, source, twin, segments)
      if (value !== undefined) {
        this.next.set(path, adaptEntryFor(path, source, shapeHash(this.policy, inner, value)))
      }
      return value
    }
    this.next.set(
      path,
      entry
        ? {...entry, outdated: entry.outdated || entry.sourceHash !== hash(source)}
        : adaptEntryFor(path, source, fromSource()),
    )
    return twin
  }

  array(members: Record<string, PolicyNode>, source: unknown, twin: unknown, path: PathSegment[]) {
    if (!Array.isArray(source)) return this.shared(source)
    const twinItems = new Map<string, unknown>()
    if (Array.isArray(twin)) {
      for (const item of twin) {
        const key = (item as {_key?: string})?._key
        if (key) twinItems.set(key, item)
      }
    }
    return source.map((item) => {
      const key = (item as {_key?: string})?._key
      if (!isObject(item) || !key) return this.shared(item)
      const node = members[String(item._type)] ?? 'shared'
      return this.node(node, item, twinItems.get(key), [...path, {_key: key}])
    })
  }

  text(source: unknown, twin: unknown, segments: PathSegment[]): unknown {
    const path = pathToString(segments)
    const sourceHash = hash(source)
    const entry = this.previous.get(path)
    if (source === undefined) {
      // The source has no value. Text that follows it goes with it. Text the twin has of its own
      // stays: translated before it was synced (a migrated twin) or after, flagged once the source
      // has a value again.
      if (isEmptyText(twin) || (entry && hash(twin) === entry.valueHash)) return undefined
      this.next.set(
        path,
        entry
          ? {...entry, outdated: entry.outdated || entry.sourceHash !== sourceHash}
          : entryFor(path, source),
      )
      return twin
    }
    const untouched = twin === undefined || hash(twin) === (entry ? entry.valueHash : sourceHash)

    if (untouched) {
      // A machine translation of today's source: still current.
      if (entry?.mode === 'auto' && entry.sourceHash === sourceHash && twin !== undefined) {
        this.next.set(path, entry)
        return twin
      }
      const machine = this.machine?.get(path)
      if (machine !== undefined) {
        this.next.set(path, machineEntryFor(path, source, machine))
        return structuredClone(machine)
      }
      if (plainText(source).trim()) this.wanted.set(path, source)
      this.next.set(path, entryFor(path, source))
      return structuredClone(source)
    }
    if (!entry) {
      // Translated before it was synced (a migrated twin): keep it, as an edit of today's source.
      this.next.set(path, {...entryFor(path, source), valueHash: sourceHash})
      return twin
    }
    this.next.set(path, {...entry, outdated: entry.outdated || entry.sourceHash !== sourceHash})
    return twin
  }
}

function comparable(document: SyncDocument | undefined): string {
  if (!document) return ''
  const copy: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(document))
    if (!SYSTEM_FIELDS.has(key)) copy[key] = value
  return stableStringify(copy)
}

/**
 * The twin of `source` in `options.language`. `twin` is its current content (published or draft),
 * or undefined to make a new one.
 */
export function syncTwin(
  policy: Policy,
  source: SyncDocument,
  twin: SyncDocument | undefined,
  options: SyncOptions,
): SyncResult {
  const type = String(source._type)
  const root = resolveNode(policy, policy.documents[type])
  if (typeof root !== 'object' || !('o' in root)) {
    throw new Error(`markets: no policy for document type ${type}. Regenerate the policy.`)
  }
  const languageField = options.languageField ?? 'language'

  const walker = new Walker(
    policy,
    twin?.i18n?.fields,
    options.mapRef,
    options.keepReferencesIn ?? [],
    options.machine,
  )
  const body = walker.object(
    root.o,
    source,
    twin,
    [],
    new Set([languageField, 'i18n']),
  ) as SyncDocument

  const document: SyncDocument = {
    ...body,
    _id: twin?._id ?? options.id,
    _type: type,
    [languageField]: options.language,
    i18n: {
      _type: 'i18n',
      source: {
        _type: 'reference',
        _ref: String(source._id).replace(/^drafts\./, ''),
        _weak: true,
      },
      fields: [...walker.next.values()],
    },
  }
  return {document, changed: comparable(document) !== comparable(twin), wanted: walker.wanted}
}

/** Top-level fields to set and unset to turn `current` into `next`, for a patch. */
export function topLevelDiff(current: SyncDocument, next: SyncDocument) {
  const set: Record<string, unknown> = {}
  const unset: string[] = []
  for (const [key, value] of Object.entries(next)) {
    if (SYSTEM_FIELDS.has(key) || key === '_type') continue
    if (stableStringify(value) !== stableStringify(current[key])) set[key] = value
  }
  for (const key of Object.keys(current)) {
    if (!SYSTEM_FIELDS.has(key) && !key.startsWith('_') && !(key in next)) unset.push(key)
  }
  return {set, unset}
}

/** Fields that need review: entries the sync flagged because the source changed. */
export const isOutdated = (entry: Pick<FieldEntry, 'outdated'>) => entry.outdated
