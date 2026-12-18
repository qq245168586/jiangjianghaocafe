package cafe

import kotlinx.coroutines.*
import kotlin.test.*

internal class Sandbox : StaffRepository {
    val owner = User("a", "Manager", Role.ADMIN)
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
        return if (account == owner.id) owner else seller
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
    override suspend fun ship(id: String, carrier: String, tracking: String): Order {
        shipments++
        shipGate?.await()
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

    @Test fun hideSecretsInDiagnosticStrings() {
        val p = repo.draft
        assertFalse(Login("login", "sensitive").toString().contains("sensitive"))
        assertFalse(Session("session-value", repo.owner).toString().contains("session-value"))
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
}
