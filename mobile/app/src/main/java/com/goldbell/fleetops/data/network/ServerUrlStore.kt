package com.goldbell.fleetops.data.network

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import com.goldbell.fleetops.BuildConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Runtime-configurable backend base URL. Defaults to [BuildConfig.API_BASE_URL]
 * but can be overridden in-app (Login → Server settings) so the device can point
 * at ANY host without a rebuild.
 *
 * The active value is mirrored into a `@Volatile` field so
 * [HostSelectionInterceptor] can read it synchronously on the OkHttp thread,
 * while [baseUrlFlow] drives the editable UI.
 */
@Singleton
class ServerUrlStore @Inject constructor(
    private val dataStore: DataStore<Preferences>,
    appScope: CoroutineScope,
) {

    @Volatile
    private var cached: String = normalize(BuildConfig.API_BASE_URL)

    /** Emits the persisted override, or the build default when unset. */
    val baseUrlFlow: Flow<String> = dataStore.data
        .catch { throwable -> if (throwable is IOException) emit(emptyPreferences()) else throw throwable }
        .map { prefs -> normalize(prefs[KEY_BASE_URL]?.takeIf { it.isNotBlank() } ?: BuildConfig.API_BASE_URL) }

    init {
        // Keep the synchronous cache in step with persisted changes.
        appScope.launch { baseUrlFlow.collect { cached = it } }
    }

    /** Synchronous read for the network layer. */
    fun currentOrDefault(): String = cached

    suspend fun setBaseUrl(url: String) {
        val normalized = normalize(url)
        dataStore.edit { prefs -> prefs[KEY_BASE_URL] = normalized }
        cached = normalized
    }

    private companion object {
        val KEY_BASE_URL = stringPreferencesKey("server_base_url")

        /** Trim, default scheme to http://, guarantee a trailing slash for Retrofit. */
        fun normalize(raw: String): String {
            val trimmed = raw.trim()
            if (trimmed.isBlank()) return ensureSlash(BuildConfig.API_BASE_URL)
            val withScheme = if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
                trimmed
            } else {
                "http://$trimmed"
            }
            return ensureSlash(withScheme)
        }

        fun ensureSlash(url: String): String = if (url.endsWith('/')) url else "$url/"
    }
}
