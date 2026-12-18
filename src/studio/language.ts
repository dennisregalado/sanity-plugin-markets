/**
 * The Studio's language: one choice for the whole Studio, like a market switch in Shopify. Lists
 * show that language's documents, and the document header's picker sets it. Kept per browser.
 */

import {useSyncExternalStore} from 'react'
import {BehaviorSubject} from 'rxjs'

import {resolveMarkets, type MarketsConfig, type MarketsConfigWithPolicy} from '../core/config'

const STORAGE_KEY = 'sanity-plugin-markets.language'

let active: MarketsConfigWithPolicy | undefined

/** The current language. Empty until `markets()` is configured. */
export const marketLanguage$ = new BehaviorSubject<string>('')

const isLanguage = (config: MarketsConfig, value: unknown): value is string =>
  config.languages.some(({id}) => id === value)

function storedLanguage(config: MarketsConfig): string {
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (isLanguage(config, stored)) return stored
  } catch {
    // Storage can be blocked; the source language is fine.
  }
  return resolveMarkets(config).sourceLanguage
}

/** Called by `markets()`: the config structure helpers and the language store read. */
export function registerMarkets(config: MarketsConfigWithPolicy): void {
  active = config
  if (!isLanguage(config, marketLanguage$.value)) marketLanguage$.next(storedLanguage(config))
}

/** The config given to `markets()`. Throws when the plugin isn't configured. */
export function activeMarkets(): MarketsConfigWithPolicy {
  if (!active) {
    throw new Error(
      'markets: add the markets() plugin to the Studio config before using its structure helpers',
    )
  }
  return active
}

/** Switches the Studio's language. IDs that aren't configured languages are ignored. */
export function setMarketLanguage(language: string): void {
  if (!active || !isLanguage(active, language) || language === marketLanguage$.value) return
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, language)
  } catch {
    // See storedLanguage.
  }
  marketLanguage$.next(language)
}

/** The Studio's current language, as React state. */
export function useMarketLanguage(): string {
  return useSyncExternalStore(
    (onChange) => {
      const subscription = marketLanguage$.subscribe(onChange)
      return () => subscription.unsubscribe()
    },
    () => marketLanguage$.value,
    () => marketLanguage$.value,
  )
}
