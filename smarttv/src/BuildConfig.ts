// Counterpart of the Android build's BuildConfig: values fixed when the app is built.
// The version comes from the repo's version.properties, the keys from local.properties or the
// environment (never from a file in the repo).

export const BuildConfig = {
  VERSION_NAME: __VERSION_NAME__,
  VERSION_CODE: __VERSION_CODE__,
  TMDB_TOKEN: __TMDB_TOKEN__,
  OPENSUBTITLES_KEY: __OPENSUBTITLES_KEY__,
  /** The sync server and the key it asks our apps for (sync/README.md); empty: no syncing between devices. */
  SYNC_URL: __SYNC_URL__,
  SYNC_APP_KEY: __SYNC_APP_KEY__,
  /** The list with the newest LG and Samsung version (system/Updater.ts); empty: the app does not look. */
  UPDATE_LIST: __UPDATE_LIST__,
  /** Where the Samsung app finds the files of a newer version (platform/tizenUpdate.ts); empty: nowhere. */
  SAMSUNG_UPDATES: __SAMSUNG_UPDATES__,
  /** Which TV platform this build is for; 'web' is the build for a desktop browser. */
  PLATFORM: __PLATFORM__,
} as const
