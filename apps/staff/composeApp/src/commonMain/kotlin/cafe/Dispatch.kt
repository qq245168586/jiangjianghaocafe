package cafe

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

// This role never mounts Dashboard or any of the commerce navigation destinations.
@Composable internal fun DispatchBoard(state: WorkspaceController, user: User) {
    val focus = LocalFocusManager.current
    val order = state.detail
    val queue = state.data.orders
    val listState = rememberLazyListState()
    var query by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf<OrderStatus?>(OrderStatus.TO_SHIP) }
    Column(Modifier.widthIn(max = 800.dp).fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp).heightIn(min = 54.dp),
            verticalAlignment = Alignment.CenterVertically) {
            if (order == null) {
                Spacer(Modifier.size(28.dp).brandMark(Brand.caramel))
                Text(Copy.brand, Modifier.weight(1f).padding(start = 8.dp), fontWeight = FontWeight.Bold,
                    fontSize = 17.sp, maxLines = 1)
                Text(user.name, style = MaterialTheme.typography.bodySmall, color = Style.muted)
            } else {
                TextButton({ focus.clearFocus(); state.close() }, Modifier.testTag(A11y.DispatchBack),
                    enabled = !state.busy, contentPadding = PaddingValues(3.dp)) {
                    Symbol(Glyph.ChevronLeft, size = 18)
                    Text(Copy.back)
                }
                Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    val loaded = state.payment?.orderId == order.id && !state.busy
                    Text(Copy.orderDetail, if (loaded) Modifier.testTag(A11y.DispatchLoaded) else Modifier,
                        fontWeight = FontWeight.SemiBold)
                }
            }
            TextButton(state::refresh, Modifier.width(50.dp), enabled = !state.busy,
                contentPadding = PaddingValues(1.dp)) { Text(Copy.refresh, fontSize = 13.sp) }
            if (order == null) TextButton(state::signOut, Modifier.testTag(A11y.Logout).width(42.dp),
                enabled = !state.busy, contentPadding = PaddingValues(1.dp)) {
                Text(Copy.logout, fontSize = 13.sp, color = Style.muted)
            }
        }
        Box(Modifier.fillMaxWidth().height(2.dp)) {
            if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        }
        state.error?.let { problem ->
            Row(Modifier.fillMaxWidth().padding(horizontal = Style.gutter),
                verticalAlignment = Alignment.CenterVertically) {
                Text(problem, Modifier.weight(1f), color = MaterialTheme.colorScheme.error)
                TextButton(state::refresh, enabled = !state.busy) { Text(Copy.dispatchRetry) }
            }
        }
        val insets = PaddingValues(horizontal = Style.gutter, vertical = 10.dp)
        if (order != null) {
            LazyColumn(Modifier.fillMaxSize(), contentPadding = insets) {
                item(key = order.id) { Detail(state, user, order) }
            }
        } else {
            val rows = queue.filter { row ->
                (filter == null || row.status == filter) && matches(query, row.id, row.customerName,
                    row.salesName, row.trackingNo.orEmpty(), row.items.joinToString { it.name })
            }
            LazyColumn(Modifier.fillMaxSize(), state = listState, contentPadding = insets,
                verticalArrangement = Arrangement.spacedBy(Style.gap)) {
                item { DispatchSummary(queue) }
                item { Lookup(Copy.dispatchQuery, query) { query = it; listState.requestScrollToItem(0) } }
                item { DispatchFilters(filter) { focus.clearFocus(); filter = it; listState.requestScrollToItem(0) } }
                if (rows.isEmpty() && !state.busy && state.error == null) item {
                    val done = filter == OrderStatus.TO_SHIP && query.isBlank()
                    Column(Modifier.fillMaxWidth().padding(vertical = 28.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Symbol(if (done) Glyph.CircleCheck else Glyph.Search, Style.muted, 32)
                        Caption(if (done) Copy.dispatchDone else Copy.dispatchNone)
                        TextButton({ query = ""; filter = null; focus.clearFocus(); listState.requestScrollToItem(0) }) { Text(Copy.dispatchViewAll) }
                    }
                }
                items(rows, key = { it.id }) { row ->
                    DispatchRow(row) { focus.clearFocus(); state.openOrder(row.id) }
                }
            }
        }
    }
}

