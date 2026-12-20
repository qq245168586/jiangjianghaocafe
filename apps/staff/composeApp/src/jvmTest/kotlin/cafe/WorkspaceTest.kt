package cafe

import kotlinx.coroutines.*
import kotlin.test.*

internal class Sandbox : StaffRepository {
    val owner = User("a", "Manager", Role.ADMIN)
    val dispatcher = User("d", "Dispatch", Role.ORDER_MANAGER)
    val seller = User("s", "Staff", Role.SALES)
    val buyer = Customer("client", "Retailer", seller.id, seller.name, "Customer", "13900001234", 1)
    val unpaid = Order("order-1", buyer.id, buyer.name, seller.id, seller.name, 15100,
        OrderStatus.UNPAID, "2026-12-18", listOf(OrderLine("sku", "Arabica", 2, 7550, 1000)))
    val paid = unpaid.copy(id = "order-2", status = OrderStatus.TO_SHIP)
    val draft = RegistrationInput(CustomerType.COMPANY, "New store", "91330106MA0YU0002P",
        "document", "Contact", "13800001234", "Test address")
    var data = Workspace(listOf(unpaid, paid), listOf(buyer),
        listOf(Message("m", paid.id, buyer.name, paid.totalFen, paid.createdAt)), listOf(owner, seller))
    var loginGate: CompletableDeferred<Unit>? = null
    var detailGate: CompletableDeferred<Unit>? = null
    var loadGate: CompletableDeferred<Unit>? = null
    var shipGate: CompletableDeferred<Unit>? = null
    var paymentOverride: PayState? = null
    var shipmentError: String? = null
    var loadFailure: String? = null
    var registerFailure: String? = null
    var loggedIn = false
    var logins = 0
    var loads = 0
    var shipments = 0
    var transfers = 0
    val registrations = mutableListOf<RegistrationInput>()
    override suspend fun login(account: String, password: String): User {
        logins++
        loginGate?.await()
        if (password != "valid") throw ApiException(Errors.Auth)
        loggedIn = true
        return listOf(owner, seller, dispatcher).first { it.id == account }
    }
    override suspend fun load(): Workspace {
        loads++
        val snapshot = data
        loadGate?.await()
        loadFailure?.let { throw ApiException(it) }
        return snapshot
    }
    override suspend fun detail(id: String): Order {
        detailGate?.await()
        return data.orders.first { it.id == id }
    }
    val stockKeys = mutableListOf<String>()
    var ledgerGate: CompletableDeferred<Unit>? = null
    var failNextWrite = false
    var ledgerReads = 0
    var stockWrites = 0
    var publications = 0
    var reads = 0
    override suspend fun payment(id: String): PayState {
        paymentOverride?.let { return it }
        val order = data.orders.single { it.id == id }
        val paid = order.status !in setOf(OrderStatus.UNPAID, OrderStatus.CLOSED)
        return PayState(id, order.status, false, if (paid) order.totalFen else 0,
            if (paid) "2026-12-18T09:45:00Z" else null)
    }
    override suspend fun parcel(id: String): Parcel {
        val order = data.orders.single { it.id == id }
        return Parcel(checkNotNull(order.carrier), checkNotNull(order.trackingNo), emptyList())
    }
    override suspend fun markRead(id: String) {
        reads++
        data = data.copy(messages = data.messages.map { if (it.id == id) it.copy(read = true) else it })
    }
    override suspend fun publish(id: String, change: Publish) {
        publications++
        data = data.copy(catalog = data.catalog.map {
            if (it.id == id) it.copy(visible = change.visible, bean = it.bean.copy(version = change.version + 1))
            else it
        })
    }
    override suspend fun ledger(id: String): StockLedger {
        ledgerReads++
        ledgerGate?.await()
        return StockLedger(id, stockWrites + 1, emptyList())
    }
    override suspend fun adjustStock(id: String, change: InventoryChange, key: String) {
        assertTrue(key.isNotBlank())
        stockKeys.add(key)
        if (failNextWrite) {
            failNextWrite = false
            throw java.io.IOException()
        }
        assertEquals(stockWrites + 1, change.version)
        stockWrites++
        data = data.copy(catalog = data.catalog.map { row ->
            row.copy(skus = row.skus.map { sku ->
                if (sku.id == id) sku.copy(available = sku.available + change.quantityDelta) else sku
            })
        })
    }
    override suspend fun ship(id: String, carrier: String, tracking: String): Order {
        shipments++
        shipGate?.await()
        shipmentError?.let { throw ApiException(it) }
        val result = data.orders.first { it.id == id }.copy(status = OrderStatus.SHIPPED, carrier = carrier, trackingNo = tracking)
        data = data.copy(orders = data.orders.map { if (it.id == id) result else it })
        return result
    }
    override suspend fun register(input: RegistrationInput): Customer {
        registrations.add(input)
        registerFailure?.let { throw ApiException(it) }
        val result = buyer.copy(id = "next", name = input.name)
        data = data.copy(customers = data.customers + result)
        return result
    }
    override suspend fun transfer(customer: Customer, to: User): Customer {
        transfers++
        val result = customer.copy(salesId = to.id, salesName = to.name, version = customer.version + 1)
        data = data.copy(customers = listOf(result))
        return result
    }
    override fun signOut() { loggedIn = false }
}

