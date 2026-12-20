package cafe

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import kotlinx.coroutines.*
import org.jetbrains.compose.resources.decodeToImageBitmap

// No disk cache. Image access is scoped to the current signed-in management session.
internal val LocalCatalogApi = staticCompositionLocalOf<ManagementApi?> { null }

@Composable internal fun CatalogArt(ref: String) {
    val api = LocalCatalogApi.current
    var image by remember(api, ref) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(api, ref) {
        if (api == null || ref.isBlank()) return@LaunchedEffect
        try {
            val bytes = api.productImage(ref)
            if (bytes.size in 1..MaxImageBytes) {
                image = withContext(Dispatchers.Default) { bytes.decodeToImageBitmap() }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // The bundled illustration is also the fallback for a missing or invalid photo.
        }
    }
    val photo = image
    if (photo == null) Pack(ref)
    else Image(photo, null, Modifier.size(66.dp, 76.dp).clip(Style.control)
        .background(Style.canvas).padding(5.dp), contentScale = ContentScale.Fit)
}

internal class CatalogTask(private val state: WorkspaceController, private val scope: CoroutineScope) {
    var progress by mutableStateOf<String?>(null)
        private set
    val busy get() = progress != null
    var error by mutableStateOf<String?>(null)
    fun <T> run(request: suspend () -> T, label: String = Copy.catalogBusy, onSuccess: (T) -> Unit) {
        val owner = state.user ?: return
        if (owner.role != Role.ADMIN || busy || state.busy) return
        progress = label
        error = null
        scope.launch {
            try {
                val result = request()
                ensureActive()
                if (owner === state.user) onSuccess(result)
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                if (owner !== state.user) return@launch
                if (e.code == Errors.Auth) state.signOut()
                else {
                    error = e.label()
                    if (e.code == Errors.Conflict || e.code == Errors.Missing) state.refresh()
                }
            } catch (_: Exception) {
                error = Copy.problem
            } finally {
                progress = null
            }
        }
    }
}

@Composable internal fun NewBeanAction(state: WorkspaceController, onCreated: (String) -> Unit) {
    if (state.user?.role != Role.ADMIN || state.management == null) return
    var creating by remember { mutableStateOf(false) }
    Button({ creating = true }, Modifier.testTag(CatalogTags.NewProduct), shape = Style.control, enabled = !state.busy) {
        Text(Copy.newBean)
    }
    if (creating) BeanEditor(state, null, { creating = false }) {
        creating = false
        onCreated(it)
    }
}

@Composable internal fun CatalogForm(
    title: String, action: String, busy: Boolean, error: String?, dismiss: () -> Unit,
    submit: () -> Unit, fields: @Composable ColumnScope.() -> Unit,
) {
    Dialog(onDismissRequest = { if (!busy) dismiss() }) {
        Surface(Modifier.fillMaxWidth().imePadding(), shape = Style.panel) {
            Column(Modifier.padding(Style.gutter), verticalArrangement = Arrangement.spacedBy(Style.gap)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.SemiBold)
                    TextButton(dismiss, Modifier.testTag(CatalogTags.Cancel), enabled = !busy) { Text(Copy.catalogClose) }
                }
                Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(Style.gap), content = fields)
                if (error != null) Text(error, Modifier.testTag(CatalogTags.Error), color = MaterialTheme.colorScheme.error)
                Button(submit, Modifier.fillMaxWidth().testTag(CatalogTags.Submit), enabled = !busy, shape = Style.control) {
                    Text(action)
                }
            }
        }
    }
}

@Composable internal fun CatalogField(
    label: String, value: String, busy: Boolean, keyboard: KeyboardType = KeyboardType.Text,
    maxLength: Int = CatalogLimits.Name, onChange: (String) -> Unit,
) {
    val tag = CatalogTags.field(label)
    val modifier = if (tag == null) Modifier else Modifier.testTag(tag)
    OutlinedTextField(value, { if (it.length <= maxLength) onChange(it) }, modifier.fillMaxWidth(),
        label = { Text(label) }, enabled = !busy, singleLine = true, shape = Style.control,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard))
}

