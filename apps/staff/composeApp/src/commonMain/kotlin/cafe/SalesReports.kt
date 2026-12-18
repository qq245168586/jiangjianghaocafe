package cafe

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.ExperimentalTime
import kotlin.time.Instant

private val periods = mapOf(7 to Copy.weekRange, 14 to Copy.fortnightRange, 30 to Copy.monthRange)
private val exportLabels = mapOf(ExportKind.SALES to Copy.exportNet, ExportKind.ORDERS to Copy.exportOrders, ExportKind.INVOICES to Copy.exportBills)
private val settled = setOf(OrderStatus.TO_SHIP,OrderStatus.SHIPPED,OrderStatus.COMPLETED)
private const val DayLength = 10
private const val DatePart = 5
private const val Factor = 94
private const val TrendHeight = 106

@OptIn(ExperimentalTime::class)
internal fun paidDays(orders: List<Order>, window: Int, now: String? = null): Map<String,Long> {
    val period = ReportPeriod.endingAt(now,window)
    val start = Instant.parse(period.from + "T00:00:00Z")
    val rows = (0 until window).associate { (start + it.days).toString().take(DayLength) to 0L }.toMutableMap()
    val current = now?.let { Instant.parse(it) } ?: kotlin.time.Clock.System.now()
    for (order in orders) {
        if (order.status !in settled) continue
        val whenPlaced = runCatching { Instant.parse(order.createdAt) }.getOrNull() ?: continue
        if (whenPlaced > current) continue
        val day = (whenPlaced + 8.hours).toString().take(DayLength)
        rows[day]?.let { rows[day] = it + order.totalFen }
    }
    return rows
}

@Composable internal fun OrderTrend(orders: List<Order>, go: (OrderStatus?) -> Unit) {
    var window by remember { mutableIntStateOf(periods.keys.first()) }
    val points = remember(orders,window) { paidDays(orders,window) }
    var selected by remember(points) { mutableStateOf(points.keys.last()) }
    val peak = points.values.maxOrNull()?.coerceAtLeast(1L) ?: 1L
    Panel {
        PairLine(Copy.grossTrend,compactMoney(points.values.sum()),Brand.caramel)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement=Arrangement.spacedBy(5.dp)) {
            periods.forEach { (size,label) ->
                FilterChip(size==window,{window=size},{Text(label)})
            }
        }
        Row(Modifier.fillMaxWidth().height(TrendHeight.dp),verticalAlignment=Alignment.Bottom) {
            points.forEach { (day,amount) ->
                Box(Modifier.weight(1f).fillMaxHeight().clickable { selected=day },contentAlignment=Alignment.BottomCenter) {
                    Box(Modifier.fillMaxWidth(.72f).height((3 + Factor * (amount.toDouble() / peak)).dp)
                        .clip(Style.pill).background(if (selected==day) Brand.espresso else Brand.ginger))
                }
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement=Arrangement.SpaceBetween) {
            Caption(points.keys.first().drop(DatePart))
            Text(selected.drop(DatePart) + Copy.gap + compactMoney(points.getValue(selected)),fontSize=13.sp)
            Caption(points.keys.last().drop(DatePart))
        }
        Caption(Copy.grossHelp)
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
            listOf(OrderStatus.UNPAID,OrderStatus.TO_SHIP).forEach { status ->
                TextButton({go(status)}) { Text(Copy.status(status) + Copy.separator + orders.count { it.status==status }) }
            }
        }
    }
}

@Composable internal fun SalesReports(state: WorkspaceController, user: User, api: ManagementApi, select: (String) -> Unit) {
    var period by remember { mutableStateOf(ReportPeriod.endingAt()) }
    var draft by remember { mutableStateOf(period) }
    var rows by remember { mutableStateOf(state.data.reports) }
    var saved by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val task = remember { Task(scope) }
    fun query(value: ReportPeriod) {
        task.run {
            val found = api.report(value)
            rows = found
            period = value
            draft = value
            saved = null
        }
    }
    LaunchedEffect(state.refreshId) { query(period) }
    Column(verticalArrangement=Arrangement.spacedBy(Style.gap)) {
        Panel {
            Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                periods.forEach { (size,label) ->
                    val range = ReportPeriod.endingAt(days=size)
                    FilterChip(range==period,{ query(range) },{ Text(label) }, enabled=!task.busy)
                }
            }
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(draft.from,{draft=draft.copy(from=it)},Modifier.weight(1f),enabled=!task.busy,
                    singleLine=true,label={Text(Copy.dateFrom)},shape=Style.control)
                OutlinedTextField(draft.to,{draft=draft.copy(to=it)},Modifier.weight(1f),enabled=!task.busy,
                    singleLine=true,label={Text(Copy.dateTo)},shape=Style.control)
            }
            Caption(if (draft.isValid()) Copy.dateTip else Copy.badDates)
            Button({ query(draft) },Modifier.fillMaxWidth(),enabled=draft.isValid()&&!task.busy,shape=Style.control) { Text(Copy.runReport) }
            TaskFeedback(task)
        }
        Panel {
            Text(Copy.netSummary,color=Style.muted)
            Text(compactMoney(rows.sumOf { it.netFen }),fontSize=26.sp,fontWeight=FontWeight.Bold,color=Brand.espresso)
            Caption(period.from + Copy.gap + period.to)
            PairLine(Copy.paidOrders,rows.sumOf { it.paidOrders }.toString())
            PairLine(Copy.volume,weight(rows.sumOf { it.netGrams }))
            Caption(Copy.netHelp)
        }
        rows.sortedByDescending { it.netFen }.forEach { row ->
            Panel(onClick={select(row.salesId)}) {
                PairLine(row.salesName,compactMoney(row.netFen),Brand.caramel)
                Caption(Copy.ordersPlaced + Copy.separator + row.placed + Copy.gap + Copy.paidOrders + Copy.separator + row.paidOrders)
                Caption(Copy.clients + Copy.separator + row.buyers + Copy.gap + Copy.orderAverage + Copy.separator + compactMoney(row.averageFen))
                PairLine(weight(row.netGrams),Copy.quickOrders + Copy.separator + Copy.more)
            }
        }
        Panel {
            Text(Copy.reportExport,fontWeight=FontWeight.SemiBold)
            Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                user.role.exports().forEach { kind ->
                    OutlinedButton({
                        saved=null
                        task.run {
                            val content=api.export(period,kind)
                            val name=listOf(kind.name,period.from,period.to).joinToString("-") + ".csv"
                            val host=StaffFiles.host
                            if(host==null) task.warning=Copy.photoFailure
                            else host.export(name,content) { ok -> saved = if (ok) Copy.savedCSV else Copy.photoFailure }
                        }
                    },enabled=!task.busy && draft==period, shape=Style.control) {
                        Text(exportLabels.getValue(kind))
                    }
                }
            }
            saved?.let { Caption(it) }
        }
    }
}
