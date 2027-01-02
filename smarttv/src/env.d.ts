// Values the build writes into the code (see vite.config.ts).
declare const __PLATFORM__: 'web' | 'webos' | 'tizen' | 'vidaa' | 'desktop' | 'phone'
declare const __VERSION_NAME__: string
declare const __VERSION_CODE__: number
declare const __TMDB_TOKEN__: string
declare const __OPENSUBTITLES_KEY__: string
declare const __SYNC_URL__: string
declare const __SYNC_APP_KEY__: string
declare const __UPDATE_LIST__: string
declare const __SAMSUNG_UPDATES__: string
declare const __TEXT_GRID__: boolean
/** The owner's own service logos in this build (the phone's only), as file names: netflix.png. Empty in every other build. */
declare const __OWN_LOGOS__: readonly string[]
