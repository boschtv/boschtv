package nl.boschtv.tv.ui

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

/**
 * The language of the app's own texts, when it is not the TV's (Settings). Only the texts and dates follow it:
 * what is watched goes by [nl.boschtv.tv.data.Prefs.content] and, without a choice there, by the TV's own
 * language, so Locale.getDefault() stays what the TV says.
 */
object AppLanguage {
    /** The languages there are texts for (res/values-<code>), each in its own words. */
    val names = linkedMapOf("en" to "English", "nl" to "Nederlands", "de" to "Deutsch", "fr" to "Français", "es" to "Español", "tr" to "Türkçe")

    /** The one chosen in Settings; null: the TV's own. Read before anything is drawn ([wrap]). */
    @Volatile var chosen: String? = null
        private set

    /** For dates, numbers and names written in the app's language. */
    val locale: Locale get() = chosen?.let(Locale::forLanguageTag) ?: Locale.getDefault()

    private fun store(context: Context) = context.getSharedPreferences("app_language", Context.MODE_PRIVATE)

    /** [base] with the texts in the chosen language: for the app and each of its screens (attachBaseContext). */
    fun wrap(base: Context): Context {
        chosen = store(base).getString("language", null)?.takeIf { it in names }
        val locale = chosen?.let(Locale::forLanguageTag) ?: return base
        // Nothing but the language: the size of the texts stays the TV's (0: not set).
        return base.createConfigurationContext(Configuration().apply { fontScale = 0f; setLocale(locale) })
    }

    /** Kept at once: the app starts again right after (AppContainer.setLanguage). */
    @android.annotation.SuppressLint("ApplySharedPref")
    fun choose(context: Context, language: String?) {
        store(context).edit().putString("language", language).commit()
    }
}
