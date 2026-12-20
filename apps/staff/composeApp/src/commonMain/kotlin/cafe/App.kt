package cafe

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

private const val PollMs = 15_000L
private const val RecentOrders = 3
internal object A11y {
    const val Account = "staff-account"
    const val Password = "staff-password"
    const val Submit = "staff-submit"
    const val Logout = "staff-logout"
    const val Back = "staff-back"
    const val Hero = "overview-sales"
    const val Alerts = "staff-notifications"
    const val RequestAlerts = "staff-request-alerts"
    const val Dispatch = "dispatch-desk"
    const val DispatchAll = "dispatch-all"
    const val DispatchRow = "dispatch-order"
    const val DispatchBack = "dispatch-back"
    const val DispatchLoaded = "dispatch-loaded"
    fun tab(section: Section) = "nav-" + section.name
}

@Composable fun App() {
    StaffSession(API_ORIGIN)
}

@Composable internal fun StaffSession(origin: String) {
    val scope = rememberCoroutineScope()
    val transport = remember { newTransport() }
    val state = remember(origin, transport) { WorkspaceController(StaffApi(origin, transport), scope, origin) }
    DisposableEffect(transport) { onDispose { transport.close() } }
    LaunchedEffect(state) { state.restore() }
    LaunchedEffect(state, state.user?.id) {
        while (state.user != null) {
            delay(PollMs)
            state.poll()
        }
    }
    ManagementScreen(state, origin.isNotEmpty())
}

@Composable internal fun ManagementScreen(state: WorkspaceController, configured: Boolean) {
    MaterialTheme(colorScheme = Style.palette) {
        Surface(Modifier.fillMaxSize(), color = Style.canvas) {
            Box(Modifier.safeDrawingPadding().imePadding(), contentAlignment = Alignment.TopCenter) {
                val user = state.user
                if (state.restoring) CircularProgressIndicator()
                else if (user == null) SignIn(state, configured) else key(user.id, user.role) {
                    if (user.ordersOnly) DispatchBoard(state, user) else OrderAlerts(state) {
                        CompositionLocalProvider(LocalCatalogApi provides state.management) { Dashboard(state, user) }
                    }
                }
            }
        }
    }
}

internal interface LoginInputHost {
    @Composable fun Fields(origin: String, busy: Boolean, clear: Boolean,
        changed: (String, String, Boolean) -> Unit, submit: () -> Unit)
    fun save(origin: String, account: String, password: String)
}

// Installed by the iOS host. Only the visible login form owns a draft.
internal var loginInputHost: LoginInputHost? = null

