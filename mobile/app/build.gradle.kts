import java.util.Properties

plugins {
    alias(libs.plugins.androidApplication)
    alias(libs.plugins.kotlinAndroid)
    alias(libs.plugins.kotlinCompose)
    alias(libs.plugins.kotlinSerialization)
    alias(libs.plugins.hilt)
    alias(libs.plugins.ksp)
    // Firebase stubbed out for local dev — re-enable when google-services.json is provisioned.
    // alias(libs.plugins.googleServices)
}

// Load local.properties for api.base.url overrides.
val localProperties = Properties().apply {
    val localFile = rootProject.file("local.properties")
    if (localFile.exists()) {
        localFile.inputStream().use { load(it) }
    }
}
// Default API URL points at the Android emulator's host loopback (10.0.2.2) over plain HTTP.
// This only works for debug builds — see src/debug/AndroidManifest.xml +
// res/xml/network_security_config_debug.xml which whitelist cleartext for 10.0.2.2 / localhost.
//
// RELEASE BUILDS MUST OVERRIDE THIS to an HTTPS URL via local.properties or CI secrets:
//   api.base.url=https://api.fleetops.example.com/
// The release manifest keeps android:usesCleartextTraffic="false" so any plain-HTTP URL
// will fail at runtime in production.
// LAN-IP auto-detect for debug builds. Uses ValueSource (config-cache safe).
//   1. api.base.url in local.properties (explicit override)
//   2. macOS LAN IP via `ipconfig getifaddr en0..en3`
//   3. First private-range IP from `ifconfig`
//   4. Fallback to 10.0.2.2 (emulator loopback)
abstract class LanIpValueSource : org.gradle.api.provider.ValueSource<String, org.gradle.api.provider.ValueSourceParameters.None> {
    override fun obtain(): String {
        for (iface in listOf("en0", "en1", "en2", "en3")) {
            try {
                val p = ProcessBuilder("ipconfig", "getifaddr", iface).redirectErrorStream(true).start()
                p.waitFor()
                val out = p.inputStream.bufferedReader().readText().trim()
                if (out.matches(Regex("^\\d+\\.\\d+\\.\\d+\\.\\d+$")) && !out.startsWith("127.")) {
                    return out
                }
            } catch (_: Throwable) { /* keep trying */ }
        }
        try {
            val p = ProcessBuilder("/sbin/ifconfig").redirectErrorStream(true).start()
            p.waitFor()
            val out = p.inputStream.bufferedReader().readText()
            val match = Regex("inet (192\\.168\\.\\d+\\.\\d+|10\\.\\d+\\.\\d+\\.\\d+|172\\.(?:1[6-9]|2\\d|3[01])\\.\\d+\\.\\d+)").find(out)
            if (match != null) return match.groupValues[1]
        } catch (_: Throwable) { /* fallthrough */ }
        return "10.0.2.2"
    }
}

val detectedLanIp: String = providers.of(LanIpValueSource::class.java) {}.get()

val apiBaseUrl: String = run {
    val explicit = localProperties.getProperty("api.base.url")
    if (!explicit.isNullOrBlank()) explicit else "http://$detectedLanIp:4010/"
}
println("[fleetops] api.base.url = $apiBaseUrl")

// Azure AD / MSAL config — all three MUST be set in local.properties (or CI secrets)
// before SSO can be used. The redirect URI MSAL builds for Android is:
//   msauth://com.goldbell.fleetops/<URL-encoded base64 signature hash>
// The signature hash is derived from your APK signing keystore — for debug builds
// run `./gradlew signingReport` and use the SHA1 of the debug key fed through
// the helper at https://learn.microsoft.com/azure/active-directory/develop/msal-android-shared-devices
// (or `keytool -exportcert ... | openssl sha1 -binary | openssl base64`). The same
// hash must be registered in the Azure AD app's "Authentication → Android" tab.
val msalClientId: String = localProperties.getProperty("msal.client.id") ?: ""
val msalTenantId: String = localProperties.getProperty("msal.tenant.id") ?: ""
val msalSignatureHash: String = localProperties.getProperty("msal.signature.hash") ?: ""

