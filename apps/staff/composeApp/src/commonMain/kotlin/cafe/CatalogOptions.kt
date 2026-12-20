package cafe

import kotlinx.serialization.Serializable
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

internal const val CoffeeCategory = "coffee"
private const val CodePrefix = "SKU-"

@Serializable internal data class CatalogAttribute(val name: String, val value: String)

@Serializable internal data class AttributeOption(
    val name: String, val values: List<String>, val multiple: Boolean = false,
)

@Serializable internal data class ProductCategory(
    val id: String, val name: String, val version: Int, val description: String = "",
    val attributeNames: List<String> = emptyList(), val tags: List<String> = emptyList(),
    val attributeOptions: List<AttributeOption> = emptyList(),
)

@Serializable internal data class CategoryInput(
    val name: String, val description: String, val attributeNames: List<String>, val tags: List<String>,
    val version: Int = 0,
    // Missing on old clients; an explicit empty array clears the saved options.
    val attributeOptions: List<AttributeOption>? = null,
)

internal fun validOptions(list: List<String>) = list.size <= CatalogLimits.Options &&
    list.all { it.isNotBlank() && it.length <= CatalogLimits.Option } &&
    list.distinctBy { it.trim().lowercase() }.size == list.size

internal fun categoryInput(name: String, description: String, options: List<String>, tags: List<String>,
                          version: Int, choices: List<AttributeOption>? = null): CategoryInput? {
    if (name.trim().length !in 1..CatalogLimits.Option || description.trim().length > CatalogLimits.Description ||
        version < 0 || !validOptions(options) || !validOptions(tags)) return null
    val names = options.map { it.trim() }
    val groups = choices?.map { option ->
        val key = names.firstOrNull { it.equals(option.name.trim(), true) } ?: return null
        val values = option.values.map { it.trim() }
        if (values.size > CatalogLimits.Choices || values.distinctBy { it.lowercase() }.size != values.size ||
            values.any { it.isEmpty() || it.length > CatalogLimits.Choice || it.any(Char::isISOControl) ||
                (option.multiple && Copy.choiceSeparator in it) }) return null
        option.copy(name = key, values = values)
    }
    if (groups != null && !validOptions(groups.map { it.name })) return null
    return CategoryInput(name.trim(), description.trim(), names, tags.map { it.trim() }, version, groups)
}

internal fun Bean.validForSave(id: String?): Boolean {
    if (name.isBlank() || category.isBlank() ||
        listOf(name, category, mainImage).any { it.length > CatalogLimits.Name } ||
        listOf(origin, roast, flavor).any { it.length > CatalogLimits.Value } ||
        description.length > CatalogLimits.Description || !validOptions(tags) ||
        !validOptions(attributes.map { it.name }) ||
        attributes.any { it.value.isBlank() || it.value.length > CatalogLimits.Value }) return false
    if (categoryId == null) {
        // Existing clients can still edit their complete, pre-category coffee drafts.
        return initialSpec == null && listOf(origin, roast, flavor, mainImage).all { it.isNotBlank() } &&
            (if (id == null) version == 0 else id.isNotBlank() && version > 0)
    }
    if (categoryId.isBlank()) return false
    if (id != null) return id.isNotBlank() && version > 0 && initialSpec == null
    return version == 0 && initialSpec != null && initialSpec.version == 0 &&
        initialSpec.specName != null && initialSpec.valid()
}

@OptIn(ExperimentalUuidApi::class)
internal fun generateSkuCode() = CodePrefix + Uuid.random().toString()

internal fun Product.displaySpec() = specName?.takeIf { it.isNotBlank() } ?: weight(weightGrams.toLong())
internal fun OrderLine.displaySpec() = specName?.takeIf { it.isNotBlank() } ?: weight(weightGrams.toLong())
internal val Bean.categoryKey get() = categoryId ?: CoffeeCategory
internal fun BeanDetail.matchesCatalog(query: String) = with(bean) {
    matches(query, name, description, origin, roast, category, flavor) ||
        attributes.any { matches(query, it.name, it.value) } || tags.any { matches(query, it) } ||
        skus.any { matches(query, it.displaySpec(), it.specCode.orEmpty()) }
}

internal fun Bean.editableAttributes(): List<CatalogAttribute> {
    if (categoryKey != CoffeeCategory) return attributes
    val legacy = listOf(CatalogAttribute(Copy.attributeOrigin, origin),
        CatalogAttribute(Copy.beanRoast, roast), CatalogAttribute(Copy.beanFlavor, flavor))
    return attributes + legacy.filter { field -> field.value.isNotBlank() && attributes.none { it.name.equals(field.name, true) } }
}

internal fun Bean.withOptions(selected: ProductCategory, rows: List<CatalogAttribute>, labels: List<String>): Bean {
    val selectedValues = rows.map { CatalogAttribute(it.name.trim(), it.value.trim()) }
        .filter { it.value.isNotBlank() }
    fun value(key: String) = selectedValues.find { it.name == key }?.value.orEmpty()
    return copy(
        name = name.trim(), description = description.trim(), attributes = selectedValues, tags = labels,
        categoryId = selected.id, category = if (categoryKey == CoffeeCategory &&
            selected.id == CoffeeCategory && category.isNotBlank()) category else selected.name,
        origin = value(Copy.attributeOrigin), roast = value(Copy.beanRoast), flavor = value(Copy.beanFlavor),
    )
}
