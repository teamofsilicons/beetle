import groovy.json.JsonSlurper
import java.security.MessageDigest
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Everything secret lives in ../secrets (gitignored), never in tracked files:
//   secrets/signing.json        { "keystore": "beetle-release.p12", "alias", "store_password", "key_password" }
//   secrets/firebase.properties project_id, application_id, api_key, sender_id (the public client config)
// Without firebase.properties the app builds with push off; without signing.json the release is unsigned.
val secretsDir = File(rootDir, "secrets")

data class ReleaseKey(val store: File, val alias: String, val storePassword: String, val keyPassword: String)

val releaseKey: ReleaseKey? = run {
    val descriptor = File(secretsDir, "signing.json")
    if (!descriptor.isFile) return@run null
    val fields = JsonSlurper().parse(descriptor) as Map<*, *>
    val store = File(secretsDir, fields["keystore"] as String)
    if (!store.isFile) return@run null
    ReleaseKey(store, fields["alias"] as String, fields["store_password"] as String, fields["key_password"] as String)
}

// -Pbeetle.firebase=<file> gives a debug build other settings (a stand-in's, to try a push without Google).
val firebase = Properties().apply {
    ((project.findProperty("beetle.firebase") as String?)?.let { File(it) } ?: File(secretsDir, "firebase.properties")).takeIf { it.isFile }?.inputStream()?.use { load(it) }
}
fun fb(key: String) = "\"${firebase.getProperty(key, "").replace("\"", "")}\""
// The .debug builds (debug, minidev) are their own app in Firebase when debug_application_id is set.
fun fbDebugApp() = fb(if (firebase.getProperty("debug_application_id").isNullOrBlank()) "application_id" else "debug_application_id")

// The Beetle a debug build talks to: -Pbeetle.url=http://10.0.2.2:4760 for a dev server on this
// Mac, seen from the emulator. Release builds always talk to the live Beetle.
val liveUrl = "https://beetle.teamofsilicons.com"
val debugUrl = (project.findProperty("beetle.url") as String?) ?: liveUrl

android {
    namespace = "com.teamofsilicons.beetle"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.teamofsilicons.beetle"
        minSdk = 26
        targetSdk = 36
        versionCode = 24
        versionName = "1.15.0"
        // Tries the message box on a real Android, with no test library (src/androidTest).
        testInstrumentationRunner = "com.teamofsilicons.beetle.BoxCheck"
        buildConfigField("String", "FCM_PROJECT_ID", fb("project_id"))
        buildConfigField("String", "FCM_APPLICATION_ID", fb("application_id"))
        buildConfigField("String", "FCM_API_KEY", fb("api_key"))
        buildConfigField("String", "FCM_SENDER_ID", fb("sender_id"))
        ndk {
            // Phones. The debug build adds x86_64 for emulators on Intel machines.
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    signingConfigs {
        if (releaseKey != null) {
            create("release") {
                storeFile = releaseKey.store
                storeType = "pkcs12"
                storePassword = releaseKey.storePassword
                keyAlias = releaseKey.alias
                keyPassword = releaseKey.keyPassword
            }
        }
    }

    buildTypes {
        debug {
            buildConfigField("String", "BASE_URL", "\"$debugUrl\"")
            buildConfigField("String", "FCM_APPLICATION_ID", fbDebugApp())
            applicationIdSuffix = ".debug"
            resValue("string", "app_name", "Beetle dev")
            ndk { abiFilters += "x86_64" }
        }
        release {
            buildConfigField("String", "BASE_URL", "\"$liveUrl\"")
            resValue("string", "app_name", "Beetle")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (releaseKey != null) {
                signingConfig = signingConfigs.getByName("release")
            } else {
                logger.warn("Beetle: no secrets/signing.json; the release APK will be unsigned.")
            }
        }
        // The release build's shrinking (R8) with the debug build's name, key and Beetle, so the minified
        // code can be tried against a local Beetle before a release: ./gradlew :app:assembleMinidev -Pbeetle.url=…
        // It installs over the debug build and keeps its sign-in.
        create("minidev") {
            initWith(getByName("release"))
            buildConfigField("String", "BASE_URL", "\"$debugUrl\"")
            buildConfigField("String", "FCM_APPLICATION_ID", fbDebugApp())
            applicationIdSuffix = ".debug"
            resValue("string", "app_name", "Beetle dev")
            signingConfig = signingConfigs.getByName("debug")
            matchingFallbacks += listOf("release")
            ndk { abiFilters += "x86_64" }
        }
    }
    // It reaches a local Beetle over plain http, as the debug build does.
    sourceSets.getByName("minidev").res.srcDirs("src/debug/res")

    // What finds emoji, here and on the web; what made it stays out of the app.
    sourceSets.getByName("main").assets.srcDirs("../../../web/vendor/emoji")
    androidResources.ignoreAssetsPatterns += listOf("!build.py", "!words.txt")

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
        resValues = true
    }

    // What is laid out in a test has the app's own type and colours (FloatingWindowsTest).
    testOptions { unitTests.isIncludeAndroidResources = true }

    packaging {
        resources.excludes += listOf("META-INF/*.version", "META-INF/LICENSE*", "META-INF/NOTICE*", "DebugProbesKt.bin")
    }
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.compose.ui.tooling.preview)
    debugImplementation(libs.compose.ui.tooling)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.fragment)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.lifecycle.service)
    implementation(libs.androidx.work)
    implementation(libs.androidx.glance)
    implementation(libs.androidx.splashscreen)
    implementation(libs.androidx.telecom)
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.messaging)
    implementation(libs.play.location)
    implementation(libs.livekit.android)
    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.coroutines.play.services)
    implementation(libs.coil.compose)
    implementation(libs.coil.network.okhttp)
    implementation(libs.coil.gif)
    implementation(libs.coil.svg)
    testImplementation(libs.junit)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test)
    testImplementation(libs.robolectric)
}

// Stage the signed APK first, then announce that exact build to existing installations.
tasks.register("stageRelease") {
    dependsOn("assembleRelease")
    val output = layout.buildDirectory.dir("outputs/apk/release")
    val copies = listOf(rootDir.resolve("release"), rootDir.resolve("../../web/android"))
    doLast {
        val dir = output.get().asFile
        val apk = dir.resolve("app-release.apk")
        check(apk.isFile) { "No signed release APK" }
        val metadata = JsonSlurper().parse(dir.resolve("output-metadata.json")) as Map<*, *>
        val build = (metadata["elements"] as List<*>).single() as Map<*, *>
        check(build["outputFile"] == apk.name)
        // With the file's own sum, so the app can tell a whole download from a broken one (update/Updater.kt).
        val sum = MessageDigest.getInstance("SHA-256").digest(apk.readBytes()).joinToString("") { b -> "%02x".format(b) }
        val version = groovy.json.JsonOutput.toJson(build.filterKeys { it == "versionCode" || it == "versionName" } + mapOf("sha256" to sum))
        for (dest in copies) {
            dest.mkdirs()
            apk.copyTo(dest.resolve("Beetle.apk"), overwrite = true)
            dest.resolve("version.json").writeText(version + "\n")
        }
    }
}
