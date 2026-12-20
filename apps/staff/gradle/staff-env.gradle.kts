import groovy.json.JsonSlurper
import groovy.json.JsonOutput

// Used by both Gradle roots. Only typed resource accessors are visible to application code.
val staffRoot = rootProject.projectDir.let { if (it.name == "ark") it.parentFile else it }
val messages = staffRoot.resolve("resources/zh-Hans.json")
val harmonyApp = staffRoot.resolve("harmonyApp/AppScope/app.json5").takeIf { rootProject.projectDir.name == "ark" }
val apiOrigin = providers.gradleProperty("cafeApi").orElse(providers.environmentVariable("CAFE_API_BASE_URL")).orElse("")
val sourceDir = layout.buildDirectory.dir("generated/cafe")
tasks.register("generateConfig") {
    inputs.property("origin", apiOrigin)
    inputs.file(messages)
    harmonyApp?.let { inputs.file(it) }
    outputs.dir(sourceDir)
    doLast {
        val origin = apiOrigin.get().trimEnd('/')
        val local = Regex("""http://(127\.0\.0\.1|localhost)(:\d{1,5})?""")
        val trusted = Regex("""https://[a-zA-Z0-9.-]+(:\d{1,5})?""")
        val allowed = Regex(trusted.pattern + "|" + local.pattern)
        require(origin.isEmpty() || allowed.matches(origin))
        val catalog = JsonSlurper().parseText(messages.readText()) as Map<*, *>
        val code = buildString {
            appendLine("package cafe")
            harmonyApp?.let {
                val scope = JsonSlurper().parseText(it.readText()) as Map<*, *>
                val version = (scope["app"] as Map<*, *>)["versionName"] as String
                require(version.matches(Regex("""[0-9]{1,8}(?:\.[0-9]{1,8}){0,2}""")))
                appendLine("internal const val HARMONY_VERSION = \"$version\"")
            }
            appendLine("internal const val API_ORIGIN = \"$origin\"")
            appendLine("internal val ALLOWED_ORIGIN = Regex(${JsonOutput.toJson(allowed.pattern)})")
            for ((group, entries) in catalog) {
                require(group in setOf("Copy", "RegistrationCopy"))
                appendLine("internal object $group {")
                for ((name, text) in entries as Map<*, *>) {
                    require(name is String && name.matches(Regex("[a-z][A-Za-z0-9_]*")))
                    require(text is String && text.isNotEmpty())
                    val literal = JsonOutput.toJson(text).replace("$", "\\$")
                    appendLine("    const val $name = $literal")
                }
                appendLine("}")
            }
        }
        sourceDir.get().file("BuildEnvironment.kt").asFile.apply {
            parentFile.mkdirs()
            writeText(code)
        }
    }
}
tasks.matching { it.name.contains("Release") }.configureEach {
    doFirst { require(apiOrigin.get().startsWith("https://")) { "Release requires an HTTPS api origin" } }
}
