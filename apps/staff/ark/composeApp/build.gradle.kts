import org.jetbrains.kotlin.gradle.plugin.mpp.NativeBuildType

plugins {
    alias(libs.plugins.kmp)
    alias(libs.plugins.compose)
    alias(libs.plugins.compiler)
    alias(libs.plugins.serialization)
}

apply(from = rootProject.file("../gradle/staff-env.gradle.kts"))
val generateConfig = tasks.named("generateConfig")

kotlin {
    val harmony = listOf(ohosArm64(), ohosX64())
    harmony.forEach { target ->
        target.binaries.sharedLib {
            baseName = "kn"
            if (buildType == NativeBuildType.RELEASE) optimized = false
            export(libs.ark.export)
            linkerOpts("-lz")
        }
    }
    sourceSets {
        commonMain {
            kotlin.srcDir(rootProject.file("../composeApp/src/commonMain/kotlin"))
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
        val arkMain = maybeCreate("ohosMain").apply {
            kotlin.srcDir(rootProject.file("../composeApp/src/ohosMain/kotlin"))
            dependsOn(commonMain.get())
            dependencies {
                api(libs.ark.export)
                implementation(libs.ktor.curl)
            }
        }
        harmony.forEach { getByName(it.name + "Main").dependsOn(arkMain) }
    }
}
for (type in listOf("Debug","Release")) {
    tasks.register<Copy>("publish${type}BinariesToHarmonyApp") {
        into(rootProject.file("../harmonyApp/entry"))
        mapOf("Arm64" to "arm64-v8a", "X64" to "x86_64").forEach { (target,abi) ->
            dependsOn("link${type}SharedOhos$target")
            val bin = layout.buildDirectory.dir("bin/ohos$target/${type.lowercase()}Shared")
            from(bin) { include("libkn_api.h"); into("src/main/cpp/include/$abi") }
            from(bin) { include("libkn.so"); into("libs/$abi") }
        }
    }
}