class WorkspaceTest {
    private val repo = Sandbox()
    private val scope = CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
    private val screen = WorkspaceController(repo, scope)
    @AfterTest fun end() { scope.cancel() }

    @Test fun rememberOnlyAfterAcceptedActiveLogin() {
        val writes = mutableListOf<String>()
        val save: (String, String, String) -> Unit = { origin, account, password ->
            assertEquals("valid", password)
            writes += origin + "/" + account
        }
        val origin = "https://staff.example.invalid"
        val session = WorkspaceController(repo, scope, origin)
        session.login(repo.owner.id, "invalid", save)
        assertTrue(writes.isEmpty())
        repo.loginGate = CompletableDeferred()
        session.login(repo.owner.id, "valid", save)
        session.signOut()
        repo.loginGate!!.complete(Unit)
        assertTrue(writes.isEmpty())
        session.login("  " + repo.owner.id, "valid", save)
        assertEquals(listOf(origin + "/" + repo.owner.id), writes)
        session.signOut()
        session.login(repo.seller.id, "valid")
        assertEquals(1, writes.size)
        screen.login(repo.owner.id, "valid", save)
        assertEquals(1, writes.size)
    }

    @Test fun hideSecretsInDiagnosticStrings() {
        val p = repo.draft
        assertFalse(Login("login", "sensitive").toString().contains("sensitive"))
        val grant = Grant(repo.owner, "session-value", "refresh-value")
        assertFalse(grant.toString().contains(grant.access))
        assertFalse(grant.toString().contains(grant.refresh))
        for (value in listOf(p.creditCode, p.contact, p.phone, p.address, p.licenseRef)) {
            assertFalse(p.toString().contains(value))
        }
        assertFalse(repo.buyer.toString().contains(repo.buyer.phone))
    }

    @Test fun signOutDiscardsDelayedLogin() {
        repo.loginGate = CompletableDeferred()
        screen.login(repo.owner.id, "valid")
        screen.signOut()
        repo.loginGate!!.complete(Unit)
        assertFalse(repo.loggedIn)
        assertNull(screen.user)
        assertEquals(Workspace(), screen.data)
    }

    @Test fun signOutDiscardsDelayedDetail() {
        screen.login(repo.owner.id, "valid")
        repo.detailGate = CompletableDeferred()
        screen.openOrder(repo.unpaid.id)
        screen.signOut()
        repo.detailGate!!.complete(Unit)
        assertNull(screen.detail)
        assertEquals(Workspace(), screen.data)
    }

    @Test fun unauthenticatedAndInvalidRequestsDoNotDispatch() {
        screen.login("   ", "valid")
        screen.login(repo.owner.id, " ")
        assertEquals(0, repo.logins)
        screen.refresh()
        screen.register(repo.draft)
        screen.openCustomer(repo.buyer)
        assertNull(screen.profile)
        assertEquals(0, repo.registrations.size)
        assertEquals(0, repo.loads)
    }

    @Test fun prohibitSalesOverrideAndUnknownOwners() {
        screen.login(repo.seller.id, "valid")
        screen.register(repo.draft.copy(salesId = repo.owner.id))
        assertTrue(repo.registrations.isEmpty())
        screen.openCustomer(repo.buyer)
        screen.transfer(repo.owner)
        assertEquals(0, repo.transfers)
        screen.signOut()
        screen.login(repo.owner.id, "valid")
        screen.openCustomer(repo.buyer)
        screen.transfer(repo.seller.copy(id = "unknown"))
        assertEquals(0, repo.transfers)
    }

