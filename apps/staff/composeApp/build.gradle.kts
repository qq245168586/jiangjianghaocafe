import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.kmp)
    alias(libs.plugins.android)
    alias(libs.plugins.compose)
    alias(libs.plugins.compiler)
    alias(libs.plugins.serialization)
}

apply(from = rootProject.file("gradle/staff-env.gradle.kts"))
val generateConfig = tasks.named("generateConfig")

kotlin {
    androidTarget { compilerOptions { jvmTarget.set(JvmTarget.JVM_17) } }
    jvm()
    val apple = listOf(iosArm64(), iosSimulatorArm64())
    apple.forEach { target ->
        target.binaries.framework { baseName = "CafeStaff"; isStatic = true }
    }
    sourceSets {
        commonMain {
            kotlin.srcDir(generateConfig)
            dependencies {
                implementation(compose.runtime)
                implementation(compose.foundation)
                implementation(compose.material3)
                implementation(compose.ui)
                implementation(compose.components.resources)
                implementation(libs.coroutines)
                implementation(libs.json)
                implementation(libs.ktor.core)
            }
        }
        commonTest.dependencies { implementation(kotlin("test")) }
        listOf("androidMain", "jvmMain").forEach {
            getByName(it).kotlin.srcDir("src/javaSecurity/kotlin")
        }
        androidMain.dependencies {
            implementation(libs.activity)
            // Android checks the actual hostname against its network security configuration.
            implementation(libs.ktor.android)
        }
        androidInstrumentedTest.dependencies {
            implementation("androidx.test:runner:1.6.2")
            implementation(kotlin("test-junit"))
        }
        val jvmTest by getting {
            dependencies {
                implementation(compose.desktop.currentOs)
                implementation("org.jetbrains.compose.ui:ui-test:${libs.versions.compose.get()}")
            }
        }
        val jvmMain by getting { dependencies { implementation(libs.ktor.cio) } }
        val appleMain = maybeCreate("iosMain").apply {
            dependsOn(commonMain.get())
            dependencies { implementation(libs.ktor.darwin) }
        }
        apple.forEach { getByName(it.name + "Main").dependsOn(appleMain) }
    }
}
android {
    buildFeatures.buildConfig = true
    namespace = "cn.yuroast.staff"
    compileSdk = 35
    defaultConfig {
        applicationId = "cn.yuroast.staff"
        minSdk = 24
        targetSdk = 35
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        versionCode = 1
        versionName = "0.1.0"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    packaging.resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
}

// JVM verification reads contracts and host entry files outside the JVM classpath.
tasks.withType<Test>().matching { it.name == "jvmTest" }.configureEach {
    inputs.files(rootProject.file("contracts.json"), rootProject.file("iosApp/Source/CafeStaffHost.swift"),
        rootProject.file("harmonyApp/entry/src/main/ets/pages/Index.ets"))
    inputs.files(file("src/androidMain/res/values/strings.xml"),
        rootProject.file("iosApp/Config/Info-Debug.plist"), rootProject.file("iosApp/Config/Info-Release.plist"),
        rootProject.file("harmonyApp/AppScope/resources/base/element/string.json"))
    inputs.files(fileTree("src") { include("**/*.kt") })
}
