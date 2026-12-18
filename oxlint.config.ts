import sanityPluginKitOxlint from '@sanity/plugin-kit/oxlint'
import {defineConfig} from 'oxlint'

export default defineConfig({
  extends: [sanityPluginKitOxlint],
  rules: {
    // Markets walks untyped document JSON (sources, twins, patches, the schema extract) and
    // narrows it by shape at runtime; asserting the shape it just checked is the point.
    'typescript/no-unsafe-type-assertion': 'off',
  },
})
