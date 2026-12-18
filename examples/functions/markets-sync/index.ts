import {createMarketsHandler} from 'sanity-plugin-markets/function'

import config from '../../markets.config'
import {POLICY} from './policy'

export const handler = createMarketsHandler({...config, policy: POLICY})
