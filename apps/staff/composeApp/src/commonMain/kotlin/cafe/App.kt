package cafe

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

private const val PollMs = 4_000L
private const val RecentOrders = 5

@Composable fun App() {
    val scope = rememberCoroutineScope()
    val transport = remember { newTransport() }
    val state = remember { WorkspaceController(StaffApi(API_ORIGIN, transport), scope) }
    DisposableEffect(transport) { onDispose { transport.close() } }
    LaunchedEffect(state.user?.id) {
        while (state.user != null) {
            delay(PollMs)
            state.poll()
        }
    }
    ManagementScreen(state, API_ORIGIN.isNotEmpty())
}

@Composable internal fun ManagementScreen(state: WorkspaceController, configured: Boolean) {
    MaterialTheme(colorScheme = Style.palette) {
        Surface(Modifier.fillMaxSize(), color = Style.canvas) {
            Box(Modifier.safeDrawingPadding().imePadding(), contentAlignment = Alignment.TopCenter) {
                val user = state.user
                if (user == null) SignIn(state, configured) else Dashboard(state, user)
            }
        }
    }
}

@Composable private fun SignIn(state: WorkspaceController, configured: Boolean) {
    var account by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    Column(Modifier.widthIn(max = 500.dp).fillMaxSize().verticalScroll(rememberScrollState())
        .padding(horizontal = Style.gutter, vertical = 32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.fillMaxWidth().background(Brand.espresso, Style.panel)
            .padding(horizontal = 24.dp, vertical = 34.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Spacer(Modifier.size(52.dp).brandMark(Brand.ginger))
            Column {
                Text(Copy.brand, color = Brand.milk, style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                Text(Copy.slogan, Modifier.padding(top = 4.dp), color = Brand.ginger,
                    style = MaterialTheme.typography.bodyMedium, letterSpacing = 2.sp)
            }
        }
        Spacer(Modifier.height(28.dp))
        Column(Modifier.fillMaxWidth().background(Color.White, Style.panel).padding(Style.gutter),
            verticalArrangement = Arrangement.spacedBy(Style.gap)) {
            Text(Copy.welcome, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            OutlinedTextField(account, { account = it }, Modifier.fillMaxWidth(), singleLine = true, enabled = !state.busy,
                label = { Text(Copy.account) }, shape = Style.control)
            OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), singleLine = true, enabled = !state.busy,
                visualTransformation = PasswordVisualTransformation(), label = { Text(Copy.password) }, shape = Style.control)
            if (!configured) Caption(Copy.unconfigured)
            state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Button(onClick = { state.login(account, password); password = "" },
                enabled = !state.busy && account.isNotBlank() && password.isNotBlank() && configured,
                modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), shape = Style.control) {
                Text(Copy.signIn, style = MaterialTheme.typography.titleMedium)
            }
        }
        Spacer(Modifier.weight(1f))
        Text(Copy.company, Modifier.padding(top = 30.dp), color = Style.muted,
            style = MaterialTheme.typography.bodySmall)
    }
}

@Composable private fun Dashboard(state: WorkspaceController, user: User) {
    val detail = state.detail
    val profile = state.profile
    val rootPage = detail == null && profile == null && !state.registering
    val records = state.data.forSales(state.owner)
    Column(Modifier.widthIn(max = 800.dp).fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = Style.gutter),
            verticalAlignment = Alignment.CenterVertically) {
            if (rootPage) {
                Spacer(Modifier.size(28.dp).brandMark(Brand.caramel))
                Spacer(Modifier.width(8.dp))
            } else TextButton(onClick = state::close, enabled = !state.busy) { Text(Copy.back) }
            Text(user.name, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold)
            TextButton(onClick = state::refresh, enabled = !state.busy) { Text(Copy.refresh) }
            if (rootPage) TextButton(onClick = state::signOut, enabled = !state.busy) { Text(Copy.logout) }
        }
        if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        state.error?.let { Text(it, Modifier.padding(horizontal = Style.gutter), color = MaterialTheme.colorScheme.error) }
        key(state.section, state.registering, detail?.id, profile?.id, state.owner) {
            LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(Style.gutter),
                verticalArrangement = Arrangement.spacedBy(Style.gap)) {
                when {
                    state.registering -> item { Registration(state.data.staff, user, state.busy, state::register) }
                    detail != null -> item { Detail(state, user, detail) }
                    profile != null -> {
                        item { Profile(state, user, profile) }
                        items(state.data.orders.filter { it.customerId == profile.id }) { OrderCard(it, state::openOrder) }
                    }
                    else -> {
                        if (user.role == Role.ADMIN && state.section != Section.Messages) {
                            item { ScopeFilter(state) }
                        }
                        when (state.section) {
                            Section.Overview -> {
                                item { Overview(user, records) }
                                item { Text(Copy.recent, style = MaterialTheme.typography.titleMedium) }
                                items(records.orders.take(RecentOrders)) { OrderCard(it, state::openOrder) }
                            }
                            Section.Orders -> {
                                if (records.orders.isEmpty()) item { Caption(Copy.empty) }
                                items(records.orders) { OrderCard(it, state::openOrder) }
                            }
                            Section.Customers -> {
                                item { Button(onClick = { state.registering = true }, enabled = !state.busy) { Text(Copy.register) } }
                                if (records.customers.isEmpty()) item { Caption(Copy.empty) }
                                items(records.customers) { row ->
                                    Panel(onClick = { state.openCustomer(row) }) {
                                        PairLine(row.name, Copy.more)
                                        Caption(Copy.currentSales + Copy.separator + row.salesName)
                                    }
                                }
                            }
                            Section.Messages -> {
                                if (state.data.messages.isEmpty()) item { Caption(Copy.empty) }
                                items(state.data.messages) { message ->
                                    Panel(onClick = { state.openOrder(message.orderId) }) {
                                        PairLine(message.customerName, money(message.totalFen))
                                        Caption(Copy.newOrder + Copy.gap + message.orderId)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        if (rootPage) Row(Modifier.fillMaxWidth().background(Color.White)) {
            Section.entries.forEach { item ->
                TextButton({ state.section = item }, Modifier.weight(1f), enabled = !state.busy) {
                    val active = item == state.section
                    Text(Copy.title(item), color = if (active) Brand.caramel else Style.muted,
                        fontWeight = if (active) FontWeight.Bold else FontWeight.Normal)
                }
            }
        }
    }
}

@Composable private fun Overview(user: User, records: Workspace) {
    Column(Modifier.fillMaxWidth().background(Brand.espresso, Style.panel).padding(Style.gutter),
        verticalArrangement = Arrangement.spacedBy(Style.gap)) {
        Text(if (user.role == Role.ADMIN) Copy.team else Copy.own, color = Brand.milk,
            style = MaterialTheme.typography.titleMedium)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            for (status in listOf(OrderStatus.UNPAID, OrderStatus.TO_SHIP, OrderStatus.SHIPPED)) {
                Column {
                    Text(records.orders.count { it.status == status }.toString(),
                        style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold,
                        color = if (status == OrderStatus.TO_SHIP) Brand.ginger else Brand.milk)
                    Text(Copy.status(status), color = Style.pale, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
    }
}

@Composable private fun ScopeFilter(state: WorkspaceController) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(state.owner == null, { state.owner = null }, { Text(Copy.all) })
        state.data.staff.forEach { person ->
            FilterChip(state.owner == person.id, { state.owner = person.id }, { Text(person.name) })
        }
    }
}
