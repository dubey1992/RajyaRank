import java.util.Properties

plugins {
    id("com.android.application")
    id("com.google.gms.google-services")
    id("com.google.firebase.crashlytics")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Real release signing key — deliberately stored OUTSIDE this repo (see
// C:\Users\abhis\RajyaRank-release-keys\README.txt for why: a leaked signing
// key lets anyone publish a malicious "update" Play Store would accept as
// genuine, and losing it means the app can never be updated on Play Store
// again under the same listing). The path is overridable via
// RAJYARANK_KEYSTORE_PROPERTIES for CI, so a build machine without the file
// at the default path can still be pointed at one. Without it, debug builds
// work as usual and a release build stops (see the check at the end).
val keystorePropsPath = System.getenv("RAJYARANK_KEYSTORE_PROPERTIES")
    ?: """C:\Users\abhis\RajyaRank-release-keys\key.properties"""
val keystoreProps = Properties()
val keystorePropsFile = file(keystorePropsPath)
val hasReleaseSigning = keystorePropsFile.exists()
if (hasReleaseSigning) {
    keystorePropsFile.inputStream().use { keystoreProps.load(it) }
}

android {
    namespace = "com.rajyarank.rajyarank_student"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "com.rajyarank.rajyarank_student"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = if (hasReleaseSigning) signingConfigs.getByName("release") else null
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
}

// The release runs on real phones, 32-bit and 64-bit. Emulators use x86_64, so
// leave its files out of the release to keep the download small. An APK with
// only part of a phone type's files installs and then crashes on opening, so
// build with a plain `flutter build apk --release` (no --target-platform) and
// run scripts/check-apk.sh on the result. Debug builds keep every type.
androidComponents {
    onVariants(selector().withBuildType("release")) { variant ->
        variant.packaging.jniLibs.excludes.add("lib/x86_64/**")
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

// A release signed with the debug key could never update the real app, and
// anyone can make that key. Stop instead of building one.
gradle.taskGraph.whenReady {
    val release = allTasks.any { it.project == project && it.name in setOf("assembleRelease", "bundleRelease", "packageRelease") }
    if (release && !hasReleaseSigning) {
        throw GradleException(
            "No release signing key: $keystorePropsPath does not exist. Put key.properties there, " +
                "or set RAJYARANK_KEYSTORE_PROPERTIES to its path. Use a debug build for testing.",
        )
    }
}
