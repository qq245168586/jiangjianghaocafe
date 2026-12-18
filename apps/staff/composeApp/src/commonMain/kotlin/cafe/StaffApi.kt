package cafe

import io.ktor.client.HttpClient
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.*
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.getAndUpdate
import kotlinx.coroutines.launch
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

internal object StaffPaths {
    private const val Api = "/api/v1"
    private const val Staff = "$Api/staff"
    const val CurrentSession = "$Api/common/sessions/current"
    const val Login = "$Staff/sessions"
    const val Challenge = "$Staff/login-challenge"
    const val Profile = "$Staff/profile"
    const val Orders = "$Staff/orders"
    const val Customers = "$Staff/customers"
    const val Sales = "$Staff/sales"
    const val Messages = "$Staff/messages"
    const val Employees = "$Staff/employees"
    const val Exports = "$Staff/exports"
    const val Files = "$Api/common/files"
    fun file(ref: String) = "$Files/${ref.encodeURLPathPart()}"
    fun device(id: String) = "$Api/app/devices/${id.encodeURLPathPart()}"
    fun invitations(id: String) = "$Customers/${id.encodeURLPathPart()}/invitations"
    const val Catalog = "$Staff/catalog"
    fun reports(period: ReportPeriod) = "$Staff/reports/sales?from=${period.from}&to=${period.to}"
    fun read(id: String) = "$Messages/${id.encodeURLPathPart()}/read"
    fun visibility(id: String) = "$Catalog/${id.encodeURLPathPart()}/visibility"
    fun movements(id: String) = "$Staff/skus/${id.encodeURLPathPart()}/movements"
    fun payment(id: String) = order(id) + "/payment"
    fun parcel(id: String) = order(id) + "/parcel"
    fun order(id: String) = "$Orders/${id.encodeURLPathPart()}"
    fun shipment(id: String) = order(id) + "/shipment"
    fun owner(id: String) = "$Customers/${id.encodeURLPathPart()}/sales"
}
internal object Errors {
    const val Auth = "UNAUTHORIZED"
    const val Forbidden = "FORBIDDEN"
    const val Invalid = "INVALID_INPUT"
    const val Conflict = "INVALID_STATUS"
    const val Duplicate = "DUPLICATE_CUSTOMER"
    const val Changed = "CUSTOMER_CHANGED"
    const val Shortage = "INSUFFICIENT_STOCK"
    const val Missing = "NOT_FOUND"
    const val Replay = "IDEMPOTENCY_CONFLICT"
}
internal class ApiException(val code: String) : Exception() {
    fun label() = when (code) {
        Errors.Auth -> Copy.loginError
        Errors.Forbidden -> Copy.forbidden
        Errors.Duplicate -> Copy.duplicate
        Errors.Invalid -> Copy.invalid
        Errors.Conflict, Errors.Changed, Errors.Shortage, Errors.Missing, Errors.Replay -> Copy.changed
        else -> Copy.problem
    }
}
internal interface StaffRepository {
    val management: ManagementApi? get() = null
    suspend fun login(account: String, password: String): User
    suspend fun load(): Workspace
    suspend fun detail(id: String): Order
    suspend fun payment(id: String): PayState
    suspend fun parcel(id: String): Parcel
    suspend fun markRead(id: String)
    suspend fun publish(id: String, change: Publish)
    suspend fun ledger(id: String): StockLedger
    suspend fun adjustStock(id: String, change: InventoryChange, key: String)
    suspend fun ship(id: String, carrier: String, tracking: String): Order
    suspend fun register(input: RegistrationInput): Customer
    suspend fun transfer(customer: Customer, to: User): Customer
    fun signOut()
}

private const val StockRevision = "X-Stock-Version"
private const val IdempotencyKey = "Idempotency-Key"
private const val HttpTimeoutMs = 12_000L
internal fun newTransport() = HttpClient {
    followRedirects = false
    install(HttpTimeout) { requestTimeoutMillis = HttpTimeoutMs }
}
internal class StaffApi(private val origin: String, private val http: HttpClient) : StaffRepository {
    init { require(origin.isEmpty() || ALLOWED_ORIGIN.matches(origin)) }
    private val codec = Json { ignoreUnknownKeys = true }
    // Identity, not token equality, distinguishes successive signed-out states.
    private inner class SessionSlot(val token: String? = null, val role: Role? = null) {
        val management: ManagementApi? by lazy {
            if (role == null || role == Role.ORDER_MANAGER || token == null) null
            else {
                val client = ManagementHttp(origin, http, codec, { slot.value === this }) { path, method, body ->
                    exchange(path, method, body, token)
                }
                ManagementClient(client, role)
            }
        }
    }
    override val management: ManagementApi? get() = slot.value.management
    // Management calls are denied by default for a dispatch session, including new endpoints.
    private enum class Access { Management, Order, Self }
    private val slot = MutableStateFlow(SessionSlot())
    private suspend inline fun <reified T> request(
        path: String, verb: HttpMethod = HttpMethod.Get, payload: String? = null,
        credential: String? = slot.value.token, key: String? = null, access: Access = Access.Management,
    ): T = codec.decodeFromString(exchange(path, verb, payload, credential, key, access).bodyAsText())

