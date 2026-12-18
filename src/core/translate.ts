/**
 * Machine translation: text a twin still takes from its source gets a translation instead,
 * refreshed when the source changes. Text an editor wrote is never touched. The service is a
 * `Translator`, so any provider can stand in for the default (Sanity Agent Actions).
 */

export type TranslateLanguage = {id: string; title: string}

/** One piece of text. Pieces of the same Portable Text block share a `group`. */
export type TranslateItem = {id: string; text: string; group?: string}

/** Translates every item; returns item ID → translated text. Missing IDs stay untranslated. */
export type Translator = (
  items: TranslateItem[],
  from: TranslateLanguage,
  to: TranslateLanguage,
) => Promise<Record<string, string>>

// --- Text pieces ---------------------------------------------------------------------------------

type Span = {_type?: string; text?: unknown}
type Block = {_type?: string; _key?: string; children?: Span[]}

const isTextBlock = (value: unknown): value is Block & {children: Span[]} =>
  !!value &&
  typeof value === 'object' &&
  Array.isArray((value as Block).children) &&
  ((value as Block)._type ?? 'block') === 'block'

/** The pieces of text in a string or Portable Text value, in order. Empty ones are left out. */
export function pieces(value: unknown): {text: string; block?: number}[] {
  if (typeof value === 'string') return value.trim() ? [{text: value}] : []
  if (!Array.isArray(value)) return []
  const out: {text: string; block?: number}[] = []
  value.forEach((block, index) => {
    if (!isTextBlock(block)) return
    for (const child of block.children) {
      if (typeof child?.text === 'string' && child.text.trim()) {
        out.push({text: child.text, block: index})
      }
    }
  })
  return out
}

/** `value` with its pieces replaced by `texts`, in `pieces` order. Marks and structure stay. */
export function withPieces(value: unknown, texts: string[]): unknown {
  if (typeof value === 'string') return value.trim() ? (texts[0] ?? value) : value
  if (!Array.isArray(value)) return value
  const copy = structuredClone(value) as unknown[]
  let index = 0
  for (const block of copy) {
    if (!isTextBlock(block)) continue
    for (const child of block.children) {
      if (typeof child?.text === 'string' && child.text.trim()) {
        child.text = texts[index] ?? child.text
        index++
      }
    }
  }
  return copy
}

// --- Translating fields --------------------------------------------------------------------------

const MAX_ITEMS = 60
const MAX_CHARS = 8000

function batches(items: TranslateItem[]) {
  const out: TranslateItem[][] = []
  let current: TranslateItem[] = []
  let chars = 0
  for (const item of items) {
    if (current.length && (current.length >= MAX_ITEMS || chars + item.text.length > MAX_CHARS)) {
      out.push(current)
      current = []
      chars = 0
    }
    current.push(item)
    chars += item.text.length
  }
  if (current.length) out.push(current)
  return out
}

/**
 * Translates field values (path → source value). Returns path → translated value for every
 * field whose pieces all came back; a field with a failed piece is left out, so it keeps the source
 * text and is tried again at the next sync.
 */
export async function translateFields(
  fields: ReadonlyMap<string, unknown>,
  translator: Translator,
  from: TranslateLanguage,
  to: TranslateLanguage,
): Promise<Map<string, unknown>> {
  const items: TranslateItem[] = []
  const layout = new Map<string, string[]>()
  let next = 0
  for (const [path, value] of fields) {
    const ids: string[] = []
    for (const piece of pieces(value)) {
      const id = String(next++)
      ids.push(id)
      const group = piece.block === undefined ? undefined : `${path}#${piece.block}`
      items.push({id, text: piece.text, ...(group ? {group} : {})})
    }
    if (ids.length) layout.set(path, ids)
  }

  const translated: Record<string, string> = {}
  const results = await Promise.allSettled(
    batches(items).map((batch) => translator(batch, from, to)),
  )
  for (const result of results) {
    if (result.status === 'fulfilled') Object.assign(translated, result.value)
    else console.warn('markets: translation failed:', String(result.reason))
  }

  const out = new Map<string, unknown>()
  for (const [path, ids] of layout) {
    const texts = ids.map((id) => translated[id])
    if (texts.every((text) => typeof text === 'string' && text.length > 0)) {
      out.set(path, withPieces(fields.get(path), texts))
    }
  }
  return out
}

// --- Default translator: Sanity Agent Actions ----------------------------------------------------

/** The part of a Sanity client the default translator uses, so this file needs no imports. */
type PromptRequest = {
  format: 'json'
  instruction: string
  instructionParams: {input: string}
  temperature: number
}
type PromptClient = {
  withConfig(config: {apiVersion: string}): {
    agent: {action: {prompt(request: PromptRequest): Promise<unknown>}}
  }
}

export type AgentTranslatorOptions = {
  /** How to translate: tone, regional variant, terms to prefer. */
  styleGuide?: string
  /** Phrases kept as they are, such as brand and product names. */
  protectedPhrases?: string[]
}

/**
 * A `Translator` on Sanity's Agent Actions (`prompt`), billed to the project. Needs no deployed
 * schema; the client needs a token that can use Agent Actions.
 */
export function agentTranslator(
  client: PromptClient,
  options: AgentTranslatorOptions = {},
): Translator {
  // Agent Actions are only served on the experimental API version.
  const agent = client.withConfig({apiVersion: 'vX'})
  return async (items, from, to) => {
    const instruction = [
      `Translate website copy from ${from.title} (${from.id}) to ${to.title} (${to.id}).`,
      'The input is a JSON array of items with "id", "text" and sometimes "group".',
      'Items with the same group are consecutive pieces of one paragraph, split where its',
      'formatting changes: translate them so that, joined in order, they read as one natural',
      'sentence, and keep each piece in its own item.',
      'Keep leading and trailing spaces, numbers, URLs and email addresses as they are.',
      options.protectedPhrases?.length
        ? `Never translate these phrases: ${options.protectedPhrases.join(', ')}.`
        : '',
      options.styleGuide ? `Style guide: ${options.styleGuide}` : '',
      'Return a JSON object mapping every item id to its translated text, and nothing else.',
      'Input: $input',
    ]
      .filter(Boolean)
      .join('\n')

    const result = await agent.agent.action.prompt({
      format: 'json',
      instruction,
      instructionParams: {input: JSON.stringify(items)},
      temperature: 0,
    })
    const out: Record<string, string> = {}
    if (result && typeof result === 'object') {
      for (const item of items) {
        const text = (result as Record<string, unknown>)[item.id]
        if (typeof text === 'string') out[item.id] = text
      }
    }
    return out
  }
}

/** A language ID with its English name for the prompt, e.g. `fr` → French. */
export function translateLanguage(id: string): TranslateLanguage {
  let title = id
  try {
    title = new Intl.DisplayNames(['en'], {type: 'language'}).of(id) ?? id
  } catch {
    // An ID Intl doesn't know: the prompt gets the ID alone.
  }
  return {id, title}
}
