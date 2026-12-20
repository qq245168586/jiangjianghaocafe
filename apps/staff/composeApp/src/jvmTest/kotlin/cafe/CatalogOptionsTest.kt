package cafe

import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.*
import androidx.compose.ui.semantics.SemanticsActions
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import org.junit.Assume.assumeTrue
import kotlin.test.*

class CatalogOptionsTest {
    private val cup = CatalogAttribute("Color", "Blue")
    private val spec = CatalogFields("CUP", "", "12.34", specName = "Set")
    private val product = Product("CUP", "Cup", "", "", "", 0, 1234, 0, specName = "Set", unlimited = true)
    private val bean = Bean("Cup", "", "Tools", "", "", "", categoryId = "gear",
        description = "Porcelain", attributes = listOf(cup), tags = listOf("New"))

    private val coffee = Json { ignoreUnknownKeys = true }.decodeFromString<ProductCategory>(
            """{"id":"coffee","name":"Coffee","version":2,
                "attributeNames":["${Copy.beanRoast}","${Copy.beanFlavor}"],
                "attributeOptions":[{"name":"${Copy.beanRoast}","values":["Medium","Dark"]},
                    {"name":"${Copy.beanFlavor}","values":["Nut","Fruit"],"multiple":true}]}"""
    )

    @OptIn(ExperimentalTestApi::class)
    @Test fun categoryChoicesAppearImmediatelyAndKeepFreeText() = runComposeUiTest {
        val draft = Bean("Beans", "", "SOE", "Light", "Cream", "", 2)
        val fields = mutableStateOf(draft.editableAttributes())
        setContent {
            MaterialTheme { Column { ProductAttributes(coffee, fields.value, false) { fields.value = it } } }
        }
        fun tap(label: String) {
            onNode(hasText(label) and isSelectable()).performSemanticsAction(SemanticsActions.OnClick)
            waitForIdle()
        }
        fun saved() = draft.withOptions(coffee, fields.value, emptyList())
        onNodeWithText("Medium").assertExists()
        onNodeWithText("Fruit").assertExists()
        assertEquals("Light", saved().roast)
        assertEquals("Cream", saved().flavor)
        tap("Medium")
        assertEquals("Medium", saved().roast)
        tap("Dark")
        assertEquals("Dark", saved().roast)
        tap("Nut")
        tap("Fruit")
        assertEquals("Cream、Nut、Fruit", saved().flavor)
        tap("Nut")
        assertEquals("Cream、Fruit", saved().flavor)
        tap("Dark")
        assertEquals("", saved().roast)
        assertEquals(listOf(CatalogAttribute(Copy.beanFlavor, "Cream、Fruit")), saved().attributes)
        assertEquals("SOE", saved().category)
    }

    @OptIn(ExperimentalTestApi::class)
    @Test fun productFiltersCombineValuesWithTextAndResetForAnotherCategory() = runComposeUiTest {
        val repo = Sandbox()
        val transport = newTransport()
        val scope = CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
        val gear = ProductCategory("gear", "Gear", 1, attributeNames = listOf(cup.name))
        val first = Bean("First", "", "SOE", "Medium", "Fruit、Nut", "", 2)
        val second = Bean("Second", "", "SOE", "Dark", "Smoky", "", 2)
        repo.data = repo.data.copy(catalog = listOf(first, second, bean).map {
            BeanDetail(it.name, it, true, emptyList())
        })
        try {
            val http = ManagementHttp("", transport, Json, { true }) { _, _, _ -> error("Unexpected network call") }
            val store = object : StaffRepository by repo {
                override val management = object : ManagementApi by ManagementClient(http, Role.ADMIN) {
                    override suspend fun categories() = listOf(coffee, gear)
                }
            }
            val state = WorkspaceController(store, scope)
            fun login(id: String) {
                state.login(id, "valid")
                state.section = Section.Catalog
            }
            login(repo.owner.id)
            setContent { ManagementScreen(state, true) }
            fun tap(label: String) {
                val filter = if (label in listOf(coffee.name, gear.name)) hasText(label)
                    else hasText(label) and isSelectable()
                onNode(filter).performSemanticsAction(SemanticsActions.OnClick)
                waitForIdle()
            }
            tap(coffee.name)
            tap("Medium")
            onNodeWithText(first.name).assertExists()
            onNodeWithText(second.name).assertDoesNotExist()
            tap("Dark")
            onNodeWithText(second.name).assertExists()
            tap("Nut")
            onNodeWithText(second.name).assertDoesNotExist()
            val lookup = onNode(hasSetTextAction() and hasText(Copy.productQuery))
            lookup.performTextReplacement(second.name)
            onNodeWithText(Copy.empty).assertExists()
            lookup.performTextClearance()
            onNodeWithTag(CatalogTags.FilterToggle).performClick()
            onNodeWithText("Smoky").assertDoesNotExist()
            onNodeWithText(first.name).assertExists()
            onNodeWithTag(CatalogTags.FilterClear).performClick()
            onNodeWithText(second.name).assertExists()
            onNodeWithTag(CatalogTags.FilterToggle).performClick()
            tap("Smoky")
            onNodeWithText(first.name).assertDoesNotExist()
            tap(gear.name)
            onNodeWithText(bean.name).assertExists()
            onNodeWithText("Smoky").assertDoesNotExist()
            tap(coffee.name)
            onNodeWithText(first.name).assertExists()
            runOnIdle { state.signOut(); login(repo.seller.id) }
            tap(coffee.name)
            tap("Dark")
            onNodeWithText(second.name).assertExists()
            onNodeWithText(first.name).assertDoesNotExist()
            onNodeWithText(Copy.newBean).assertDoesNotExist()
        } finally {
            scope.cancel()
            transport.close()
        }
    }

