pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // MSAL transitively pulls com.microsoft.device.display:display-mask, hosted
        // on Microsoft's Surface Duo SDK feed — not Maven Central / Google.
        maven {
            url = uri(
                "https://pkgs.dev.azure.com/MicrosoftDeviceSDK/DuoSDK-Public/_packaging/Duo-SDK-Feed/maven/v1",
            )
            content {
                includeGroup("com.microsoft.device.display")
            }
        }
    }
}

rootProject.name = "FleetOps Mobile"
include(":app")
