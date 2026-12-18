import {defineConfig} from '@sanity/pkg-utils'

/** Each subpath and its entry under `src/`. */
const entries = {
  '.': 'index.ts',
  './core': 'core/index.ts',
  './function': 'function/index.ts',
  './policy': 'policy/index.ts',
  './migrate': 'migrate/index.ts',
}

export default defineConfig({
  dist: 'dist',
  tsconfig: 'tsconfig.dist.json',
  exports: Object.fromEntries(
    Object.entries(entries).map(([subpath, source]) => {
      const out = subpath === '.' ? 'index' : subpath.slice(2)
      return [
        subpath,
        {source: `./src/${source}`, import: `./dist/${out}.js`, default: `./dist/${out}.js`},
      ]
    }),
  ),
  // The Studio, the Function runtime and Node provide these.
  deps: {
    neverBundle: [/^sanity(\/.*)?$/, /^@sanity\/(client|functions|ui|icons)(\/.*)?$/, /^node:/],
  },
  strictOptions: {
    // `@sanity/ui` and `@sanity/icons` are peer dependencies on purpose: the plugin must use the
    // Studio's own copy (a nested copy would mean a second ThemeProvider and Tooltip context).
    noSanityUiPeerDependency: 'off',
    noSanityIconsPeerDependency: 'off',
  },
  // No release tags (`@public`/`@beta`) on this API yet.
  tsdoc: false,
})