    @Test fun categoryOptionValidationAndExplicitRemoval() {
        val option = AttributeOption(cup.name, listOf("Black", cup.value))
        fun form(vararg groups: AttributeOption) =
            categoryInput("Cups", "", listOf(cup.name), emptyList(), 2, groups.toList())
        assertEquals(listOf(option), form(option)?.attributeOptions)
        assertTrue(Json.encodeToString(form()!!).contains("\"attributeOptions\":[]"))
        assertFalse(Json.encodeToString(CategoryInput("Cups", "", listOf(cup.name), emptyList())).contains("attributeOptions"))
        assertNull(form(option, option.copy(name = cup.name.lowercase())))
        assertNull(form(option.copy(name = "Unknown")))
        assertNotNull(form(option.copy(values = List(10) { it.toString() })))
        assertNull(form(option.copy(values = List(11) { it.toString() })))
        assertNotNull(form(option.copy(values = listOf("a".repeat(32)))))
        assertNull(form(option.copy(values = listOf("a".repeat(33)))))
        assertNull(form(option.copy(values = listOf("Black", "black"))))
        assertNull(form(option.copy(values = listOf("Light\nDark"))))
        assertNull(form(option.copy(values = listOf("x、y"), multiple = true)))
        assertNotNull(form(option.copy(values = listOf("x、y"))))
    }

    @Test fun filtersFoldLegacyCoffeeAndKeepOriginalValues() {
        val medium = "M" + Copy.roastShortSuffix
        val dark = "D" + Copy.roastShortSuffix
        val light = "L" + Copy.roastShortSuffix
        val category = coffee.copy(attributeOptions = listOf(
            AttributeOption(Copy.beanRoast, listOf(medium, dark, light)),
            AttributeOption(Copy.beanFlavor, listOf("Floral"), multiple = true),
        ))
        val legacy = Bean("Roast", "Brazil", "SOE", "M" + Copy.roastLongSuffix, "Floral、Fruity", "", 2)
        val deep = legacy.copy(roast = "D" + Copy.roastLongSuffix, flavor = "Black")
        val custom = legacy.copy(attributes = listOf(CatalogAttribute("Tool", "A")))
        val rows = listOf(legacy, deep, custom, bean).mapIndexed { i, b -> BeanDetail(i.toString(), b, true, emptyList()) }
        val filters = CategoryFilters(category, rows)
        val groups = filters.groups.associate { it.name to it.values }
        assertEquals(listOf(medium, dark, light), groups[Copy.beanRoast])
        assertEquals(listOf("Floral", "Fruity", "Black"), groups[Copy.beanFlavor])
        assertEquals(listOf("Brazil"), groups[Copy.attributeOrigin])
        assertEquals(listOf("A"), groups["Tool"])
        assertFalse(groups.containsKey(cup.name))
        val roast = mapOf(Copy.beanRoast to setOf(medium, dark))
        assertTrue(filters.accepts("0", roast))
        assertTrue(filters.accepts("1", roast))
        assertFalse(filters.accepts("1", roast + (Copy.beanFlavor to setOf("Floral"))))
        assertFalse(filters.accepts("3", emptyMap()))
        assertTrue(filters.available(mapOf("removed" to setOf("A"))).isEmpty())
        assertEquals(legacy.roast, legacy.withOptions(category, legacy.editableAttributes(), emptyList()).roast)
    }

