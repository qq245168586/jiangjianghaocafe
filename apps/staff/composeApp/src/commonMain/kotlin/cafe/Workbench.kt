package cafe

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal fun matches(query: String, vararg values: String): Boolean {
    val term = query.trim()
    return term.isEmpty() || values.any { it.contains(term, ignoreCase = true) }
}

@Composable internal fun Choice(label: String, selected: Boolean, action: () -> Unit) {
    Text(label, Modifier.clip(CircleShape).background(if (selected) Brand.espresso else Color.White)
        .clickable(onClick = action).padding(horizontal = 15.dp, vertical = 9.dp),
        color = if (selected) Brand.milk else Style.muted, fontSize = 13.sp, lineHeight = 18.sp)
}

@Composable internal fun Shortcut(icon: Glyph, title: String, action: () -> Unit) {
    Column(Modifier.clip(Style.control).clickable(onClick = action).padding(6.dp),
        horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(44.dp).background(Style.pale, Style.control), contentAlignment = Alignment.Center) {
            Symbol(icon, Brand.caramel, 22)
        }
        Text(title, Modifier.padding(top = 6.dp), fontSize = 12.sp, lineHeight = 18.sp)
    }
}

@Composable internal fun Lookup(label: String, value: String, change: (String) -> Unit) {
    OutlinedTextField(value, change, Modifier.fillMaxWidth(), singleLine = true, label = { Text(label, fontSize = 14.sp) },
        leadingIcon = { Symbol(Glyph.Search, Style.muted, 18) },
        trailingIcon = { if (value.isNotEmpty()) TextButton({ change("") }) { Text(Copy.reset) } },
        shape = Style.control, colors = OutlinedTextFieldDefaults.colors(
            unfocusedContainerColor = Color.White, focusedContainerColor = Color.White, unfocusedBorderColor = Style.border))
}

@Composable internal fun OrderFilters(status: OrderStatus?, select: (OrderStatus?) -> Unit) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        Choice(Copy.everyStatus, status == null) { select(null) }
        listOf(OrderStatus.TO_SHIP, OrderStatus.UNPAID, OrderStatus.SHIPPED, OrderStatus.COMPLETED, OrderStatus.CLOSED).forEach {
            val label = when (it) {
                OrderStatus.TO_SHIP -> Copy.shipFilter
                OrderStatus.UNPAID -> Copy.statusUnpaidFilter
                else -> Copy.status(it)
            }
            Choice(label, it == status) { select(it) }
        }
    }
}

@Composable internal fun Performance(workspace: Workspace, select: (String) -> Unit) {
    val sorted = workspace.reports.sortedByDescending { it.netFen }
    val highest = sorted.firstOrNull()?.netFen?.coerceAtLeast(1L) ?: 1L
    Column(verticalArrangement = Arrangement.spacedBy(Style.gap)) {
        Text(Copy.saleSubtitle, fontWeight = FontWeight.Bold, fontSize = 21.sp)
        Caption(Copy.rangeHelp)
        if (sorted.isEmpty()) Caption(Copy.empty)
        sorted.forEachIndexed { index, row ->
            Panel(onClick = { select(row.salesId) }) {
                PairLine((index + 1).toString().padStart(2, '0') + Copy.separator + row.salesName,
                    compactMoney(row.netFen), Brand.caramel)
                LinearProgressIndicator(progress = { (row.netFen.toFloat() / highest).coerceIn(0f, 1f) },
                    modifier = Modifier.fillMaxWidth().height(5.dp).clip(CircleShape), color = Brand.caramel, trackColor = Style.pale)
                Caption(row.paidOrders.toString() + Copy.units + Copy.gap + row.buyers + Copy.firms +
                    Copy.gap + weight(row.netGrams))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(Copy.quickOrders, fontSize = 13.sp, color = Style.muted, modifier = Modifier.weight(1f))
                    Symbol(Glyph.ChevronRight, Style.muted, 15)
                }
            }
        }
    }
}

