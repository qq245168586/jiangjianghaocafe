package cafe

import androidx.compose.runtime.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

private data class StockAttempt(val id: String, val change: InventoryChange, val key: String) {
    override fun toString() = Copy.masked
}

internal class WorkspaceController(
    private val api: StaffRepository,
    private val scope: CoroutineScope,
    val origin: String = "",
) {
    val management: ManagementApi? get() = api.management
    var loaded by mutableStateOf(false)
        private set
    var user by mutableStateOf<User?>(null)
        private set
    var data by mutableStateOf(Workspace())
        private set
    var categories by mutableStateOf(listOf(defaultCategory()))
        private set
    var categoryError by mutableStateOf<String?>(null)
        private set
    private var categoryRequest = 0
    private fun defaultCategory() = ProductCategory(CoffeeCategory, Copy.defaultCategory, 0)

    suspend fun fetchCategories() {
        val client = management ?: return
        val current = ++categoryRequest
        try {
            val result = client.categories()
            currentCoroutineContext().ensureActive()
            if (current != categoryRequest || management !== client) return
            categories = result.ifEmpty { listOf(defaultCategory()) }
            categoryError = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            if (current == categoryRequest && management === client) {
                if (e.code == Errors.Auth) signOut() else categoryError = e.label()
            }
        } catch (_: Exception) {
            if (current == categoryRequest && management === client) categoryError = Copy.problem
        }
    }
    var owner by mutableStateOf<String?>(null)
    private var editing by mutableStateOf(false)
    var registering: Boolean
        get() = editing
        set(value) { editing = value && user?.ordersOnly == false }
    private var activeSection by mutableStateOf(Section.Overview)
    var section: Section
        get() = if (user?.ordersOnly == true) Section.Orders else activeSection
        set(value) { if (user?.ordersOnly != true) activeSection = value }
    var detail by mutableStateOf<Order?>(null)
        private set
    var payment by mutableStateOf<PayState?>(null)
        private set
    var parcel by mutableStateOf<Parcel?>(null)
        private set
    var stock by mutableStateOf<StockLedger?>(null)
        private set
    private var pendingStock: StockAttempt? = null
    private var stockEpoch = 0
    var profile by mutableStateOf<Customer?>(null)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var restoring by mutableStateOf(false)
        private set
    private var generation = 0
    private var running: Job? = null

    fun close() {
        registering = false
        detail = null
        profile = null
        payment = null
        parcel = null
        closeStock()
    }

    fun closeStock() {
        stockEpoch++
        stock = null
        pendingStock = null
        error = null
    }

    fun signOut() {
        generation++
        running?.cancel()
        running = null
        busy = false
        restoring = false
        loaded = false
        NotificationBridge.clear()
        api.signOut()
        user = null
        data = Workspace()
        categoryRequest++
        categories = listOf(defaultCategory())
        categoryError = null
        owner = null
        section = Section.Overview
        close()
    }

    private fun fail(e: ApiException) {
        if (e.code == Errors.Auth || e.code == Errors.Forbidden) signOut()
        error = e.label()
    }

    private fun execute(block: suspend () -> Unit) {
        if (busy) return
        busy = true
        generation++
        error = null
        running = scope.launch {
            try {
                block()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                currentCoroutineContext().ensureActive()
                fail(e)
            } catch (_: Exception) {
                currentCoroutineContext().ensureActive()
                error = Copy.problem
            } finally {
                if (coroutineContext[Job]?.isCancelled != true) busy = false
            }
        }
    }

    private suspend fun load(recheck: Boolean = false) {
        val current = ++generation
        val result = api.load()
        if (current == generation) {
            data = if (user?.ordersOnly == true) Workspace(orders = result.orders)
                else result.copy(customers = result.customers.map(Customer::maskPhone))
            if (stock != null && data.catalog.none { row -> row.skus.any { it.id == stock?.skuId && !it.unlimited } }) {
                closeStock()
            }
            loaded = true
            profile = data.customers.find { it.id == profile?.id }
            val before = detail
            val order = data.orders.find { it.id == before?.id }
            if (order != before || (order != null && (recheck || payment == null ||
                    order.status == OrderStatus.TO_SHIP && !payment.settledFor(order)))) {
                showOrder(order, current)
            }
        }
    }

    fun restore() {
        if (user != null || busy || !origin.startsWith("https:")) return
        restoring = true
        execute {
            try {
                val actor = api.restore() ?: return@execute
                currentCoroutineContext().ensureActive()
                user = actor
                load()
            } finally {
                restoring = false
            }
        }
    }

    fun login(account: String, password: String, onAuthenticated: ((String, String, String) -> Unit)? = null) {
        if (user != null || account.isBlank() || password.isBlank()) return
        execute {
            val name = account.trim()
            val accountUser = api.login(name, password)
            currentCoroutineContext().ensureActive()
            user = accountUser
            if (origin.startsWith("https:") && ALLOWED_ORIGIN.matches(origin)) {
                onAuthenticated?.invoke(origin, name, password)
            }
            load()
        }
    }

    var refreshId by mutableIntStateOf(0)
        private set
    fun refresh() {
        if (user != null) execute { load(recheck = true); refreshId++ }
    }

    suspend fun poll() {
        if (user == null || busy) return
        val current = generation
        try {
            load()
            if (current + 1 == generation && error == Copy.problem) error = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            if (current + 1 == generation) fail(e)
        } catch (_: Exception) {
            if (current + 1 == generation) error = Copy.problem
        }
    }

    private suspend fun showOrder(order: Order?, current: Int) {
        currentCoroutineContext().ensureActive()
        if (generation != current) return
        detail = order
        payment = null
        parcel = null
        if (order == null) return
        val paid = api.payment(order.id)
        currentCoroutineContext().ensureActive()
        if (generation != current || detail?.id != order.id) return
        check(paid.orderId == order.id)
        val waybill = if (order.status == OrderStatus.SHIPPED || order.status == OrderStatus.COMPLETED)
            api.parcel(order.id) else null
        currentCoroutineContext().ensureActive()
        if (generation == current && detail?.id == order.id) {
            payment = paid.takeIf { it.status == order.status }
            parcel = waybill
        }
    }

    fun openOrder(id: String) {
        if (user == null || id.isBlank()) return
        execute { navigateOrder(id) }
    }

    private suspend fun navigateOrder(id: String) {
        val result = api.detail(id)
        currentCoroutineContext().ensureActive()
        check(result.id == id)
        profile = null
        showOrder(result, generation)
    }

    fun openNotification(messageId: String): Boolean {
        if (!loaded || busy || user?.ordersOnly != false) return false
        val incoming = data.messages.firstOrNull { it.id == messageId } ?: return false
        close()
        section = Section.Messages
        openMessage(incoming)
        return true
    }

    fun openMessage(row: Message) {
        if (user?.ordersOnly != false) return
        val incoming = data.messages.find { it.id == row.id && it.orderId == row.orderId } ?: return
        execute {
            if (!incoming.read) {
                api.markRead(incoming.id)
                currentCoroutineContext().ensureActive()
                data = data.copy(messages = data.messages.map {
                    if (it.id == incoming.id) it.copy(read = true) else it
                })
            }
            navigateOrder(incoming.orderId)
        }
    }

    fun publish(row: BeanDetail, visible: Boolean) {
        if (user?.role != Role.ADMIN || row.visible == visible || (visible && row.skus.isEmpty())) return
        val current = data.catalog.find { it.id == row.id } ?: return
        if (current.bean.version != row.bean.version || current.visible != row.visible) {
            error = Copy.changed
            return
        }
        execute {
            api.publish(row.id, Publish(visible, row.bean.version))
            load()
        }
    }

    private fun hasSku(sku: Product) = data.catalog.any { entry -> sku in entry.skus }

    fun openStock(sku: Product) {
        if (user?.role != Role.ADMIN || sku.unlimited || !hasSku(sku)) return
        execute {
            closeStock()
            val ticket = stockEpoch
            val ledger = api.ledger(sku.id)
            currentCoroutineContext().ensureActive()
            if (ticket == stockEpoch) stock = ledger
        }
    }

    @OptIn(ExperimentalUuidApi::class)
    fun adjustStock(sku: Product, delta: Int, reason: String, batch: String? = null, roastDate: String? = null) {
        if (user?.role != Role.ADMIN || busy || sku.unlimited) return
        val snapshot = stock?.takeIf { it.skuId == sku.id } ?: return
        if (!hasSku(sku)) {
            error = Copy.changed
            return
        }
        val note = reason.trim()
        if (delta == 0 || delta !in -sku.available..(CatalogLimits.Bags - sku.available) ||
            note.length !in 1..CatalogLimits.Reason) {
            error = Copy.invalid
            return
        }
        val lot = batch?.trim().orEmpty()
        val roasted = roastDate?.trim().orEmpty()
        if (lot.length > CatalogLimits.Batch || !validRoastDate(roasted)) {
            error = Copy.invalid
            return
        }
        val change = InventoryChange(delta, note, snapshot.version, lot.ifBlank { null }, roasted.ifBlank { null })
        val attempt = pendingStock?.takeIf { it.id == sku.id && it.change == change }
            ?: StockAttempt(sku.id, change, Uuid.random().toString())
        execute {
            pendingStock = attempt
            try {
                api.adjustStock(attempt.id, attempt.change, attempt.key)
            } catch (e: ApiException) {
                if (e.code == Errors.Conflict || e.code == Errors.Shortage) closeStock()
                throw e
            }
            currentCoroutineContext().ensureActive()
            closeStock()
            load()
        }
    }

    fun openCustomer(row: Customer) {
        if (user?.ordersOnly != false || busy) return
        profile = data.customers.find { it.id == row.id }
    }

    fun ship(carrier: String, number: String) {
        val row = detail ?: return
        if (user?.canShip(row) != true || !payment.settledFor(row) || carrier.isBlank() || number.isBlank()) return
        execute {
            val result = try {
                api.ship(row.id, carrier.trim(), number.trim())
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: ApiException) {
                if (failure.code != Errors.Invalid) payment = null
                throw failure
            } catch (_: Exception) {
                currentCoroutineContext().ensureActive()
                // A lost acknowledgement may mean the parcel is already registered.
                payment = null
                error = Copy.dispatchRefresh
                return@execute
            }
            currentCoroutineContext().ensureActive()
            showOrder(result, generation)
            load()
        }
    }

    fun register(input: RegistrationInput) {
        val actor = user ?: return
        if (actor.ordersOnly || input.issue() != null) return
        if (input.salesId != null && (actor.role != Role.ADMIN || data.staff.none { it.id == input.salesId })) return
        execute {
            val result = api.register(input).maskPhone()
            currentCoroutineContext().ensureActive()
            profile = result
            registering = false
            load()
        }
    }

    fun transfer(to: User) {
        val row = profile ?: return
        if (user?.canTransfer() != true || row.salesId == to.id || to !in data.staff) return
        execute {
            val result = api.transfer(row, to).maskPhone()
            currentCoroutineContext().ensureActive()
            profile = result
            load()
        }
    }
}