    @Test fun optionalStockZeroAndVersionedStockAreDistinct() {
        val first = assertNotNull(spec.namedSpec(0))
        assertEquals(0, first.weightGrams)
        assertNull(first.stock)
        assertFalse(Json.encodeToString(first).contains("\"stock\""))
        assertEquals(0, spec.copy(stock = "0").namedSpec(0)?.stock)
        assertEquals(12, spec.copy(stock = "12").namedSpec(0)?.stock)
        assertEquals(0, spec.copy(threshold = "99").namedSpec(0)?.threshold)
        assertNull(spec.copy(specName = " ").namedSpec(0))
        for (bad in listOf("-1", "2.5", "1000001", "+5", "1e3")) {
            assertNull(spec.copy(stock = bad).namedSpec(0))
        }
        val existing = CatalogFields.forEditor(product.copy(available = 8, unlimited = false))
        assertEquals("8", existing.stock)
        val cleared = assertNotNull(existing.copy(stock = "").namedSpec(2))
        assertEquals(8, cleared.previousStock)
        assertNull(cleared.stock)
        assertNull(CatalogFields.forEditor(product).namedSpec(2)?.previousStock)
        assertEquals("Set", product.displaySpec())
        assertEquals(weight(250), product.copy(specName = null, weightGrams = 250).displaySpec())
    }

    @Test fun productDraftRequiresCategoryAndFirstSpecWithUniqueAttributes() {
        val ready = bean.copy(initialSpec = spec.namedSpec(0))
        assertTrue(ready.validForSave(null))
        assertFalse(bean.validForSave(null))
        assertFalse(ready.copy(categoryId = " ").validForSave(null))
        assertFalse(ready.copy(attributes = listOf(cup, cup.copy(name = "color"))).validForSave(null))
        assertFalse(ready.copy(tags = listOf("new", "NEW")).validForSave(null))
        assertFalse(ready.copy(description = "A".repeat(2001)).validForSave(null))
        val longValue = "v".repeat(128)
        assertTrue(ready.copy(origin = longValue, roast = longValue, flavor = longValue).validForSave(null))
        assertFalse(ready.copy(origin = longValue + "v").validForSave(null))
        assertTrue(bean.copy(version = 2).validForSave("ID"))
        assertFalse(ready.copy(version = 2).validForSave("ID"))
        val row = BeanDetail("ID", bean, true, listOf(product))
        for (query in listOf("Color", "Blue", "New", "Set", "Porcelain")) assertTrue(row.matchesCatalog(query))
        assertFalse(row.matchesCatalog("missing"))
        assertTrue(categoryInput(" Tools ", "", listOf(" Color "), listOf("New"), 0) != null)
        assertNull(categoryInput("Tools", "", listOf("Color", "color"), emptyList(), 0))
        assertNull(categoryInput("Tools", "", emptyList(), List(21) { "T$it" }, 0))
        val legacy = Bean("A", "Brazil", "SOE", "Medium", "Nut", "", 2)
        val coffee = ProductCategory(CoffeeCategory, Copy.defaultCategory, 1)
        val upgraded = legacy.withOptions(coffee, legacy.editableAttributes(), emptyList())
        assertEquals("SOE", upgraded.category)
        assertEquals("Brazil", upgraded.origin)
        assertEquals(3, upgraded.attributes.size)
        val legacyProduct = product.copy(available = 42, weightGrams = 250, unlimited = false, specName = null)
        val edited = CatalogFields.forEditor(legacyProduct).copy(price = "66.88").namedSpec(3)!!
        assertEquals(42, edited.stock)
        assertEquals(42, edited.previousStock)
        assertEquals("Set", OrderLine("CUP", "Cup", 1, 1234, 0, specName = "Set").displaySpec())
    }