@Composable internal fun BeanRow(row: BeanDetail, open: () -> Unit) {
    val sku = row.skus.minByOrNull { it.priceFen }
    Row(Modifier.fillMaxWidth().clip(Style.panel).background(Color.White).clickable(onClick = open).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
        CatalogArt(row.bean.mainImage)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(row.bean.name, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            Text(listOfNotNull(sku?.displaySpec(), row.bean.roast.takeIf(String::isNotBlank),
                if (row.skus.size > 1) row.skus.size.toString() + Copy.specCount else null).joinToString(Copy.gap),
                fontSize = 13.sp, color = Style.muted)
            if (row.bean.tags.isNotEmpty()) Caption(row.bean.tags.joinToString(Copy.gap))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(sku?.let { compactMoney(it.priceFen) } ?: Copy.none, Modifier.weight(1f),
                    fontWeight = FontWeight.SemiBold)
                Badge(if (row.visible) Copy.live else if (sku != null) Copy.offline else Copy.draft,
                    row.visible, !row.visible)
            }
        }
        Symbol(Glyph.ChevronRight, Style.muted, 15)
    }
}

@Composable internal fun BeanScreen(state: WorkspaceController, user: User, row: BeanDetail) {
    val manager = user.role == Role.ADMIN
    val canEdit = manager && state.management != null
    val enabled = !state.busy && state.stock == null
    var editingBean by remember(row.id) { mutableStateOf<BeanDetail?>(null) }
    var addingSpec by remember(row.id) { mutableStateOf(false) }
    var editingSpec by remember(row.id) { mutableStateOf<Product?>(null) }
    Column(verticalArrangement = Arrangement.spacedBy(Style.gap)) {
        Panel {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                CatalogArt(row.bean.mainImage)
                Column(Modifier.weight(1f)) {
                    Text(row.bean.name, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                    Caption(listOf(row.bean.origin, row.bean.category, row.bean.roast)
                        .filter(String::isNotBlank).joinToString(Copy.gap))
                    if (row.bean.flavor.isNotBlank()) Caption(row.bean.flavor)
                }
            }
            if (row.bean.description.isNotBlank()) Text(row.bean.description)
            if (row.bean.tags.isNotEmpty()) Caption(row.bean.tags.joinToString(Copy.gap))
            row.bean.attributes.forEach { field ->
                Text(field.name + Copy.separator + field.value)
            }
            if (canEdit) Row(horizontalArrangement = Arrangement.spacedBy(Style.gap)) {
                OutlinedButton({ editingBean = row }, Modifier.weight(1f), enabled = enabled, shape = Style.control) {
                    Text(Copy.editBean)
                }
                Button({ addingSpec = true }, Modifier.weight(1f), enabled = enabled, shape = Style.control) {
                    Text(Copy.addSpec)
                }
            }
            if (manager && row.skus.isNotEmpty()) {
                OutlinedButton({ state.publish(row, !row.visible) }, Modifier.fillMaxWidth(),
                    enabled = enabled, shape = Style.control) {
                    Text(if (row.visible) Copy.hide else Copy.publish)
                }
            }
        }
        if (manager && row.skus.isEmpty()) Caption(Copy.skuMissing)
        row.skus.forEach { item ->
            key(item.id) {
                Panel {
                    PairLine(item.displaySpec(), money(item.priceFen))
                    if (!item.specName.isNullOrBlank() && item.weightGrams > 0 &&
                        item.specName != weight(item.weightGrams.toLong())) Caption(weight(item.weightGrams.toLong()))
                    if (canEdit && item.specVersion > 0) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(item.specCode ?: item.id, Modifier.weight(1f), color = Style.muted)
                            TextButton({ editingSpec = item }, enabled = enabled) { Text(Copy.editSpec) }
                        }
                    }
                    if (!item.unlimited) PairLine(Copy.stock, item.available.toString() + Copy.bags, Brand.caramel)
                    if (manager && !item.unlimited) {
                        val ledger = state.stock?.takeIf { it.skuId == item.id }
                        if (ledger != null) StockEditor(state, item, ledger)
                        else Button({ state.openStock(item) }, Modifier.fillMaxWidth(),
                            enabled = enabled, shape = Style.control) { Text(Copy.adjust) }
                    }
                }
            }
        }
    }
    if (canEdit) {
        editingBean?.let { snapshot -> BeanEditor(state, snapshot, { editingBean = null }) { editingBean = null } }
        if (addingSpec || editingSpec != null) SpecEditor(state, row, editingSpec) {
            addingSpec = false
            editingSpec = null
        }
    }
}