@Composable private fun SignIn(state: WorkspaceController, configured: Boolean) {
    var account by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var reveal by remember { mutableStateOf(false) }
    var rememberLogin by remember { mutableStateOf(false) }
    val fields = loginInputHost
    val focus = LocalFocusManager.current
    val typing = WindowInsets.ime.getBottom(LocalDensity.current) > 0
    val enabled = !state.busy && account.isNotBlank() && password.isNotBlank() && configured
    val signIn = {
        if (enabled) {
            focus.clearFocus()
            state.login(account, password, if (rememberLogin && fields != null) fields::save else null)
            password = ""
            reveal = false
        }
    }
    Column(Modifier.widthIn(max = 520.dp).fillMaxSize().verticalScroll(rememberScrollState())
        .padding(horizontal = 22.dp, vertical = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.fillMaxWidth().height(if (typing) 104.dp else 215.dp).clip(Style.panel)
            .background(Brush.horizontalGradient(listOf(Brand.espresso, Style.dusk)))) {
            Box(Modifier.matchParentSize()) { Mountains() }
            Box(Modifier.matchParentSize().background(Brush.horizontalGradient(
                listOf(Brand.espresso.copy(.82f), Brand.espresso.copy(.4f), Color.Transparent))))
            if (typing) Row(Modifier.align(Alignment.CenterStart).padding(20.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Spacer(Modifier.size(36.dp).brandMark(Brand.ginger))
                Text(Copy.brand, color = Brand.milk, fontSize = 21.sp, fontWeight = FontWeight.Bold)
            } else Column(Modifier.padding(24.dp)) {
                Spacer(Modifier.size(45.dp).brandMark(Brand.ginger))
                Spacer(Modifier.height(11.dp))
                Text(Copy.brand, color = Brand.milk, fontWeight = FontWeight.Bold, fontSize = 25.sp)
                Text(Copy.brandCaption, color = Style.pale, letterSpacing = 2.sp, fontSize = 10.sp)
                Spacer(Modifier.weight(1f))
                Text(Copy.slogan, color = Brand.ginger, fontWeight = FontWeight.Medium, letterSpacing = 3.sp)
            }
        }
        Spacer(Modifier.height(if (typing) 14.dp else 36.dp))
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(Copy.welcome, fontSize = 24.sp, fontWeight = FontWeight.Bold)
            if (fields != null) {
                fields.Fields(state.origin, state.busy, password.isEmpty(), { name, secret, save ->
                    account = name
                    password = secret
                    rememberLogin = save
                }, signIn)
            } else {
                OutlinedTextField(account, { account = it }, Modifier.testTag(A11y.Account).fillMaxWidth(), singleLine = true,
                    enabled = !state.busy, leadingIcon = { Symbol(Glyph.UserRound, Style.muted) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, autoCorrectEnabled = false, imeAction = ImeAction.Next),
                    keyboardActions = KeyboardActions(onNext = { focus.moveFocus(FocusDirection.Next) }),
                    label = { Text(Copy.account) }, shape = Style.control)
                OutlinedTextField(password, { password = it }, Modifier.testTag(A11y.Password).fillMaxWidth(), singleLine = true,
                    enabled = !state.busy, leadingIcon = { Symbol(Glyph.LockKeyhole, Style.muted) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { signIn() }),
                    visualTransformation = if (reveal) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        IconButton(onClick = { reveal = !reveal }, modifier = Modifier.semantics {
                            contentDescription = if (reveal) Copy.hidePassword else Copy.showPassword
                        }) { Symbol(if (reveal) Glyph.EyeOff else Glyph.Eye, Style.muted) }
                    }, label = { Text(Copy.password) }, shape = Style.control)
            }
            if (!configured) Caption(Copy.unconfigured)
            state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Spacer(Modifier.height(2.dp))
            Button(onClick = signIn, enabled = enabled, colors = ButtonDefaults.buttonColors(
                disabledContainerColor = Brand.espresso.copy(.65f), disabledContentColor = Color.White),
                modifier = Modifier.testTag(A11y.Submit).fillMaxWidth().heightIn(min = 55.dp), shape = Style.control) {
                Text(if (state.busy) Copy.loginBusy else Copy.signIn, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        Spacer(Modifier.weight(1f))
        Text(Copy.company, Modifier.padding(top = 36.dp), color = Style.muted,
            style = MaterialTheme.typography.bodySmall)
    }
}

private val menu = linkedMapOf(Section.Overview to Glyph.LayoutGrid, Section.Orders to Glyph.ClipboardList,
    Section.Customers to Glyph.Store, Section.Catalog to Glyph.Bean, Section.Messages to Glyph.Bell)

@Composable private fun Dashboard(state: WorkspaceController, user: User) {
    // A retiring lazy list must keep the same section and item keys until it is disposed.
    val section = state.section
    val registering = state.registering
    val detail = state.detail
    val profile = state.profile
    var beanId by remember { mutableStateOf<String?>(null) }
    val bean = state.data.catalog.firstOrNull { it.id == beanId }
    var status by remember { mutableStateOf<OrderStatus?>(null) }
    var query by remember { mutableStateOf("") }
    var unread by remember { mutableStateOf(false) }
    var ranking by remember { mutableStateOf(false) }
    var team by remember { mutableStateOf(false) }
    val api = state.management
    var categoryId by remember { mutableStateOf<String?>(null) }
    val category = state.categories.firstOrNull { it.id == categoryId }
    val facets = remember(category, state.data.catalog) {
        category?.let { CategoryFilters(it, state.data.catalog) }
    }
    var selected by remember(categoryId) { mutableStateOf<AttributeSelection>(emptyMap()) }
    var expanded by remember(categoryId) { mutableStateOf(true) }
    val active = remember(facets, selected) { facets?.available(selected).orEmpty() }
    LaunchedEffect(section, api, state.refreshId) {
        if (section == Section.Catalog && api != null) state.fetchCategories()
    }
    LaunchedEffect(state.categories) {
        if (state.categories.none { it.id == categoryId }) categoryId = null
    }
    LaunchedEffect(detail?.id) {
        if (detail != null) {
            ranking = false
            beanId = null
            team = false
        }
    }
    val focus = LocalFocusManager.current
    val rootPage = detail == null && profile == null && !registering && bean == null && !ranking && !team
    val records = state.data.forSales(state.owner)
    fun go(destination: Section, filter: OrderStatus? = null) {
        focus.clearFocus()
        query = ""
        unread = false
        status = filter
        ranking = false
        team = false
        beanId = null
        state.section = destination
    }
    val title = when {
        registering -> Copy.register
        detail != null -> Copy.orderDetail
        profile != null -> Copy.clientDetail
        bean != null -> Copy.catalogDetail
        team -> Copy.teamManage
        ranking -> Copy.reportsTitle
        section == Section.Overview -> if (user.role == Role.ADMIN) Copy.team else Copy.own
        section == Section.Catalog -> if (user.role == Role.ADMIN) Copy.manageBeans else Copy.catalogSales
        section == Section.Orders -> if (user.role == Role.ADMIN) Copy.teamOrder else Copy.ownOrder
        section == Section.Customers -> Copy.quickCustomers
        else -> Copy.allUnread + Copy.separator + records.messages.count { !it.read }
    }
    Column(Modifier.widthIn(max = 800.dp).fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 13.dp).heightIn(min = 54.dp),
            verticalAlignment = Alignment.CenterVertically) {
            if (rootPage) {
                Spacer(Modifier.width(5.dp))
                Spacer(Modifier.size(27.dp).brandMark(Brand.caramel))
                Spacer(Modifier.width(9.dp))
                Text(Copy.brand, fontWeight = FontWeight.Bold, fontSize = 17.sp, modifier = Modifier.weight(1f))
                Text(user.name, color = Style.muted, style = MaterialTheme.typography.bodySmall)
            } else {
                TextButton(onClick = { focus.clearFocus(); ranking = false; team = false; beanId = null; state.close() },
                    enabled = !state.busy, modifier = Modifier.testTag(A11y.Back), contentPadding = PaddingValues(2.dp)) {
                    Symbol(Glyph.ChevronLeft, size = 18)
                    Text(Copy.back)
                }
                Text(title, Modifier.weight(1f), textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                    fontWeight = FontWeight.SemiBold)
            }
            TextButton(onClick = state::refresh, enabled = !state.busy, modifier = Modifier.width(50.dp),
                contentPadding = PaddingValues(1.dp)) { Text(Copy.refresh, fontSize = 13.sp) }
            if (rootPage) TextButton(onClick = state::signOut, enabled = !state.busy,
                contentPadding = PaddingValues(1.dp), modifier = Modifier.testTag(A11y.Logout).width(40.dp)) { Text(Copy.logout, fontSize = 13.sp, color = Style.muted) }
        }
        Box(Modifier.fillMaxWidth().height(2.dp)) {
            if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        }
        state.error?.let { Text(it, Modifier.padding(horizontal = Style.gutter), color = MaterialTheme.colorScheme.error) }
        key(section, registering, detail?.id, profile?.id, beanId, ranking, team, state.owner) {
            val listState = rememberLazyListState()
            // A fresh list already starts at the top. Only reset it on a filter edit.
            fun search(value: String) {
                query = value
                listState.requestScrollToItem(0)
            }
            LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = listState,
                contentPadding = PaddingValues(horizontal = Style.gutter, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(Style.gap)) {
                when {
                    registering -> item { Registration(state.data.staff, user, state.busy, state::register) }
                    detail != null -> item { Detail(state, user, detail) }
                    profile != null -> {
                        item { Profile(state, user, profile) }
                        val history = state.data.orders.filter { it.customerId == profile.id }
                        item { Caption(Copy.customerSales + Copy.gap + history.size) }
                        items(history, key = { it.id }) { OrderCard(it, state::openOrder) }
                    }
                    bean != null -> item { BeanScreen(state, user, bean) }
                    team && user.role == Role.ADMIN && api != null -> item {
                        TeamManager(state, api) { id -> state.owner = id; go(Section.Customers) }
                    }
                    ranking -> item {
                        if (api == null) Performance(state.data) { id -> state.owner = id; go(Section.Orders) }
                        else SalesReports(state, user, api) { id ->
                            if (user.role == Role.ADMIN) state.owner = id
                            go(Section.Orders)
                        }
                    }
                    else -> {
                        item {
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text(title, fontSize = 22.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                                if (section == Section.Customers) Button(onClick = { state.registering = true },
                                    shape = Style.control, enabled = !state.busy) { Text(Copy.register) }
                                if (section == Section.Catalog && user.role == Role.ADMIN)
                                    NewBeanAction(state) { beanId = it; query = ""; categoryId = null }
                                if (section == Section.Messages) FilterChip(unread, {
                                    unread = !unread
                                    listState.requestScrollToItem(0)
                                }, { Text(Copy.readFilter) })
                                if (section == Section.Overview) Caption(if (user.role == Role.ADMIN) Copy.userAdmin else Copy.userSales)
                            }
                        }
                        if (user.role == Role.ADMIN && section in setOf(Section.Overview,Section.Orders,Section.Customers))
                            item { ScopeFilter(state) }
                        when (section) {
                            Section.Overview -> {
                                item { Overview(user, records) }
                                item {
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                                        Shortcut(Glyph.Store, Copy.quickCustomers) { go(Section.Customers) }
                                        Shortcut(Glyph.ClipboardList, Copy.quickOrders) { go(Section.Orders) }
                                        Shortcut(Glyph.Truck, Copy.quickShipping) { go(Section.Orders, OrderStatus.TO_SHIP) }
                                        Shortcut(Glyph.ChartNoAxesCombined, if (api == null) Copy.teamBoard else Copy.reportsTitle) { ranking = true }
                                    }
                                }
                                if (api != null && user.role == Role.ADMIN) item {
                                    Panel(onClick = { team = true }) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                            Symbol(Glyph.Users, Brand.caramel, 20)
                                            Text(Copy.teamManage, Modifier.weight(1f),fontWeight=FontWeight.SemiBold)
                                            Symbol(Glyph.ChevronRight, Style.muted, 16)
                                        }
                                    }
                                }
                                if (api != null) item { NotificationStatus(compact = true) }
                                item {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(Copy.recent, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                                        Text(Copy.seeAll + Copy.separator + Copy.more, color = Style.muted, fontSize = 13.sp,
                                            modifier = Modifier.clickable { go(Section.Orders) }.padding(6.dp))
                                    }
                                }
                                if (records.orders.isEmpty()) item { Caption(Copy.empty) }
                                items(records.orders.take(RecentOrders), key = { it.id }) { OrderCard(it, state::openOrder) }
                                if (api != null) item { OrderTrend(records.orders) { go(Section.Orders, it) } }
                            }
                            Section.Orders -> {
                                item { Lookup(Copy.orderQuery, query, ::search) }
                                item { OrderFilters(status) { status = it; listState.requestScrollToItem(0) } }
                                val rows = records.orders.filter { row ->
                                    (status == null || row.status == status) && matches(query,
                                        row.id, row.customerName, row.salesName, row.carrier.orEmpty(), row.trackingNo.orEmpty(), row.items.joinToString { it.name })
                                }
                                if (rows.isEmpty()) item { Caption(Copy.empty) }
                                items(rows, key = { it.id }) { OrderCard(it, state::openOrder) }
                            }
                            Section.Customers -> {
                                item { Lookup(Copy.customerQuery, query, ::search) }
                                val rows = records.customers.filter { matches(query, it.name, it.salesName, it.contact) }
                                if (rows.isEmpty()) item { Caption(Copy.empty) }
                                items(rows, key = { it.id }) { row ->
                                    Panel(onClick = { state.openCustomer(row) }) {
                                        PairLine(row.name, Copy.more)
                                        Caption(Copy.currentSales + Copy.separator + row.salesName + Copy.gap + row.contact)
                                    }
                                }
                            }
                            Section.Catalog -> {
                                item { Lookup(Copy.productQuery, query, ::search) }
                                item { CategoryFilter(state, categoryId) {
                                    categoryId = it
                                    listState.requestScrollToItem(0)
                                } }
                                if (facets != null && facets.groups.isNotEmpty()) item {
                                    CatalogFilterControls(facets.groups, active, expanded, { expanded = !expanded }) {
                                        selected = it
                                    }
                                }
                                val rows = state.data.catalog.filter { row ->
                                    (facets?.accepts(row.id, active) ?: (categoryId == null)) && row.matchesCatalog(query)
                                }
                                if (rows.isEmpty()) item { Caption(Copy.empty) }
                                items(rows, key = { it.id }) { row -> BeanRow(row) { beanId = row.id } }
                            }
                            Section.Messages -> {
                                if (api != null) item { NotificationStatus(compact = false) }
                                val rows = records.messages.filter { !unread || !it.read }
                                if (rows.isEmpty()) item { Caption(Copy.empty) }
                                items(rows, key = { it.id }) { message ->
                                    Panel(onClick = { state.openMessage(message) }) {
                                        PairLine(message.customerName, money(message.totalFen))
                                        Caption(Copy.newOrder + Copy.gap + message.orderId)
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text(localTime(message.createdAt), color = Style.muted, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                            Badge(if (message.read) Copy.readMessage else Copy.newMessage, false, message.read)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        if (rootPage) Row(Modifier.fillMaxWidth().background(Color.White)) {
            menu.forEach { (item, icon) ->
                val active = item == section
                val ink = if (active) Brand.caramel else Style.muted
                Column(Modifier.weight(1f).testTag(A11y.tab(item)).clickable(enabled = !state.busy) { go(item) }
                    .padding(vertical = 7.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Box {
                        Symbol(icon, ink, 23)
                        if (item == Section.Messages && state.data.messages.any { !it.read }) {
                            Spacer(Modifier.size(8.dp).align(Alignment.TopEnd).background(Brand.caramel, CircleShape))
                        }
                    }
                    Text(Copy.title(item), color = ink, fontSize = 12.sp,
                        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal)
                }
            }
        }
    }
}

@Composable private fun Overview(user: User, records: Workspace) {
    val reports = records.reports
    val paid = records.orders.filter { it.status in setOf(OrderStatus.TO_SHIP, OrderStatus.SHIPPED, OrderStatus.COMPLETED) }
    val amount = if (reports.isEmpty()) paid.sumOf { it.totalFen } else reports.sumOf { it.netFen }
    val count = if (reports.isEmpty()) paid.size else reports.sumOf { it.paidOrders }
    val buyers = if (reports.isEmpty()) paid.distinctBy { it.customerId }.size else reports.sumOf { it.buyers }
    val grams = if (reports.isEmpty()) paid.sumOf { it.items.sumOf { line -> line.quantity.toLong() * line.weightGrams } }
        else reports.sumOf { it.netGrams }
    Box(Modifier.fillMaxWidth().clip(Style.panel).background(Brush.horizontalGradient(listOf(Brand.espresso, Style.dusk)))) {
        Box(Modifier.matchParentSize()) { Mountains() }
        Box(Modifier.matchParentSize().background(Brush.horizontalGradient(listOf(Brand.espresso,
            Brand.espresso.copy(.62f), Brand.espresso.copy(.12f)))))
        Column(Modifier.fillMaxWidth().padding(horizontal = 21.dp, vertical = 18.dp)) {
            Text(if (reports.isEmpty()) Copy.paidGross else if (user.role == Role.ADMIN) Copy.monthNet else Copy.ownNet,
                color = Brand.milk, fontSize = 14.sp)
            Text(compactMoney(amount), Modifier.testTag(A11y.Hero), color = Brand.ginger, fontWeight = FontWeight.Bold, fontSize = 32.sp,
                lineHeight = 42.sp, maxLines = 1)
            Spacer(Modifier.height(14.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                listOf(Copy.paidOrders to (count.toString() + Copy.units), (if (reports.size > 1) Copy.buyerCount else Copy.clients) to (buyers.toString() + if (reports.size > 1) Copy.buyerUnit else Copy.firms),
                    Copy.volume to weight(grams)).forEach { (name, value) ->
                    Column {
                        Text(name, color = Style.pale, fontSize = 12.sp)
                        Text(value, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                    }
                }
            }
        }
    }
}

@Composable private fun ScopeFilter(state: WorkspaceController) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Choice(Copy.all, state.owner == null) { state.owner = null }
        state.data.staff.forEach { person ->
            Choice(person.name, state.owner == person.id) { state.owner = person.id }
        }
    }
}