    @OptIn(ExperimentalTestApi::class)
    @Test fun categoryAndProductEditorCaptureOptionalFields() = runComposeUiTest {
        val repo = Sandbox()
        val transport = newTransport()
        val scope = CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
        try {
            val http = ManagementHttp("", transport, Json, { true }) { _, _, _ -> error("Unexpected network call") }
            var savedProduct: Bean? = null
            var savedCategory: CategoryInput? = null
            val gear = ProductCategory("gear", "Gear", 1, attributeNames = listOf(cup.name), tags = listOf("New"))
            val store = object : StaffRepository by repo {
                override val management = object : ManagementApi by ManagementClient(http, Role.ADMIN) {
                    override suspend fun categories() = listOf(coffee, gear)
                    override suspend fun saveCategory(id: String?, input: CategoryInput): ProductCategory {
                        savedCategory = input
                        return gear
                    }
                    override suspend fun saveBean(id: String?, bean: Bean): BeanDetail {
                        savedProduct = bean
                        return BeanDetail("ID", bean, false, listOf(product))
                    }
                }
            }
            val state = WorkspaceController(store, scope)
            state.login(repo.owner.id, "valid")
            runBlocking { state.fetchCategories() }
            setContent {
                MaterialTheme {
                    Column {
                        CategoryFilter(state, null) {}
                        NewBeanAction(state) {}
                    }
                }
            }
            fun tap(label: String) {
                onNodeWithText(label).performClick()
                waitForIdle()
            }
            fun field(label: String) = onNode(hasSetTextAction() and hasText(label))
            tap(Copy.categoryManage)
            tap(Copy.categoryAdd)
            tap(Copy.catalogSave)
            onNodeWithText(Copy.categoryInvalid).assertExists()
            assertNull(savedCategory)
            field(Copy.categoryName).performTextReplacement("Cups")
            field(Copy.categoryAttributes).performTextReplacement("Size\nShape")
            onNodeWithTag(CatalogTags.ChoiceOptions).performTextReplacement("Tall\nTall")
            tap(Copy.catalogSave)
            assertNull(savedCategory)
            onNodeWithText(Copy.categoryChoicesInvalid).assertExists()
            onNodeWithTag(CatalogTags.ChoiceOptions).performTextReplacement("Tall\nShort")
            onNodeWithText("Shape").performSemanticsAction(SemanticsActions.OnClick)
            onNodeWithTag(CatalogTags.ChoiceOptions).performTextReplacement("Round\nSquare")
            onNodeWithTag(CatalogTags.Multiple).performSemanticsAction(SemanticsActions.OnClick)
            field(Copy.categoryTags).performTextReplacement("Cold")
            tap(Copy.catalogSave)
            assertEquals(listOf("Size", "Shape"), savedCategory?.attributeNames)
            assertEquals(listOf("Cold"), savedCategory?.tags)
            assertEquals(listOf(AttributeOption("Size", listOf("Tall", "Short")),
                AttributeOption("Shape", listOf("Round", "Square"), true)), savedCategory?.attributeOptions)
            tap(Copy.categoryDone)
            tap(Copy.newBean)
            onNodeWithText("Dark").performSemanticsAction(SemanticsActions.OnClick)
            onAllNodesWithText(gear.name).onLast().performClick()
            field(Copy.beanName).performTextReplacement("Cup")
            field(Copy.specPrice).performTextReplacement("12.34")
            tap(Copy.beanDraft)
            assertNull(savedProduct)
            onNodeWithText(Copy.specNameRequired).assertExists()
            field(Copy.specName).performTextReplacement("Set")
            field(Copy.specAlert).assertDoesNotExist()
            field(Copy.specStock).performTextReplacement("0")
            field(Copy.specAlert).assertExists()
            field(Copy.specStock).performTextClearance()
            field(Copy.specAlert).assertDoesNotExist()
            field(Copy.productDescription).performTextReplacement("Porcelain")
            // Dialog chips live inside nested scroll containers. Target the chip's own action.
            field(cup.name).performTextReplacement(cup.value)
            onNodeWithText("New").performSemanticsAction(SemanticsActions.OnClick)
            waitForIdle()
            onAllNodesWithText(coffee.name).onLast().performSemanticsAction(SemanticsActions.OnClick)
            onNodeWithText("Dark").assertIsSelected()
            onNodeWithText("New").assertDoesNotExist()
            onAllNodesWithText(gear.name).onLast().performSemanticsAction(SemanticsActions.OnClick)
            field(cup.name).assertTextContains(cup.value)
            tap(Copy.beanDraft)
            val saved = assertNotNull(savedProduct)
            assertEquals(gear.id, saved.categoryId)
            assertEquals("Porcelain", saved.description)
            assertEquals(listOf(cup), saved.attributes)
            assertEquals(listOf("New"), saved.tags)
            val first = assertNotNull(saved.initialSpec)
            assertEquals(1234L, first.priceFen)
            assertTrue(first.code.isNotBlank())
            assertNull(first.stock)
            runOnIdle { state.signOut(); state.login(repo.seller.id, "valid") }
            onNodeWithText(Copy.categoryManage).assertDoesNotExist()
            onNodeWithText(Copy.newBean).assertDoesNotExist()
        } finally {
            scope.cancel()
            transport.close()
        }
    }

