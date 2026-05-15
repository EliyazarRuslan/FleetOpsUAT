package com.goldbell.fleetops.data.auth

import android.app.Activity
import android.content.Context
import com.goldbell.fleetops.BuildConfig
import com.microsoft.identity.client.AuthenticationCallback
import com.microsoft.identity.client.IAuthenticationResult
import com.microsoft.identity.client.IPublicClientApplication
import com.microsoft.identity.client.ISingleAccountPublicClientApplication
import com.microsoft.identity.client.PublicClientApplication
import com.microsoft.identity.client.SignInParameters
import com.microsoft.identity.client.exception.MsalException
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * Thin wrapper over MSAL's [ISingleAccountPublicClientApplication] that
 * exposes a coroutine-friendly `signIn(activity)` returning the Azure AD
 * `id_token`. The token is what `/api/mobile/auth/sso` verifies — never
 * trust claims on-device.
 *
 * Configuration sources (in priority order):
 *   1. BuildConfig.MSAL_CLIENT_ID / MSAL_TENANT_ID, supplied via
 *      local.properties (msal.client.id / msal.tenant.id).
 *   2. res/raw/msal_auth_config.json — template with __MSAL_*__ tokens
 *      substituted at runtime before MSAL parses the file. MSAL requires
 *      a File or resource ID; substituting in-process avoids checking in
 *      the tenant-specific client_id.
 */
@Singleton
class SsoClient @Inject constructor(
    @ApplicationContext private val context: Context,
) {

    private val initMutex = Mutex()
    @Volatile
    private var pca: ISingleAccountPublicClientApplication? = null

    val isConfigured: Boolean
        get() = BuildConfig.MSAL_CLIENT_ID.isNotBlank() &&
            BuildConfig.MSAL_TENANT_ID.isNotBlank() &&
            BuildConfig.MSAL_SIGNATURE_HASH.isNotBlank()

    private suspend fun ensureClient(): ISingleAccountPublicClientApplication {
        pca?.let { return it }
        return initMutex.withLock {
            pca?.let { return@withLock it }
            check(isConfigured) {
                "MSAL is not configured. Set msal.client.id, msal.tenant.id and " +
                    "msal.signature.hash in local.properties."
            }

            val configFile = materializeConfigFile()
            val client = suspendCancellableCoroutine { cont ->
                PublicClientApplication.createSingleAccountPublicClientApplication(
                    context,
                    configFile,
                    object :
                        IPublicClientApplication.ISingleAccountApplicationCreatedListener {
                        override fun onCreated(
                            application: ISingleAccountPublicClientApplication,
                        ) {
                            cont.resume(application)
                        }

                        override fun onError(exception: MsalException) {
                            cont.resumeWithException(exception)
                        }
                    },
                )
            }
            pca = client
            client
        }
    }

    /**
     * Interactive sign-in. Must be called with a live [Activity] because
     * MSAL needs to launch a Custom Tab on top of the current task.
     */
    suspend fun signIn(activity: Activity): Result<String> = runCatching {
        val client = ensureClient()

        // Sign out any cached account first so the user can pick a different
        // identity if they previously signed in.
        suspendCancellableCoroutine<Unit> { cont ->
            client.signOut(object :
                ISingleAccountPublicClientApplication.SignOutCallback {
                override fun onSignOut() {
                    cont.resume(Unit)
                }

                override fun onError(exception: MsalException) {
                    // Non-fatal — sign-in below will surface a clearer error if
                    // the account state is actually broken.
                    cont.resume(Unit)
                }
            })
        }

        val result = suspendCancellableCoroutine<IAuthenticationResult> { cont ->
            val params = SignInParameters.builder()
                .withActivity(activity)
                .withScopes(SCOPES)
                .withCallback(object : AuthenticationCallback {
                    override fun onSuccess(authenticationResult: IAuthenticationResult) {
                        cont.resume(authenticationResult)
                    }

                    override fun onError(exception: MsalException) {
                        cont.resumeWithException(exception)
                    }

                    override fun onCancel() {
                        cont.resumeWithException(SsoCancelledException())
                    }
                })
                .build()
            client.signIn(params)
        }

        val idToken = result.account.idToken
        require(!idToken.isNullOrBlank()) { "Microsoft sign-in returned no id_token" }
        idToken
    }

    private fun materializeConfigFile(): File {
        val template = context.resources
            .openRawResource(com.goldbell.fleetops.R.raw.msal_auth_config)
            .bufferedReader()
            .use { it.readText() }

        val redirectUri = buildRedirectUri()
        val rendered = template
            .replace("__MSAL_CLIENT_ID__", BuildConfig.MSAL_CLIENT_ID)
            .replace("__MSAL_TENANT_ID__", BuildConfig.MSAL_TENANT_ID)
            .replace("__MSAL_REDIRECT_URI__", redirectUri)

        val out = File(context.cacheDir, "msal_auth_config.json")
        out.writeText(rendered)
        return out
    }

    private fun buildRedirectUri(): String {
        val encodedHash = java.net.URLEncoder.encode(
            BuildConfig.MSAL_SIGNATURE_HASH,
            Charsets.UTF_8.name(),
        )
        return "msauth://${context.packageName}/$encodedHash"
    }

    private companion object {
        // openid + profile + email yields a populated id_token; offline_access
        // would also produce a refresh token but we don't currently call MS Graph
        // from the device, so keep the scope set minimal.
        val SCOPES: List<String> = listOf("openid", "profile", "email")
    }
}

class SsoCancelledException : RuntimeException("Sign-in cancelled")
