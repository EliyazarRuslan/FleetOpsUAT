# FleetOps Mobile

Android companion app for the FleetOps Command Center. Technicians use it to
receive work-order push notifications, run inspection checklists on-site, and
sync results back to the backend at `fleetops-command-center/`.

## Stack

- Kotlin 2.0 + Jetpack Compose (Material 3)
- Hilt DI
- Retrofit + OkHttp + kotlinx-serialization
- Room + DataStore for offline cache
- WorkManager for background sync
- Firebase Cloud Messaging for push

Application ID: `com.goldbell.fleetops` · minSdk 21 · targetSdk 34

## Open in Android Studio

1. Install Android Studio **Ladybug (2024.2) or newer**.
2. Open the `mobile/` directory as a standalone project (not the repo root).
3. On first open, let Studio prompt `gradle wrapper` — or run it manually:

   ```bash
   cd mobile
   gradle wrapper --gradle-version 8.10.2
   ```

4. Sync Gradle. First sync downloads AGP 8.7, Kotlin 2.0, and the Compose BOM.

## Firebase setup (required before running)

1. Create/choose a Firebase project in the [console](https://console.firebase.google.com/).
2. Add an Android app with package name `com.goldbell.fleetops`.
3. Download `google-services.json`.
4. Drop it at `mobile/app/google-services.json`. It is gitignored.
5. See `mobile/app/google-services.json.example` for the expected shape.

Without this file, the `com.google.gms.google-services` Gradle plugin will fail
at configuration time.

## Run on the emulator

1. Start the backend locally on port 4010 (`npm run dev` from the repo root).
2. In Android Studio, launch an emulator (API 24+ recommended).
3. Run the `app` configuration.
4. From the emulator, the host machine's `localhost:4010` is reachable at
   `http://10.0.2.2:4010/` — this is the scaffold default.

## Backend URL override

Do **not** hardcode backend URLs. Put local overrides in
`mobile/local.properties` (gitignored):

```properties
api.base.url=http://10.0.2.2:4010/
```

The value is injected into `BuildConfig.API_BASE_URL` at build time. If not
set, the build falls back to the emulator-friendly default above.

For staging / production, override at CI time or via signed build flavors
(added in a later iteration).

## Project layout

```
mobile/
├── app/
│   ├── build.gradle.kts
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── java/com/goldbell/fleetops/
│       │   ├── FleetOpsApp.kt        # Hilt @HiltAndroidApp
│       │   ├── MainActivity.kt       # @AndroidEntryPoint host activity
│       │   ├── ui/
│       │   │   ├── AppNavGraph.kt    # placeholder root composable
│       │   │   └── theme/            # Material3 theme (Color/Type/Theme)
│       │   ├── data/                 # (added by data agent)
│       │   ├── push/                 # FleetOpsFcmService (added by push agent)
│       │   └── sync/                 # (added by sync agent)
│       └── res/
│           ├── values/strings.xml, themes.xml
│           └── xml/backup_rules.xml, data_extraction_rules.xml
├── gradle/
│   ├── libs.versions.toml            # version catalog
│   └── wrapper/gradle-wrapper.properties
├── build.gradle.kts                  # top-level plugin declarations
├── settings.gradle.kts
├── gradle.properties
└── README.md                         # you are here
```

## Contributing

This module lives inside the FleetOps monorepo. Follow the project-level
coding and testing rules; mobile-specific conventions will grow alongside
feature work.