    @OptIn(ExperimentalTestApi::class)
    @Test fun mixedSkuDetailsHideUnlimitedAndBlockLedger() = runComposeUiTest {
        val repo = Sandbox()
        val scope = CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
        try {
            val state = WorkspaceController(repo, scope)
            val finite = product.copy(id = "ONE", unlimited = false, specName = "Single")
            val row = BeanDetail("ID", bean, true, listOf(product, finite))
            repo.data = repo.data.copy(catalog = listOf(row))
            state.login(repo.owner.id, "valid")
            state.openStock(product)
            assertNull(state.stock)
            setContent { MaterialTheme { BeanScreen(state, repo.owner, row) } }
            onNodeWithText("Set").assertExists()
            onNodeWithText("Single").assertExists()
            onAllNodesWithText(Copy.stock).assertCountEquals(1)
            onAllNodesWithText(Copy.adjust).assertCountEquals(1)
            onNodeWithText("0" + Copy.bags).assertExists()
            onNodeWithText("Porcelain").assertExists()
        } finally {
            scope.cancel()
        }
    }

    @Test fun categoriesAndNamedSpecificationsOnGo() {
        val origin = System.getenv("CAFE_TEST_API") ?: ""
        assumeTrue(origin.matches(Regex("""http://127\.0\.0\.1:\d+""")))
        runBlocking {
            val transport = newTransport()
            try {
                val owner = StaffApi(origin, transport)
                val seller = StaffApi(origin, transport)
                owner.login("admin", System.getenv("CAFE_ADMIN_PASSWORD"))
                seller.login("sales", System.getenv("CAFE_SALES_PASSWORD"))
                val admin = requireNotNull(owner.management)
                val sales = requireNotNull(seller.management)
                val code = UUID.randomUUID().toString()
                val input = CategoryInput(code, "Colors", listOf(cup.name), bean.tags,
                    attributeOptions = listOf(AttributeOption(cup.name, listOf("Blue", "Green"), true)))
                assertEquals(Errors.Forbidden, assertFailsWith<ApiException> { sales.saveCategory(null, input) }.code)
                val temp = admin.saveCategory(null, input)
                assertEquals(input.attributeOptions, sales.categories().single { it.id == temp.id }.attributeOptions)
                val updated = admin.saveCategory(temp.id,
                    input.copy(name = "Updated-$code", version = temp.version, attributeOptions = emptyList()))
                assertTrue(updated.attributeOptions.isEmpty())
                admin.deleteCategory(updated.id)
                assertFalse(admin.categories().any { it.id == temp.id })
                val category = admin.saveCategory(null, input.copy(name = "New-$code"))
                val first = spec.copy(code = code).namedSpec(0)
                val saved = admin.saveBean(null, bean.copy(categoryId = category.id, category = category.name, initialSpec = first))
                assertEquals(cup, saved.bean.attributes.single())
                assertEquals(bean.tags, saved.bean.tags)
                assertTrue(saved.skus.single().unlimited)
                val second = spec.copy(code = "B-$code", specName = "Single", stock = "0").namedSpec(0)!!
                val entry = admin.saveSku(saved.id, second.code, second)
                assertEquals(0, entry.available)
                assertFalse(entry.unlimited)
                val detail = owner.load().catalog.single { it.id == saved.id }
                assertEquals(2, detail.skus.size)
                val sku = detail.skus.single { it.id == entry.id }
                val cleared = CatalogFields.forEditor(sku).copy(stock = "").namedSpec(sku.specVersion)!!
                assertTrue(admin.saveSku(saved.id, sku.id, cleared).unlimited)
                assertFailsWith<ApiException> { admin.deleteCategory(category.id) }
                owner.signOut()
                seller.signOut()
            } finally {
                transport.close()
            }
        }
    }
}