private val stockLabels = mapOf(
    "SET_STOCK" to Copy.stockSet,
    "RETURN_INSPECTED" to Copy.stockReturned,
    "UNSHIPPED_REFUND" to Copy.stockRefund,
    "OVERFLOW_PENDING_COUNT" to Copy.stockPendingCount,
    "RESERVE" to Copy.stockReserved, "EXPIRE" to Copy.stockReleased,
    "cancelOrder" to Copy.stockReleased, "RESTOCK" to Copy.stockReturned,
)
private const val RecentMovements = 5

@Composable private fun StockEditor(state: WorkspaceController, sku: Product, ledger: StockLedger) {
    var inbound by remember { mutableStateOf(true) }
    var bags by remember { mutableStateOf("") }
    var reason by remember { mutableStateOf("") }
    var batch by remember { mutableStateOf("") }
    var date by remember { mutableStateOf("") }
    var extras by remember { mutableStateOf(false) }
    var showHistory by remember(ledger.skuId) { mutableStateOf(false) }
    val validDate = validRoastDate(date)
    val delta = (bags.toIntOrNull() ?: 0) * if (inbound) 1 else -1
    val remaining = sku.available.toLong() + delta
    val allowed = !state.busy && delta != 0 && remaining in 0L..CatalogLimits.Bags.toLong() &&
        reason.isNotBlank() && validDate
    HorizontalDivider(color = Style.border)
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Choice(Copy.inbound, inbound) { if (!state.busy) inbound = true }
        Choice(Copy.outbound, !inbound) { if (!state.busy) inbound = false }
    }
    OutlinedTextField(bags, { if (it.length <= CatalogLimits.Bags.toString().length && it.all(Char::isDigit)) bags = it }, Modifier.fillMaxWidth(),
        enabled = !state.busy, label = { Text(Copy.stockDelta) }, singleLine = true, shape = Style.control,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
    OutlinedTextField(reason, { if (it.length <= CatalogLimits.Reason) reason = it }, Modifier.fillMaxWidth(), enabled = !state.busy,
        label = { Text(Copy.stockReason) }, singleLine = true, shape = Style.control)
    if (!extras) TextButton({ extras = true }, enabled = !state.busy) { Text(Copy.stockExtras) }
    else {
        OutlinedTextField(batch, { if (it.length <= CatalogLimits.Batch) batch = it }, Modifier.fillMaxWidth(),
            enabled = !state.busy, label = { Text(Copy.stockBatch) }, singleLine = true, shape = Style.control)
        OutlinedTextField(date, { if (it.length <= CatalogLimits.Date) date = it }, Modifier.fillMaxWidth(),
            enabled = !state.busy, label = { Text(Copy.stockRoastDate) }, singleLine = true, shape = Style.control,
            isError = !validDate && date.length == CatalogLimits.Date)
        if (!validDate) Text(Copy.stockDateInvalid, color = MaterialTheme.colorScheme.error)
    }
    PairLine(Copy.afterStock, if (remaining >= 0) remaining.toString() + Copy.bags else Copy.unavailable)
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        OutlinedButton(state::closeStock, enabled = !state.busy, shape = Style.control) { Text(Copy.closedStock) }
        Button({ state.adjustStock(sku, delta, reason.trim(), batch, date) }, Modifier.weight(1f), enabled = allowed,
            shape = Style.control) { Text(Copy.stockSave) }
    }
    if (state.error != null) TextButton({ state.openStock(sku) }, enabled = !state.busy) { Text(Copy.stockRetry) }
    HorizontalDivider(color = Style.border)
    Text(Copy.stockHistory, fontWeight = FontWeight.SemiBold)
    if (ledger.movements.isEmpty()) Caption(Copy.stockEmpty)
    if (!showHistory && ledger.movements.size > RecentMovements) {
        TextButton({ showHistory = true }) { Text(Copy.seeAll) }
    }
    val entries = if (showHistory) ledger.movements else ledger.movements.take(RecentMovements)
    LazyColumn(Modifier.fillMaxWidth().heightIn(max = 320.dp), verticalArrangement = Arrangement.spacedBy(Style.gap)) {
        items(entries, key = { it.id }) { event ->
            PairLine(stockLabels[event.reason] ?: event.reason, event.quantityDelta.toString() + Copy.bags)
            Caption(localTime(event.at) + Copy.gap + event.operator)
        }
    }
}