@Composable private fun DispatchSummary(orders: List<Order>) {
    val pending = orders.filter { it.status == OrderStatus.TO_SHIP }
    val bags = pending.sumOf { it.items.sumOf { line -> line.quantity.toLong() } }
    Box(Modifier.fillMaxWidth().clip(Style.panel).background(Brand.espresso)) {
        Box(Modifier.matchParentSize()) { Mountains() }
        Box(Modifier.matchParentSize().background(Brush.horizontalGradient(
            listOf(Brand.espresso, Brand.espresso.copy(.86f), Brand.espresso.copy(.6f)))))
        Column(Modifier.fillMaxWidth().padding(18.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Symbol(Glyph.Truck, Brand.ginger, 22)
                Text(Copy.dispatchDesk, Modifier.testTag(A11y.Dispatch).weight(1f).padding(start = 9.dp),
                    color = Brand.milk, fontWeight = FontWeight.SemiBold, fontSize = 19.sp)
                Text(Copy.dispatchRole, color = Style.pale, fontSize = 12.sp)
            }
            Spacer(Modifier.height(14.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                val figures = listOf(
                    Copy.dispatchPick to pending.size,
                    Copy.dispatchBags to bags,
                    Copy.dispatchSent to orders.count { it.status == OrderStatus.SHIPPED },
                )
                figures.forEachIndexed { i, (label, count) ->
                    Column {
                        Text(count.toString(), fontSize = 24.sp, fontWeight = FontWeight.Bold,
                            color = if (i == 0) Brand.ginger else Brand.milk)
                        Text(label, fontSize = 12.sp, color = Style.pale, lineHeight = 18.sp)
                    }
                }
            }
        }
    }
}

@Composable private fun DispatchFilters(current: OrderStatus?, choose: (OrderStatus?) -> Unit) {
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf(OrderStatus.TO_SHIP, null, OrderStatus.UNPAID, OrderStatus.SHIPPED,
            OrderStatus.COMPLETED, OrderStatus.CLOSED).forEach { status ->
            val title = when (status) {
                null -> Copy.everyStatus
                OrderStatus.TO_SHIP -> Copy.shipFilter
                else -> Copy.status(status)
            }
            val active = current == status
            val base = if (status == null) Modifier.testTag(A11y.DispatchAll) else Modifier
            Text(title, base.semantics { selected = active }.clip(CircleShape)
                .background(if (active) Brand.espresso else Color.White)
                .clickable { choose(status) }.padding(horizontal = 13.dp, vertical = 10.dp),
                color = if (active) Brand.milk else Style.muted, fontSize = 13.sp, lineHeight = 18.sp)
        }
    }
}

@Composable private fun DispatchRow(order: Order, open: () -> Unit) {
    Column(Modifier.testTag(A11y.DispatchRow).fillMaxWidth().clip(Style.panel)
        .background(Color.White).clickable(onClick = open).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(order.customerName, Modifier.weight(1f).padding(end = 10.dp),
                fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (order.status == OrderStatus.TO_SHIP) {
                Badge(Copy.received, positive = true)
                Spacer(Modifier.width(5.dp))
            }
            StatusLabel(order.status)
        }
        val lines = order.items.joinToString(Copy.gap) { line ->
            listOfNotNull(line.name, line.specName?.takeIf { it.isNotBlank() }).joinToString(Copy.gap) +
                Copy.itemMark + line.quantity + Copy.bags
        }
        Text(lines, color = Style.muted, maxLines = 2, overflow = TextOverflow.Ellipsis, fontSize = 13.sp)
        HorizontalDivider(color = Style.border)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(order.id, color = Style.muted, style = MaterialTheme.typography.labelMedium)
                Text(order.salesName + Copy.gap + localTime(order.createdAt),
                    color = Style.muted, style = MaterialTheme.typography.bodySmall)
            }
            Text(money(order.totalFen), fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.width(6.dp))
            Symbol(Glyph.ChevronRight, Style.muted, 15)
        }
    }
}