    @Test fun unauthorizedPollPurgesWorkspace() = runBlocking {
        screen.login(repo.owner.id, "valid")
        screen.openCustomer(repo.buyer)
        repo.loadFailure = Errors.Auth
        screen.poll()
        assertEquals(Copy.loginError, screen.error)
        assertNull(screen.user)
        assertNull(screen.profile)
        assertEquals(Workspace(), screen.data)
    }

    @Test fun revokedScopeDoesNotDisplayCachedData() = runBlocking {
        screen.login(repo.owner.id, "valid")
        repo.loadFailure = Errors.Forbidden
        screen.poll()
        assertEquals(Copy.forbidden, screen.error)
        assertEquals(Workspace(), screen.data)
    }

    @Test fun expiredSnapshotCannotOverwriteNewData() = runBlocking {
        screen.login(repo.owner.id, "valid")
        repo.loadGate = CompletableDeferred()
        val poll = launch(start = CoroutineStart.UNDISPATCHED) { screen.poll() }
        val old = repo.loadGate!!
        repo.loadGate = null
        repo.data = repo.data.copy(customers = emptyList())
        screen.refresh()
        old.complete(Unit)
        poll.join()
        assertTrue(screen.data.customers.isEmpty())
    }

    @Test fun noDoubleShipment() {
        screen.login(repo.owner.id, "valid")
        screen.openOrder(repo.unpaid.id)
        screen.ship("Courier", "100")
        assertEquals(0, repo.shipments)
        screen.openOrder(repo.paid.id)
        repo.shipGate = CompletableDeferred()
        screen.ship("Courier", "100")
        screen.ship("Courier", "100")
        repo.shipGate!!.complete(Unit)
        screen.ship("Courier", "100")
        assertEquals(1, repo.shipments)
        assertEquals(OrderStatus.SHIPPED, screen.detail?.status)
    }

    @Test fun catalogStockRequiresBossAndFreshLedger() {
        val sku = Product("p", "Green", "Brazil", "Dark", "Cocoa", 250, 6300, 5)
        val bean = BeanDetail("bean", Bean("Green", "Brazil", "SOE", "Dark", "Cocoa", "gold", 1), true, listOf(sku))
        repo.data = repo.data.copy(catalog = listOf(bean))
        screen.login(repo.seller.id, "valid")
        screen.openStock(sku)
        screen.adjustStock(sku, 1, "Delivery")
        screen.publish(bean, false)
        assertNull(screen.stock)
        assertEquals(0, repo.ledgerReads + repo.stockWrites + repo.publications)
        screen.signOut()
        screen.login(repo.owner.id, "valid")
        screen.adjustStock(sku, 1, "Delivery")
        assertEquals(0, repo.stockWrites)
        repo.ledgerGate = CompletableDeferred()
        screen.openStock(sku)
        screen.closeStock()
        repo.ledgerGate!!.complete(Unit)
        assertNull(screen.stock)
        screen.openStock(sku)
        assertEquals(sku.id, screen.stock?.skuId)
        screen.adjustStock(sku.copy(id = "other"), 1, "Delivery")
        screen.adjustStock(sku, 0, "Delivery")
        screen.adjustStock(sku, -6, "Damaged")
        screen.adjustStock(sku, 3, "  ")
        assertEquals(0, repo.stockWrites)
        repo.failNextWrite = true
        screen.adjustStock(sku, 3, "Delivery")
        assertEquals(Copy.problem, screen.error)
        assertEquals(sku.id, screen.stock?.skuId)
        screen.adjustStock(sku, 3, "Delivery")
        assertEquals(2, repo.stockKeys.size)
        assertEquals(1, repo.stockKeys.distinct().size)
        assertNull(screen.stock)
        assertEquals(1, repo.stockWrites)
        assertEquals(8, screen.data.catalog.single().skus.single().available)
        screen.adjustStock(sku, 3, "Delivery")
        assertEquals(1, repo.stockWrites)
        screen.publish(bean, false)
        assertFalse(screen.data.catalog.single().visible)
        screen.publish(bean, false)
        assertEquals(1, repo.publications)
        screen.openStock(screen.data.catalog.single().skus.single())
        screen.signOut()
        assertNull(screen.stock)
        assertTrue(screen.data.catalog.isEmpty())
    }

