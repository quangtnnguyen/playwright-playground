import {
    fallbackMapping,
    FALLBACK_MAPPING_ID,
    tokenMappings,
} from '@simulator/defaults'
import { providerRoute } from '@simulator/provider-routes'

export { FALLBACK_MAPPING_ID }
export const TOKEN_MAPPING_ID = 'c0010000-0000-4000-8000-000000000001'
export const JSON_TOKEN_MAPPING_ID = 'c0010000-0000-4000-8000-000000000003'

export function defaultMappings() {
    return [
        ...tokenMappings(providerRoute('tmis'), {
            form: TOKEN_MAPPING_ID,
            json: JSON_TOKEN_MAPPING_ID,
        }),
        fallbackMapping(),
    ]
}
