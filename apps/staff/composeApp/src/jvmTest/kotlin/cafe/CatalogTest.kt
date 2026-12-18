package cafe

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.*
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import org.junit.Assume.assumeTrue
import kotlin.test.*

class CatalogTest {
    @OptIn(ExperimentalTestApi::class)
    @Test fun catalogControlsAndInvalidFormByRole() = runComposeUiTest {
        val repo = Sandbox()
        val transport = newTransport()
        val scope = CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
        try {
            var writes = 0
            val http = ManagementHttp("", transport, Json, { true }) { _, _, _ ->
                writes++
                error("Unexpected request for invalid form")
            }
            val store = object : StaffRepository by repo {
                override val management: ManagementApi = ManagementClient(http, Role.ADMIN)
            }
            val state = WorkspaceController(store, scope)
            val sku = Product("id", "Green", "Brazil", "Dark", "Cocoa", 250, 8808L, 5,
                threshold = 2, specCode = "A-250", specVersion = 7)
            val bean = Bean("Green", "Brazil", "SOE", "Dark", "Cocoa", "gold", 1)
            val row = BeanDetail("bean", bean, true, listOf(sku))
            repo.data = repo.data.copy(catalog = listOf(row))
            state.login(repo.seller.id, "valid")
            setContent {
                MaterialTheme {
                    state.user?.let { user ->
                        Column {
                            NewBeanAction(state) { error("Unexpected create") }
                            BeanScreen(state, user, row)
                        }
                    }
                }
            }
            onNodeWithText(bean.name).assertExists()
            for (action in listOf(Copy.newBean, Copy.editBean, Copy.addSpec, Copy.editSpec, Copy.adjust, Copy.hide)) {
                onNodeWithText(action).assertDoesNotExist()
            }
            runOnIdle {
                state.signOut()
                state.login(repo.owner.id, "valid")
            }
            fun tap(label: String) {
                onNodeWithText(label).performClick()
                waitForIdle()
            }
            fun field(label: String) = onNode(hasSetTextAction() and hasText(label))
            tap(Copy.newBean)
            tap(Copy.beanDraft)
            onNodeWithText(Copy.beanRequired).assertExists()
            tap(Copy.catalogClose)
            tap(Copy.editBean)
            field(Copy.beanName).assert(hasText(bean.name))
            tap(Copy.catalogClose)
            tap(Copy.editSpec)
            field(Copy.specPrice).assert(hasText("88.08"))
            field(Copy.specAlert).assert(hasText("2"))
            tap(Copy.catalogClose)
            tap(Copy.addSpec)
            field(Copy.specCode).performTextReplacement("a-250")
            field(Copy.specWeight).performTextReplacement("250")
            field(Copy.specPrice).performTextReplacement("80.001")
            tap(Copy.specSave)
            onNodeWithText(Copy.specPriceHint).assertExists()
            field(Copy.specPrice).performTextReplacement("80.01")
            tap(Copy.specSave)
            onNodeWithText(Copy.specCodeTaken).assertExists()
            tap(Copy.catalogClose)
            assertEquals(0, writes)
        } finally {
            scope.cancel()
            transport.close()
        }
    }

    @Test fun exactPricesAndValidatedSkuCodes() {
        assertEquals(1L, catalogFen("0.01"))
        assertEquals(1670L, catalogFen("16.7"))
        assertEquals(115L, catalogFen("1.15"))
        assertEquals(10_000_000L, catalogFen("100000"))
        for (text in listOf("0", "0.001", "100000.01", "1.2.3", "9.", "-1", "2e4", " 8", "9".repeat(100))) {
            assertNull(catalogFen(text), text)
        }
        val fields = CatalogFields("A-250", "250", "88.08", "2")
        assertEquals(CatalogSpec("A-250", 250, 8808L, 2, 0), fields.spec(0))
        val draft = Bean("Coffee", "Brazil", "SOE", "Dark", "Cocoa", "image", 0)
        assertFalse(Json.encodeToString(draft).contains("version"))
        assertFalse(Json.encodeToString(fields.spec(0)).contains("version"))
        assertTrue(Json.encodeToString(fields.spec(3)).contains("version"))
        for (bad in listOf(fields.copy(code = "../bad"), fields.copy(code = "A".repeat(65)),
            fields.copy(weight = "0"), fields.copy(weight = "1000001"), fields.copy(threshold = "-1"),
            fields.copy(threshold = "1000001"), fields.copy(price = "7.001"))) {
            assertNull(bad.spec(0))
        }
        val previous = Product("id", "Sample", "Brazil", "Dark", "Vanilla", 250, 8808, 9,
            threshold = 2, specCode = "A-250", specVersion = 7)
        val catalog = listOf(previous)
        assertTrue(fields.copy(code = "a-250").taken(catalog, null))
        assertTrue(fields.copy(code = "ID").taken(catalog, null))
        assertFalse(fields.taken(catalog, previous))
        assertEquals(fields, CatalogFields.forProduct(previous))
        assertEquals(7, fields.spec(previous.specVersion)?.version)
    }

