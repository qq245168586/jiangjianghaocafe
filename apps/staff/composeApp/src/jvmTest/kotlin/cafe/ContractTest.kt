package cafe

import java.io.File
import kotlinx.serialization.json.*
import kotlin.test.*

class ContractTest {
    private val staff = File("..")
    private val common = staff.resolve("composeApp/src/commonMain/kotlin/cafe")
    private val contracts get() = Json.parseToJsonElement(staff.resolve("contracts.json").readText())
        .jsonArray.map { it.jsonObject }

    private fun JsonObject.text(field: String) = getValue(field).jsonPrimitive.content
    private fun JsonObject.list(field: String) = getValue(field).jsonArray.map { it.jsonPrimitive.content }
    private val signature = Regex("""@Composable\s+(?:(?:internal|private|public)\s+)?fun\s+(\w+)\s*\(([^{}]*)\)\s*\{""")
    private val spaces = Regex("""\s+""")

    @Test fun declaredInputsAndCallbacksMatchComponentSignatures() {
        val components = contracts.filter { it.text("kind") == "composable" }
        val inventory = common.walkTopDown().filter { it.extension == "kt" }.flatMap { file ->
            signature.findAll(file.readText()).map { match ->
                val id = "staff." + match.groupValues[1]
                val input = match.groupValues[2].replace(spaces, " ").trim().trimEnd(',')
                val contract = components.single { it.text("id") == id }
                assertEquals(file.relativeTo(staff).invariantSeparatorsPath, contract.text("source"), id)
                assertEquals(contract.text("signature"), input, id)
                id
            }
        }.toList()
        assertEquals(components.map { it.text("id") }.sorted(), inventory.sorted())
        assertTrue(inventory.isNotEmpty())
    }

    @Test fun everyInteractionMapsToRealTestMethods() {
        val ids = mutableSetOf<String>()
        val cases = mutableSetOf<String>()
        for (contract in contracts) {
            val id = contract.text("id")
            assertTrue(ids.add(id), id)
            assertTrue(staff.resolve(contract.text("source")).isFile, id)
            for (name in listOf("inputs", "outputs", "cases")) {
                val entries = contract.list(name)
                assertTrue(entries.isNotEmpty() && entries.none { it.isBlank() }, "$id.$name")
            }
            cases.addAll(contract.list("cases"))
        }
        val tests = listOf(ComposeTest::class.java, FlowTest::class.java, WorkspaceTest::class.java,
            PrivacyTest::class.java, ExtendedProtectionTest::class.java, LocalServiceTest::class.java,
            ContractTest::class.java, DomainTest::class.java, AlignmentTest::class.java,
            CatalogTest::class.java, CatalogOptionsTest::class.java, NotificationBridgeTest::class.java,
            DeviceSessionTest::class.java)
        val known = tests.flatMap { type -> type.declaredMethods
            .filter { it.isAnnotationPresent(org.junit.Test::class.java) }
            .map { type.simpleName + "." + it.name }
        }
        assertEquals(known.toSet(), cases)
    }

    @Test fun platformHostsExposeOnlySharedScreen() {
        assertTrue(Copy.company.contains(Copy.brand))
        for (resource in listOf(
            "composeApp/src/androidMain/res/values/strings.xml",
            "iosApp/Config/Info-Debug.plist",
            "iosApp/Config/Info-Release.plist",
            "harmonyApp/AppScope/resources/base/element/string.json"
        )) assertTrue(staff.resolve(resource).readText().contains(Copy.brand), resource)
        val android = staff.resolve("composeApp/src/androidMain/kotlin/cafe/MainActivity.kt").readText()
        val ios = staff.resolve("composeApp/src/iosMain/kotlin/cafe/MainViewController.kt").readText()
        val harmony = staff.resolve("composeApp/src/ohosMain/kotlin/cafe/ArkController.kt").readText()
        assertTrue(android.contains("setContent { App() }"))
        assertTrue(ios.contains("ComposeUIViewController { App() }"))
        assertTrue(ios.contains("ComposeUIViewController { StaffSession(origin) }"))
        assertTrue(ios.contains("if (!kotlin.native.Platform.isDebugBinary) return MainViewController()"))
        val swift = staff.resolve("iosApp/Source/CafeStaffHost.swift").readText()
        assertTrue(swift.contains("MainViewControllerKt.MainViewController(origin: origin)"))
        assertTrue(harmony.contains("ComposeArkUIViewController(env) { App() }"))
        assertTrue(swift.contains("MainViewControllerKt.MainViewController()"))
        assertTrue(staff.resolve("harmonyApp/entry/src/main/ets/pages/Index.ets").readText().contains("host.createScreen()"))
    }
}
