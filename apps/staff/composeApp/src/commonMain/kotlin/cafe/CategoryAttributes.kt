package cafe

internal fun ProductCategory.optionFor(name: String): AttributeOption =
    attributeOptions.firstOrNull { it.name.equals(name, true) }
        ?: AttributeOption(name, emptyList(), id == CoffeeCategory && name == Copy.beanFlavor)

internal fun AttributeOption.parts(text: String): List<String> {
    val parts = if (multiple) text.split(Copy.choiceSeparator) else listOf(text)
    return parts.map { it.trim() }.filter { it.isNotEmpty() }
}

// An old roast label and its short spelling select the same chip.
// Normalization is for comparison only. Untouched product fields keep their stored text.
internal fun ProductCategory.choiceLabel(name: String, value: String): String {
    val label = value.trim()
    if (id != CoffeeCategory || name != Copy.beanRoast || !label.endsWith(Copy.roastLongSuffix)) return label
    val short = label.removeSuffix(Copy.roastLongSuffix) + Copy.roastShortSuffix
    return if (short in optionFor(name).values) short else label
}

internal fun ProductCategory.toggleValue(option: AttributeOption, input: String, choice: String): String {
    val parts = option.parts(input)
    val others = parts.filterNot { choiceLabel(option.name, it).equals(choice, true) }
    return when {
        others.size < parts.size -> others.joinToString(Copy.choiceSeparator)
        option.multiple -> (parts + choice).joinToString(Copy.choiceSeparator)
        else -> choice
    }
}

internal typealias AttributeSelection = Map<String, Set<String>>

internal fun AttributeSelection.toggleChoice(name: String, value: String): AttributeSelection {
    val existing = this[name].orEmpty()
    val next = if (value in existing) existing - value else existing + value
    return if (next.isEmpty()) this - name else this + (name to next)
}

// Build from all visible products of this category, never only from the current search results.
// Both the display labels and index entries use the first spelling, preferring the preset.
internal class CategoryFilters(category: ProductCategory, products: List<BeanDetail>) {
    val groups: List<AttributeOption>
    private val attributes = mutableMapOf<String, AttributeSelection>()

    init {
        val names = category.attributeNames.associateByTo(linkedMapOf()) { it.lowercase() }
        val values = linkedMapOf<String, MutableMap<String, String>>()
        for (name in names.values) {
            values[name] = category.optionFor(name).values.associateByTo(linkedMapOf()) { it.lowercase() }
        }
        for (row in products) {
            if (row.bean.categoryKey != category.id) continue
            val actual = mutableMapOf<String, MutableSet<String>>()
            for (field in row.bean.editableAttributes()) {
                val key = field.name.trim()
                if (key.isEmpty()) continue
                val name = names.getOrPut(key.lowercase()) { key }
                val pool = values.getOrPut(name) { linkedMapOf() }
                for (part in category.optionFor(name).parts(field.value)) {
                    val label = category.choiceLabel(name, part)
                    val text = pool.getOrPut(label.lowercase()) { label }
                    actual.getOrPut(name) { mutableSetOf() }.add(text)
                }
            }
            attributes[row.id] = actual
        }
        groups = values.filterValues { it.isNotEmpty() }.map { (name, options) ->
            AttributeOption(name, options.values.toList(), multiple = true)
        }
    }

    fun available(selection: AttributeSelection): AttributeSelection = groups.mapNotNull { group ->
        val selected = selection[group.name] ?: return@mapNotNull null
        val visible = group.values.filterTo(linkedSetOf()) { it in selected }
        if (visible.isEmpty()) null else group.name to visible
    }.toMap()

    fun accepts(id: String, selection: AttributeSelection): Boolean {
        val row = attributes[id] ?: return false
        return selection.all { (name, values) -> row[name]?.any { it in values } == true }
    }
}
