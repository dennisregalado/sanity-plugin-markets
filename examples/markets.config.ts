/**
 * The one Markets config, read by the Studio, the sync Function and the policy script. Keep it
 * free of imports other than `defineMarkets`, so the Function can bundle it.
 */
import {defineMarkets} from 'sanity-plugin-markets/core'

export default defineMarkets({
  languages: [
    {id: 'en', title: 'English', icon: '🇺🇸'},
    {id: 'fr', title: 'French', icon: '🇫🇷'},
    {id: 'de', title: 'German', icon: '🇩🇪'},
  ],
  // Defaults to the first language.
  sourceLanguage: 'en',
  types: ['page', 'article', 'settings'],
  // What the schema can't show: an email is a string, but it isn't prose.
  fieldRoles: {'settings.contactEmail': 'shared'},
  // The frontend resolves link references per language itself.
  keepReferencesIn: ['link'],
  machineTranslation: {
    styleGuide: 'Warm, concise website copy that keeps the tone of the original.',
    protectedPhrases: ['Acme'],
  },
  singletons: [{id: 'settings', type: 'settings', title: 'Settings'}],
})
