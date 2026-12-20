package cafe

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog

internal object CatalogTags {
    const val Manager = "catalog-manager"
    const val NewCategory = "catalog-new-category"
    const val NewProduct = "catalog-new-product"
    const val Cancel = "catalog-cancel"
    const val Submit = "catalog-submit"
    const val Done = "catalog-done"
    const val CategoryName = "catalog-category-name"
    const val ProductName = "catalog-product-name"
    const val SpecName = "catalog-spec-name"
    const val Price = "catalog-price"
    const val Stock = "catalog-stock"
    const val Alert = "catalog-alert"
    const val Error = "catalog-error"
    const val FilterToggle = "catalog-filter-toggle"
    const val FilterClear = "catalog-filter-clear"
    const val ChoiceOptions = "catalog-attribute-options"
    const val Multiple = "catalog-attribute-multiple"
    fun field(label: String) = when (label) {
        Copy.categoryName -> CategoryName
        Copy.beanName -> ProductName
        Copy.specName -> SpecName
        Copy.specPrice -> Price
        Copy.specStock -> Stock
        Copy.specAlert -> Alert
        else -> null
    }
}

@Composable internal fun CatalogFilterControls(
    groups: List<AttributeOption>, selected: AttributeSelection, expanded: Boolean, toggle: () -> Unit,
    update: (AttributeSelection) -> Unit,
) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        val count = selected.values.sumOf { it.size }
        Text(if (count == 0) Copy.attributeFilter else Copy.attributeFilter + Copy.separator + count,
            Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
        if (count > 0) TextButton({ update(emptyMap()) }, Modifier.testTag(CatalogTags.FilterClear)) {
            Text(Copy.attributeFilterClear)
        }
        TextButton(toggle, Modifier.testTag(CatalogTags.FilterToggle)) {
            Text(if (expanded) Copy.attributeCollapse else Copy.attributeExpand)
        }
    }
    if (expanded) groups.forEach { group ->
        key(group.name) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(group.name, Modifier.widthIn(max = 94.dp), style = MaterialTheme.typography.bodyMedium)
                Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    group.values.forEach { value ->
                        FilterChip(value in selected[group.name].orEmpty(), {
                            update(selected.toggleChoice(group.name, value))
                        }, label = { Text(value, Modifier.widthIn(max = 200.dp)) })
                    }
                }
            }
        }
    }
}

internal fun labelLines(text: String) = text.lines().map { it.trim() }.filter { it.isNotEmpty() }
internal fun List<String>.asLines() = joinToString("\n")

@Composable internal fun CatalogNote(label: String, value: String, busy: Boolean, update: (String) -> Unit) {
    OutlinedTextField(value, { if (it.length <= CatalogLimits.Description) update(it) }, Modifier.fillMaxWidth(),
        label = { Text(label) }, enabled = !busy, minLines = 2, maxLines = 5, shape = Style.control)
}

@Composable internal fun CategoryFilter(state: WorkspaceController, selected: String?, select: (String?) -> Unit) {
    var managing by remember { mutableStateOf(false) }
    val manager = state.user?.role == Role.ADMIN && state.management != null
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Choice(Copy.categoryAll, selected == null) { select(null) }
            state.categories.forEach { row -> Choice(row.name, selected == row.id) { select(row.id) } }
        }
        if (manager) TextButton({ managing = true }, Modifier.testTag(CatalogTags.Manager),
            enabled = !state.busy) { Text(Copy.categoryManage) }
    }
    state.categoryError?.let { Caption(it) }
    if (manager && managing) CategoryManager(state) { managing = false }
}

@Composable private fun CategoryManager(state: WorkspaceController, dismiss: () -> Unit) {
    var creating by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<ProductCategory?>(null) }
    if (creating || editing != null) {
        CategoryEditor(state, editing) { creating = false; editing = null }
        return
    }
    Dialog(onDismissRequest = dismiss) {
        Surface(Modifier.fillMaxWidth(), shape = Style.panel) {
            Column(Modifier.padding(Style.gutter), verticalArrangement = Arrangement.spacedBy(Style.gap)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(Copy.categoryManage, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                    TextButton(dismiss, Modifier.testTag(CatalogTags.Done)) { Text(Copy.categoryDone) }
                }
                Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
                    state.categories.forEach { row ->
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(row.name, fontWeight = FontWeight.SemiBold)
                                if (row.description.isNotBlank()) Caption(row.description)
                                if (row.attributeNames.isNotEmpty()) Caption(row.attributeNames.joinToString(Copy.gap))
                                if (row.tags.isNotEmpty()) Caption(row.tags.joinToString(Copy.gap))
                            }
                            TextButton({ editing = row }, enabled = !state.busy && row.version > 0) {
                                Text(Copy.categoryEditAction)
                            }
                        }
                        HorizontalDivider(color = Style.border)
                    }
                }
                Button({ creating = true }, Modifier.fillMaxWidth().testTag(CatalogTags.NewCategory),
                    enabled = !state.busy, shape = Style.control) { Text(Copy.categoryAdd) }
            }
        }
    }
}