android {
    namespace = "com.goldbell.fleetops"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.goldbell.fleetops"
        minSdk = 21
        targetSdk = 34
        versionCode = 1
        versionName = "0.1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables { useSupportLibrary = true }

        buildConfigField("String", "API_BASE_URL", "\"$apiBaseUrl\"")
        buildConfigField("String", "MSAL_CLIENT_ID", "\"$msalClientId\"")
        buildConfigField("String", "MSAL_TENANT_ID", "\"$msalTenantId\"")
        buildConfigField("String", "MSAL_SIGNATURE_HASH", "\"$msalSignatureHash\"")

        // Manifest placeholders consumed by the MSAL BrowserTabActivity intent-filter
        // declared in AndroidManifest.xml. Placeholders fall back to empty so the
        // app still builds when SSO is not configured — MSAL will simply fail at
        // runtime when the user taps the SSO button.
        manifestPlaceholders["msalRedirectScheme"] = "msauth"
        manifestPlaceholders["msalRedirectHost"] = applicationId ?: "com.goldbell.fleetops"
        manifestPlaceholders["msalSignatureHash"] = msalSignatureHash
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    // Compose BOM
    implementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(platform(libs.androidx.compose.bom))

    // Compose + lifecycle + navigation
    implementation(libs.bundles.compose)
    debugImplementation(libs.androidx.compose.ui.tooling)

    // DI
    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)
    implementation(libs.hilt.navigation.compose)
    implementation(libs.hilt.work)
    ksp(libs.hilt.work.compiler)

    // Networking
    implementation(libs.bundles.retrofit)

    // Coroutines
    implementation(libs.kotlinx.coroutines.core)
    implementation(libs.kotlinx.coroutines.android)

    // DataStore
    implementation(libs.androidx.datastore.preferences)

    // Room
    implementation(libs.bundles.room)
    ksp(libs.androidx.room.compiler)

    // WorkManager
    implementation(libs.androidx.work.runtime.ktx)

    // Firebase (BOM-managed versions) — stubbed out for local dev; FCM push disabled.
    // implementation(platform(libs.firebase.bom))
    // implementation(libs.bundles.firebase)

    // Images
    implementation(libs.coil.compose)

    // Azure AD / SSO
    // MSAL 4.x transitively brings io.opentelemetry:opentelemetry-bom whose
    // 'platform' variant is incompatible with the runtime classpath under
    // AGP 9.x — it's only used by MSAL's optional telemetry layer, so safe
    // to exclude. The display-mask transitive is satisfied by the Microsoft
    // Duo SDK maven repo declared in settings.gradle.kts.
    implementation(libs.msal) {
        exclude(group = "io.opentelemetry", module = "opentelemetry-bom")
    }
    implementation(libs.androidx.browser)
}

// ─────────────────────────────────────────────────────────────────────────────
// adb reverse — routes phone's localhost:4010 to dev machine's port 4010 over
// USB / wireless ADB. Lets api.base.url stay at http://127.0.0.1:4010/ even
// when the Mac's Wi-Fi IP changes. Runs automatically before installDebug.
// ─────────────────────────────────────────────────────────────────────────────
abstract class AdbReverseTask : org.gradle.api.DefaultTask() {
    @get:org.gradle.api.tasks.Input
    abstract val adbPath: org.gradle.api.provider.Property<String>

    @get:org.gradle.api.tasks.Input
    abstract val port: org.gradle.api.provider.Property<Int>

    @org.gradle.api.tasks.TaskAction
    fun run() {
        val adb = adbPath.get()
        val p = port.get()
        val devicesProc = ProcessBuilder(adb, "devices").redirectErrorStream(true).start()
        devicesProc.waitFor()
        val out = devicesProc.inputStream.bufferedReader().readText()
        val serials = out.lineSequence().drop(1).mapNotNull { line ->
            val parts = line.trim().split(Regex("\\s+"))
            if (parts.size >= 2 && parts[1] == "device") parts[0] else null
        }.toList()
        if (serials.isEmpty()) {
            logger.lifecycle("[adbReverse] No connected devices — skipping.")
            return
        }
        serials.forEach { serial ->
            val proc = ProcessBuilder(adb, "-s", serial, "reverse", "tcp:$p", "tcp:$p")
                .redirectErrorStream(true).start()
            val exit = proc.waitFor()
            val msg = proc.inputStream.bufferedReader().readText().trim()
            if (exit == 0) {
                logger.lifecycle("[adbReverse] $serial → tcp:$p")
            } else {
                logger.warn("[adbReverse] $serial reverse failed (exit $exit): $msg")
            }
        }
    }
}

tasks.register<AdbReverseTask>("adbReverse") {
    group = "fleetops"
    description = "Run `adb reverse tcp:4010 tcp:4010` for every connected device."
    adbPath.set(android.sdkDirectory.resolve("platform-tools/adb").absolutePath)
    port.set(4010)
}

afterEvaluate {
    tasks.matching { it.name == "installDebug" }.configureEach {
        dependsOn("adbReverse")
    }
}