    @Test fun optionalBatchDateAndStockMetadata() {
        assertTrue(validRoastDate("2024-02-29", "2024-03-01"))
        assertTrue(validRoastDate("", "2024-03-01"))
        for (invalid in listOf("2023-02-29", "2024-04-31", "2024-2-1", "2024-12-01", "abc")) {
            assertFalse(validRoastDate(invalid, "2024-03-01"), invalid)
        }
        val bare = Json.encodeToString(InventoryChange(1, "restock", 1))
        assertFalse(bare.contains("batch"))
        assertFalse(bare.contains("roastDate"))
        val tagged = InventoryChange(1, "restock", 1, "LOT-2024", "2024-02-29")
        assertEquals(tagged, Json.decodeFromString<InventoryChange>(Json.encodeToString(tagged)))
        assertFalse(tagged.toString().contains("LOT-2024"))

        val repo = Sandbox()
        val scope = CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
        try {
            val state = WorkspaceController(repo, scope)
            val sku = Product("p", "Green", "Brazil", "Dark", "Cocoa", 250, 6300, 5)
            val bean = Bean("Green", "Brazil", "SOE", "Dark", "Cocoa", "gold", 1)
            repo.data = repo.data.copy(catalog = listOf(BeanDetail("bean", bean, true, listOf(sku))))
            state.login(repo.owner.id, "valid")
            state.openStock(sku)
            state.adjustStock(sku, 1, "restock", "LOT", "2024-02-30")
            state.adjustStock(sku, 1, "restock", "X".repeat(CatalogLimits.Batch + 1))
            assertTrue(repo.stockKeys.isEmpty())
            repo.failNextWrite = true
            state.adjustStock(sku, 1, "restock", " LOT-1 ", "2024-02-29")
            repo.failNextWrite = true
            state.adjustStock(sku, 1, "restock", "LOT-1", "2024-02-29")
            assertEquals(2, repo.stockKeys.size)
            assertEquals(repo.stockKeys.first(), repo.stockKeys.last())
            state.adjustStock(sku, 1, "restock", "LOT-2", "2024-02-29")
            assertNotEquals(repo.stockKeys.first(), repo.stockKeys.last())
            assertEquals(1, repo.stockWrites)
        } finally {
            scope.cancel()
        }
    }

    @Test fun draftSpecVisibilityAndConcurrentEditOnGo() {
        val origin = System.getenv("CAFE_TEST_API") ?: ""
        assumeTrue(origin.matches(Regex("""http://127\.0\.0\.1:\d+""")))
        runBlocking {
            val transport = newTransport()
            try {
                val owner = StaffApi(origin, transport)
                val seller = StaffApi(origin, transport)
                owner.login("admin", System.getenv("CAFE_ADMIN_PASSWORD"))
                seller.login("sales", System.getenv("CAFE_SALES_PASSWORD"))
                val manager = requireNotNull(owner.management)
                val code = "SPEC-" + UUID.randomUUID()
                val sales = requireNotNull(seller.management)
                val image = java.util.Base64.getDecoder().decode(
                    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4ssoPAASCAe0LkviQAAAAAElFTkSuQmCC")
                assertEquals(Errors.Forbidden, assertFailsWith<ApiException> { sales.uploadProduct(image) }.code)
                val license = sales.uploadLicense(image)
                assertTrue(license.isNotBlank())
                // This exact image is the Go service's registered OCR fixture.
                assertEquals("91330106MA0YU0003T", sales.recognize(license).creditCode)
                val ref = manager.uploadProduct(image)
                assertContentEquals(image, manager.productImage(ref))
                val bean = Bean("Test bean", "Test origin", "SOE", "Light", "Lime", ref, 0)
                assertEquals(Errors.Forbidden, assertFailsWith<ApiException> { sales.saveBean(null, bean) }.code)
                val draft = manager.saveBean(null, bean)
                assertFalse(draft.visible)
                assertFalse(seller.load().catalog.any { it.id == draft.id })
                assertEquals(Errors.Missing, assertFailsWith<ApiException> { sales.productImage(ref) }.code)
                val updated = manager.saveBean(draft.id, draft.bean.copy(flavor = "Grape"))
                assertEquals("Grape", updated.bean.flavor)
                val spec = CatalogSpec(code, 250, 7095, 9, 0)
                assertEquals(Errors.Forbidden, assertFailsWith<ApiException> {
                    sales.saveSku(draft.id, code, spec)
                }.code)
                manager.saveSku(draft.id, code, spec)
                assertEquals(Errors.Conflict, assertFailsWith<ApiException> {
                    manager.saveSku(draft.id, code, spec.copy(priceFen = 1))
                }.code)
                val initial = owner.load().catalog.single { it.id == draft.id }.skus.single()
                assertEquals(spec.priceFen, initial.priceFen)
                assertEquals(9, initial.threshold)
                assertEquals(1, initial.specVersion)
                val change = spec.copy(version = initial.specVersion, priceFen = 8001)
                manager.saveSku(draft.id, code, change)
                assertEquals(Errors.Conflict, assertFailsWith<ApiException> {
                    manager.saveSku(draft.id, code, change)
                }.code)
                val edited = owner.load().catalog.single { it.id == draft.id }
                assertEquals(8001L, edited.skus.single().priceFen)
                assertEquals(9, edited.skus.single().threshold)
                assertEquals(2, edited.skus.single().specVersion)
                val adjustment = InventoryChange(5, "receive", owner.ledger(code).version, "LOT-10", "2024-02-29")
                owner.adjustStock(code, adjustment, code)
                owner.adjustStock(code, adjustment, code)
                assertEquals(5, owner.ledger(code).movements.single().quantityDelta)
                owner.publish(draft.id, Publish(true, edited.bean.version))
                val visible = seller.load().catalog.single { it.id == draft.id }
                assertContentEquals(image, sales.productImage(visible.bean.mainImage))
                assertEquals(0, visible.skus.single().specVersion)
                assertNull(visible.skus.single().specCode)
                owner.publish(draft.id, Publish(false, visible.bean.version))
                assertFalse(seller.load().catalog.any { it.id == draft.id })
                assertEquals(Errors.Missing, assertFailsWith<ApiException> { sales.productImage(ref) }.code)
                owner.signOut()
                seller.signOut()
            } finally {
                transport.close()
            }
        }
    }
}