@Composable internal fun BeanEditor(
    state: WorkspaceController, initial: BeanDetail?, dismiss: () -> Unit, saved: (String) -> Unit,
) {
    val api = state.management ?: return
    if (state.user?.role != Role.ADMIN) return
    val scope = rememberCoroutineScope()
    val task = remember { CatalogTask(state, scope) }
    var draft by remember { mutableStateOf(initial?.bean ?: Bean("", "", "", "", "", "", 0)) }
    var categoryId by remember { mutableStateOf(draft.categoryKey) }
    val attributeDrafts = remember { mutableStateMapOf(draft.categoryKey to draft.editableAttributes()) }
    val tagDrafts = remember { mutableStateMapOf(draft.categoryKey to draft.tags.asLines()) }
    val attributes = attributeDrafts[categoryId].orEmpty()
    val tags = tagDrafts[categoryId].orEmpty()
    var fields by remember { mutableStateOf(CatalogFields()) }
    val fallbackCode = remember { generateSkuCode() }
    val category = state.categories.firstOrNull { it.id == categoryId }
    val choose = rememberProductPicker { bytes ->
        if (bytes.size !in 1..MaxImageBytes) task.error = Copy.beanImageHint
        else task.run({ api.uploadProduct(bytes) }, Copy.catalogUploading) { draft = draft.copy(mainImage = it) }
    }
    val busy = state.busy || task.busy
    val save = {
        val first = fields.copy(code = fields.code.ifBlank { fallbackCode })
        val bean = category?.let { draft.withOptions(it, attributes, labelLines(tags)) }
            ?.copy(initialSpec = if (initial == null) first.namedSpec(0) else null)
        val specError = if (initial == null) first.validationError(state, null) else null
        when {
            bean == null || bean.name.isBlank() -> task.error = Copy.beanRequired
            specError != null -> task.error = specError
            !bean.validForSave(initial?.id) -> task.error = Copy.attributeInvalid
            else -> task.run({ api.saveBean(initial?.id, bean) }) { result ->
                state.refresh()
                saved(result.id)
            }
        }
    }
    CatalogForm(if (initial == null) Copy.newBean else Copy.editBean,
        task.progress ?: if (initial == null) Copy.beanDraft else Copy.catalogSave, busy, task.error, dismiss, save) {
        CatalogField(Copy.beanName, draft.name, busy) { draft = draft.copy(name = it) }
        Text(Copy.beanCategory, fontWeight = FontWeight.SemiBold)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            state.categories.forEach { row ->
                FilterChip(category?.id == row.id, { categoryId = row.id },
                    label = { Text(row.name) }, enabled = !busy)
            }
        }
        if (category != null) key(category.id) {
            ProductAttributes(category, attributes, busy) { attributeDrafts[category.id] = it }
        }
        if (initial == null) {
            Text(Copy.firstSpec, fontWeight = FontWeight.SemiBold)
            SpecificationFields(fields, busy) { fields = it }
        }
        CatalogNote(Copy.productDescription, draft.description, busy) { draft = draft.copy(description = it) }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Style.gap)) {
            if (draft.mainImage.isNotBlank()) CatalogArt(draft.mainImage)
            OutlinedButton(choose, enabled = !busy, shape = Style.control) {
                Text(if (draft.mainImage.isBlank()) Copy.beanImage else Copy.beanImageReplace)
            }
        }
        Caption(if (draft.mainImage.isNotBlank() && draft.mainImage != initial?.bean?.mainImage)
            Copy.beanImageReady else Copy.beanImageHint)
        if (category != null) key(category.id) {
            ProductTags(category.tags, tags, busy) { tagDrafts[category.id] = it }
        }
    }
}

private fun CatalogFields.validationError(state: WorkspaceController, initial: Product?): String? = when {
    catalogFen(price) == null -> Copy.specPriceHint
    taken(state.data.catalog.flatMap { it.skus }, initial) -> Copy.specCodeTaken
    specName.isBlank() -> Copy.specNameRequired
    namedSpec(initial?.specVersion ?: 0) == null -> Copy.invalid
    else -> null
}

@Composable internal fun SpecificationFields(fields: CatalogFields, busy: Boolean, update: (CatalogFields) -> Unit) {
    CatalogField(Copy.specName, fields.specName, busy, maxLength = CatalogLimits.Option) { update(fields.copy(specName = it)) }
    CatalogField(Copy.specPrice, fields.price, busy, KeyboardType.Decimal) { update(fields.copy(price = it)) }
    CatalogField(Copy.specStock, fields.stock, busy, KeyboardType.Number) { update(fields.copy(stock = it.trim())) }
    Caption(Copy.specStockHint)
    if (fields.stock.isNotBlank()) CatalogField(Copy.specAlert, fields.threshold, busy, KeyboardType.Number) {
        update(fields.copy(threshold = it))
    }
    CatalogField(Copy.specWeight, fields.weight, busy, KeyboardType.Number) { update(fields.copy(weight = it)) }
    CatalogField(Copy.specCode, fields.code, busy, KeyboardType.Ascii, CatalogLimits.SpecCode) {
        update(fields.copy(code = it.trim()))
    }
    Caption(Copy.specCodeHint)
}

@Composable internal fun SpecEditor(
    state: WorkspaceController, detail: BeanDetail, initial: Product?, dismiss: () -> Unit,
) {
    val api = state.management ?: return
    if (state.user?.role != Role.ADMIN || (initial != null && initial.specVersion < 1)) return
    val scope = rememberCoroutineScope()
    val task = remember { CatalogTask(state, scope) }
    var fields by remember { mutableStateOf(initial?.let { CatalogFields.forEditor(it) } ?: CatalogFields()) }
    val fallbackCode = remember { initial?.specCode ?: initial?.id ?: generateSkuCode() }
    val busy = state.busy || task.busy
    val save = {
        val resolved = fields.copy(code = fields.code.ifBlank { fallbackCode })
        val spec = resolved.namedSpec(initial?.specVersion ?: 0)
        val error = resolved.validationError(state, initial)
        when {
            error != null -> task.error = error
            spec == null -> task.error = Copy.invalid
            else -> task.run({ api.saveSku(detail.id, initial?.id ?: spec.code, spec) }) {
                state.refresh()
                dismiss()
            }
        }
    }
    CatalogForm(if (initial == null) Copy.addSpec else Copy.editSpec,
        task.progress ?: if (initial == null) Copy.specSave else Copy.catalogSave, busy, task.error, dismiss, save) {
        Text(detail.bean.name, fontWeight = FontWeight.SemiBold)
        SpecificationFields(fields, busy) { fields = it }
    }
}