    @Test fun messageOrderAndPrivateDetailsFollowSession() {
        screen.login(repo.owner.id, "valid")
        val incoming = screen.data.messages.single()
        screen.openMessage(incoming.copy(orderId = repo.unpaid.id))
        assertNull(screen.detail)
        screen.openMessage(incoming)
        assertEquals(repo.paid.id, screen.detail?.id)
        assertTrue(screen.data.messages.single().read)
        assertEquals(1, repo.reads)
        assertEquals(repo.paid.totalFen, screen.payment?.paidFen)
        assertNull(screen.parcel)
        screen.ship("Parcel", "Tracking")
        assertEquals("Tracking", screen.parcel?.trackingNo)
        assertFalse(screen.parcel.toString().contains("Tracking"))
        screen.close()
        assertNull(screen.payment)
        assertNull(screen.parcel)
        screen.openMessage(screen.data.messages.single())
        assertEquals(1, repo.reads)
        screen.signOut()
        assertNull(screen.payment)
        assertNull(screen.parcel)
        assertTrue(screen.data.messages.isEmpty())
    }

    @Test fun reportWindowUsesBeijingDays() {
        assertEquals(ReportPeriod("2026-12-03", "2027-01-01"), ReportPeriod.endingAt("2026-12-31T16:00:00Z"))
        assertEquals(ReportPeriod("2024-02-01", "2024-03-01"), ReportPeriod.endingAt("2024-03-01T15:59:59Z"))
        val reports = listOf(repo.owner, repo.seller).map { SalesReport(it.id, it.name, 30200, 2, 1, 2000, 3) }
        val workspace = repo.data.copy(reports = reports)
        assertEquals(reports, workspace.forSales(null).reports)
        assertEquals(reports.last(), workspace.forSales(repo.seller.id).reports.single())
    }

    @Test fun dispatchScopeStaysIsolatedDuringPollingAndRoleChanges() = runBlocking {
        screen.login(repo.owner.id, "valid")
        screen.openCustomer(repo.buyer)
        screen.signOut()
        screen.login(repo.dispatcher.id, "valid")
        assertEquals(Section.Orders, screen.section)
        assertEquals(Workspace(orders = repo.data.orders), screen.data)
        screen.openCustomer(repo.buyer)
        screen.register(repo.draft)
        screen.openMessage(repo.data.messages.first())
        screen.transfer(repo.owner)
        assertNull(screen.profile)
        assertNull(screen.detail)
        assertEquals(0, repo.reads + repo.registrations.size + repo.transfers)
        repo.data = repo.data.copy(orders = listOf(repo.paid))
        screen.poll()
        assertEquals(Workspace(orders = listOf(repo.paid)), screen.data)
        screen.signOut()
        assertEquals(Workspace(), screen.data)
        screen.login(repo.seller.id, "valid")
        assertEquals(Section.Overview, screen.section)
        assertTrue(screen.data.customers.isNotEmpty())
    }

    @Test fun shipmentRequiresMatchedFullSettlementAndRefreshAfterConflict() {
        for (actor in listOf(repo.dispatcher, repo.owner)) {
            screen.login(actor.id, "valid")
            val receipt = PayState(repo.paid.id, OrderStatus.TO_SHIP, false, repo.paid.totalFen, "2026-12-18T09:45:00Z")
            val before = repo.shipments
            for (wrong in listOf(receipt.copy(paidAt = null), receipt.copy(paidAt = " "),
                receipt.copy(verifying = true), receipt.copy(paidFen = 0),
                receipt.copy(paidFen = receipt.paidFen - 1), receipt.copy(status = OrderStatus.UNPAID))) {
                repo.paymentOverride = wrong
                screen.openOrder(repo.paid.id)
                screen.ship("Parcel", "123")
                assertEquals(before, repo.shipments)
            }
            repo.paymentOverride = receipt
            screen.refresh()
            repo.shipmentError = Errors.Conflict
            screen.ship("Parcel", "123")
            assertEquals(before + 1, repo.shipments)
            assertNotNull(screen.error)
            screen.ship("Parcel", "123")
            assertEquals(before + 1, repo.shipments)
            repo.shipmentError = null
            repo.data = repo.data.copy(orders = listOf(repo.paid.copy(
                status = OrderStatus.SHIPPED, carrier = "Other", trackingNo = "456")))
            repo.paymentOverride = null
            screen.refresh()
            assertEquals(OrderStatus.SHIPPED, screen.detail?.status)
            assertEquals("456", screen.parcel?.trackingNo)
            screen.signOut()
            repo.data = repo.data.copy(orders = listOf(repo.paid))
        }
    }
}