    private suspend fun exchange(
        path: String, verb: HttpMethod = HttpMethod.Get, payload: String? = null,
        credential: String? = slot.value.token, key: String? = null, access: Access = Access.Management,
    ): HttpResponse {
        check(origin.isNotEmpty())
        if (slot.value.role == Role.ORDER_MANAGER && access == Access.Management)
            throw ApiException(Errors.Forbidden)
        val response = http.request(origin + path) {
            method = verb
            key?.let { header(IdempotencyKey, it) }
            credential?.let { bearerAuth(it) }
            if (payload != null) {
                contentType(ContentType.Application.Json)
                setBody(payload)
            }
        }
        if (response.status.isSuccess()) return response
        val error = response.bodyAsText()
        val code = when (response.status) {
            HttpStatusCode.Unauthorized -> Errors.Auth
            HttpStatusCode.Forbidden -> Errors.Forbidden
            else -> codec.decodeFromString<Failure>(error).code
        }
        throw ApiException(code)
    }
    override suspend fun login(account: String, password: String): User {
        val pending = SessionSlot()
        slot.getAndUpdate { pending }.token?.let(::revoke)
        val challenge = request<LoginChallenge>(StaffPaths.Challenge, credential = null, access = Access.Self)
        if (slot.value !== pending) throw CancellationException(Errors.Auth)
        val envelope = Login(account, password).seal(challenge)
        val session = request<Session>(StaffPaths.Login, HttpMethod.Post, codec.encodeToString(envelope),
            credential = null, access = Access.Self)
        if (!currentCoroutineContext().isActive || !slot.compareAndSet(pending, SessionSlot(session.token, session.user.role))) {
            revoke(session.token)
            throw CancellationException(Errors.Auth)
        }
        return session.user
    }
    override fun signOut() {
        slot.getAndUpdate { SessionSlot() }.token?.let(::revoke)
    }
    private fun revoke(old: String) {
        // Snapshot the old token. Never attach the user's next session to a pending logout.
        http.launch {
            try {
                http.delete(origin + StaffPaths.CurrentSession) { bearerAuth(old) }.bodyAsText()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                // Local access has already ended. Do not cache credentials for retries.
            }
        }
    }
    suspend fun profile(): User = request(StaffPaths.Profile, access = Access.Self)

    override suspend fun load() = coroutineScope {
        val session = slot.value
        if (session.token == null) throw ApiException(Errors.Auth)
        if (session.role == Role.ORDER_MANAGER) {
            return@coroutineScope Workspace(orders = request(StaffPaths.Orders,
                credential = session.token, access = Access.Order))
        }
        val orders = async { request<List<Order>>(StaffPaths.Orders, access = Access.Order) }
        val customers = async { request<List<Customer>>(StaffPaths.Customers) }
        val messages = async { request<List<Message>>(StaffPaths.Messages) }
        val staff = async { request<List<User>>(StaffPaths.Sales) }
        val catalog = async { request<List<BeanDetail>>(StaffPaths.Catalog) }
        val reports = async { request<List<SalesReport>>(StaffPaths.reports(ReportPeriod.endingAt())) }
        Workspace(orders.await(), customers.await(), messages.await(), staff.await(), catalog.await(), reports.await())
    }
    override suspend fun detail(id: String): Order = request(StaffPaths.order(id), access = Access.Order)
    override suspend fun payment(id: String): PayState = request(StaffPaths.payment(id), access = Access.Order)
    override suspend fun parcel(id: String): Parcel = request(StaffPaths.parcel(id), access = Access.Order)
    override suspend fun markRead(id: String) {
        val ack = request<Receipt>(StaffPaths.read(id), HttpMethod.Put)
        check(ack.id == id)
    }
    override suspend fun publish(id: String, change: Publish) {
        val ack = request<Receipt>(StaffPaths.visibility(id), HttpMethod.Put, codec.encodeToString(change))
        check(ack.id == id)
    }
    override suspend fun ledger(id: String): StockLedger {
        val response = exchange(StaffPaths.movements(id))
        val rows = codec.decodeFromString<List<Movement>>(response.bodyAsText())
        // A movement can also be a reservation or a release. The row count is never a version.
        val revision = response.headers[StockRevision]?.toIntOrNull()?.takeIf { it > 0 }
            ?: throw ApiException(Errors.Changed)
        check(rows.all { it.skuId == id })
        return StockLedger(id, revision, rows)
    }
    override suspend fun adjustStock(id: String, change: InventoryChange, key: String) {
        val row = request<Movement>(StaffPaths.movements(id), HttpMethod.Post, codec.encodeToString(change), key = key)
        check(row.skuId == id && row.quantityDelta == change.quantityDelta)
    }
    override suspend fun ship(id: String, carrier: String, tracking: String): Order =
        request(StaffPaths.shipment(id), HttpMethod.Post, codec.encodeToString(Shipment(carrier.trim(), tracking.trim())),
            access = Access.Order)
    override suspend fun register(input: RegistrationInput): Customer =
        request(StaffPaths.Customers, HttpMethod.Post, codec.encodeToString(input))
    override suspend fun transfer(customer: Customer, to: User): Customer =
        request(StaffPaths.owner(customer.id), HttpMethod.Put, codec.encodeToString(Transfer(to.id, customer.version)))
}