@Composable private fun CategoryEditor(state: WorkspaceController, initial: ProductCategory?, dismiss: () -> Unit) {
    val api = state.management ?: return
    val scope = rememberCoroutineScope()
    val task = remember { CatalogTask(state, scope) }
    var name by remember { mutableStateOf(initial?.name.orEmpty()) }
    var description by remember { mutableStateOf(initial?.description.orEmpty()) }
    var options by remember { mutableStateOf(initial?.attributeNames.orEmpty().asLines()) }
    var tags by remember { mutableStateOf(initial?.tags.orEmpty().asLines()) }
    val names = labelLines(options)
    val choices = remember {
        mutableStateMapOf<String, String>().apply {
            initial?.attributeOptions?.forEach { put(it.name.lowercase(), it.values.asLines()) }
        }
    }
    val multiple = remember {
        mutableStateMapOf<String, Boolean>().apply {
            initial?.attributeOptions?.forEach { put(it.name.lowercase(), it.multiple) }
        }
    }
    var editing by remember { mutableStateOf<String?>(null) }
    var deleting by remember { mutableStateOf(false) }
    val busy = state.busy || task.busy
    fun reload() {
        state.refresh()
        dismiss()
    }
    val save = {
        val presets = names.mapNotNull { key ->
            val values = labelLines(choices[key.lowercase()].orEmpty())
            val multi = multiple[key.lowercase()] == true
            if (values.isEmpty() && !multi) null else AttributeOption(key, values, multi)
        }
        val input = categoryInput(name, description, names, labelLines(tags), initial?.version ?: 0, presets)
        when {
            input == null -> task.error = if (categoryInput(name, description, names, labelLines(tags),
                    initial?.version ?: 0) == null) Copy.categoryInvalid else Copy.categoryChoicesInvalid
            state.categories.any { it.id != initial?.id && it.name.equals(input.name, true) } ->
                task.error = Copy.categoryDuplicate
            else -> task.run({ api.saveCategory(initial?.id, input) }) { reload() }
        }
    }
    CatalogForm(if (initial == null) Copy.categoryAdd else Copy.categoryEdit, task.progress ?: Copy.catalogSave,
        busy, task.error, dismiss, save) {
        CatalogField(Copy.categoryName, name, busy, maxLength = CatalogLimits.Option) { name = it }
        CatalogNote(Copy.categoryDescription, description, busy) { description = it }
        CatalogNote(Copy.categoryAttributes, options, busy) { options = it }
        if (names.isNotEmpty()) {
            Caption(Copy.categoryChoiceHint)
            val active = names.firstOrNull { it == editing } ?: names.first()
            val selected = active.lowercase()
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                names.forEach { field ->
                    FilterChip(active == field, { editing = field }, enabled = !busy,
                        label = { Text(field, Modifier.widthIn(max = 200.dp)) })
                }
            }
            key(selected) {
                OutlinedTextField(choices[selected].orEmpty(), {
                    if (it.length <= CatalogLimits.Description) choices[selected] = it
                }, Modifier.fillMaxWidth().testTag(CatalogTags.ChoiceOptions), minLines = 2, maxLines = 5,
                    enabled = !busy, label = { Text(active + Copy.separator + Copy.categoryChoices) }, shape = Style.control)
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(Copy.categoryMultiple, Modifier.weight(1f))
                    Switch(multiple[selected] == true, { multiple[selected] = it },
                        modifier = Modifier.testTag(CatalogTags.Multiple), enabled = !busy)
                }
            }
        }
        CatalogNote(Copy.categoryTags, tags, busy) { tags = it }
        if (initial != null && initial.id != CoffeeCategory) {
            val inUse = state.data.catalog.any { it.bean.categoryKey == initial.id }
            if (inUse) Caption(Copy.categoryUsed)
            else TextButton({ deleting = true }, enabled = !busy) {
                Text(Copy.categoryDelete, color = MaterialTheme.colorScheme.error)
            }
            if (deleting) AlertDialog(onDismissRequest = { deleting = false },
                title = { Text(Copy.categoryDelete) }, text = { Text(initial.name) },
                confirmButton = {
                    TextButton({
                        deleting = false
                        task.run({ api.deleteCategory(initial.id) }) { reload() }
                    }, enabled = !busy) { Text(Copy.categoryConfirm, color = MaterialTheme.colorScheme.error) }
                }, dismissButton = { TextButton({ deleting = false }) { Text(Copy.catalogClose) } })
        }
    }
}

