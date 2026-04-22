package com.goldbell.fleetops.data.auth

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.goldbell.fleetops.data.network.UserDto
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

/** In-memory representation of the authenticated session. */
data class UserSession(
    val token: String,
    val id: String,
    val email: String,
    val fullName: String,
    val role: String,
)

/**
 * DataStore-backed persistence for the authenticated user's JWT and
 * profile fields. All reads are exposed as a [Flow] so the UI can
 * react to login/logout without manual re-queries.
 */
@Singleton
class TokenStore @Inject constructor(
    private val dataStore: DataStore<Preferences>,
) {

    val session: Flow<UserSession?> = dataStore.data
        .catch { throwable ->
            if (throwable is IOException) emit(emptyPreferences()) else throw throwable
        }
        .map { prefs ->
            val token = prefs[KEY_AUTH_TOKEN]?.takeIf { it.isNotBlank() } ?: return@map null
            val id = prefs[KEY_USER_ID] ?: return@map null
            val email = prefs[KEY_USER_EMAIL] ?: return@map null
            val fullName = prefs[KEY_USER_FULL_NAME] ?: return@map null
            val role = prefs[KEY_USER_ROLE] ?: return@map null
            UserSession(
                token = token,
                id = id,
                email = email,
                fullName = fullName,
                role = role,
            )
        }

    suspend fun setSession(token: String, user: UserDto) {
        dataStore.edit { prefs ->
            prefs[KEY_AUTH_TOKEN] = token
            prefs[KEY_USER_ID] = user.id
            prefs[KEY_USER_EMAIL] = user.email
            prefs[KEY_USER_FULL_NAME] = user.fullName
            prefs[KEY_USER_ROLE] = user.role
        }
    }

    suspend fun clear() {
        dataStore.edit { prefs ->
            prefs.remove(KEY_AUTH_TOKEN)
            prefs.remove(KEY_USER_ID)
            prefs.remove(KEY_USER_EMAIL)
            prefs.remove(KEY_USER_FULL_NAME)
            prefs.remove(KEY_USER_ROLE)
        }
    }

    private fun emptyPreferences(): Preferences =
        androidx.datastore.preferences.core.emptyPreferences()

    private companion object {
        val KEY_AUTH_TOKEN = stringPreferencesKey("auth_token")
        val KEY_USER_ID = stringPreferencesKey("user_id")
        val KEY_USER_EMAIL = stringPreferencesKey("user_email")
        val KEY_USER_FULL_NAME = stringPreferencesKey("user_full_name")
        val KEY_USER_ROLE = stringPreferencesKey("user_role")
    }
}