@Composable internal fun ProductAttributes(
    category: ProductCategory, values: List<CatalogAttribute>, busy: Boolean, update: (List<CatalogAttribute>) -> Unit,
) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        category.attributeNames.forEach { name ->
            key(name) {
                val index = values.indexOfFirst { it.name.equals(name, true) }
                val current = values.getOrNull(index)?.value.orEmpty()
                val enabled = !busy && (index >= 0 || values.size < CatalogLimits.Options)
                ProductAttributeChoices(category, category.optionFor(name), current, enabled) { next ->
                    val changed = values.toMutableList()
                    if (next.isEmpty()) {
                        if (index >= 0) changed.removeAt(index)
                    } else if (index >= 0) changed[index] = CatalogAttribute(name, next)
                    else changed.add(CatalogAttribute(name, next))
                    update(changed)
                }
            }
        }
    }
    values.forEachIndexed { index, field ->
        if (category.attributeNames.any { it.equals(field.name, true) }) return@forEachIndexed
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Box(Modifier.weight(1f)) {
                CatalogField(Copy.attributeName, field.name, busy, maxLength = CatalogLimits.Option) {
                    update(values.toMutableList().also { rows -> rows[index] = field.copy(name = it) })
                }
            }
            Box(Modifier.weight(1.3f)) {
                CatalogField(Copy.attributeValue, field.value, busy, maxLength = CatalogLimits.Value) {
                    update(values.toMutableList().also { rows -> rows[index] = field.copy(value = it) })
                }
            }
            TextButton({ update(values.filterIndexed { i, _ -> i != index }) },
                enabled = !busy, contentPadding = PaddingValues(2.dp)) { Text(Copy.attributeRemove) }
        }
    }
    TextButton({ update(values + CatalogAttribute("", "")) }, enabled = !busy && values.size < CatalogLimits.Options,
        contentPadding = PaddingValues(0.dp)) { Text(Copy.attributeAdd) }
}

@Composable private fun ProductAttributeChoices(
    category: ProductCategory, option: AttributeOption, current: String, enabled: Boolean, change: (String) -> Unit,
) {
    val selected = option.parts(current).map { category.choiceLabel(option.name, it) }
    val custom = selected.any { value -> option.values.none { it.equals(value, true) } }
    var typing by remember { mutableStateOf(custom) }
    if (option.values.isNotEmpty()) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Column(Modifier.widthIn(max = 80.dp)) {
                Text(option.name, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                if (option.multiple) Text(Copy.choiceMultiHint, style = MaterialTheme.typography.labelSmall)
            }
            Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                option.values.forEach { label ->
                    val next = category.toggleValue(option, current, label)
                    FilterChip(selected.any { it.equals(label, true) }, { change(next) },
                        enabled = enabled && next.length <= CatalogLimits.Value, label = { Text(label) })
                }
            }
            TextButton({ typing = !typing }, enabled = enabled, contentPadding = PaddingValues(0.dp)) {
                Text(if (typing) Copy.attributeCollapse else Copy.choiceManual)
            }
        }
    }
    if (option.values.isEmpty() || typing) {
        CatalogField(option.name, current, !enabled, maxLength = CatalogLimits.Value) {
            typing = true
            change(it)
        }
    } else if (custom) Caption(current)
}

@Composable internal fun ProductTags(presets: List<String>, tags: String, busy: Boolean, update: (String) -> Unit) {
    val selected = labelLines(tags)
    if (presets.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        presets.forEach { tag ->
            val used = selected.any { it.equals(tag, true) }
            FilterChip(used, {
                update((if (used) selected.filterNot { it.equals(tag, true) } else selected + tag).asLines())
            }, label = { Text(tag) }, enabled = !busy && (used || selected.size < CatalogLimits.Options))
        }
    }
    CatalogNote(Copy.productTags, tags, busy, update)
}
