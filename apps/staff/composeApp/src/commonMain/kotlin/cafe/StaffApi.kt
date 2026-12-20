package cafe

import io.ktor.client.HttpClient
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.UserAgent
import io.ktor.client.request.*
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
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
    const val Refresh = "$Api/common/sessions/refresh"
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
    const val Categories = "$Staff/categories"
    fun category(id: String) = "$Categories/${id.encodeURLPathPart()}"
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
    suspend fun restore(): User? = null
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

internal expect fun platformUserAgent(): String?

internal enum class StaffPlatform(private val label: String) {
    IOS("iOS"), ANDROID("Android"), HARMONY("HarmonyOS");

    fun userAgent(version: String?): String {
        val release = version?.takeIf { it.matches(Regex("""[0-9]{1,8}(?:\.[0-9]{1,8}){0,2}""")) } ?: "unknown"
        return "CafeStaff-$label/$release"
    }
}

internal fun newTransport(userAgent: String? = platformUserAgent()) = HttpClient {
    followRedirects = false
    if (userAgent != null) install(UserAgent) { agent = userAgent }
    install(HttpTimeout) { requestTimeoutMillis = HttpTimeoutMs }
}

// The HTTPS gateway requires same-origin writes. Loopback development uses no Origin.
internal fun HttpRequestBuilder.writeOrigin(origin: String) {
    if (url.protocol == URLProtocol.HTTPS) header(HttpHeaders.Origin, origin)
}

internal class StaffApi(
    private val origin: String,
    private val http: HttpClient,
    vault: SessionVault? = deviceSessionVault,
) : StaffRepository {
    private val device = DeviceSessions(origin, http, vault)
    init { require(origin.isEmpty() || ALLOWED_ORIGIN.matches(origin)) }
    private val codec = Json { ignoreUnknownKeys = true }
    // Identity, not token equality, distinguishes successive signed-out states.
    private inner class SessionSlot(initial: Grant? = null) {
        val role = initial?.user?.role
        val grant = MutableStateFlow(initial)
        val renewal = RenewalGate()
        val management: ManagementApi? by lazy {
            if (role == null || role == Role.ORDER_MANAGER) null
            else {
                val client = ManagementHttp(origin, http, codec, { slot.value === this }) { path, method, body ->
                    exchange(path, method, body, this)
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
        session: SessionSlot = slot.value, key: String? = null, access: Access = Access.Management,
    ): T = codec.decodeFromString(exchange(path, verb, payload, session, key, access).bodyAsText())

    private suspend fun exchange(
        path: String, verb: HttpMethod = HttpMethod.Get, payload: String? = null,
        session: SessionSlot = slot.value, key: String? = null, access: Access = Access.Management,
    ): HttpResponse {
        check(origin.isNotEmpty())
        if (slot.value !== session) throw ApiException(Errors.Auth)
        if (session.role == Role.ORDER_MANAGER && access == Access.Management)
            throw ApiException(Errors.Forbidden)
        suspend fun send(credential: String?) = http.request(origin + path) {
            method = verb
            if (verb != HttpMethod.Get) writeOrigin(origin)
            key?.let { header(IdempotencyKey, it) }
            credential?.let { bearerAuth(it) }
            if (payload != null) {
                contentType(ContentType.Application.Json)
                setBody(payload)
            }
        }
        val issued = session.grant.value
        var response = send(issued?.access)
        // Authentication is checked by the server before dispatching a mutation. Never
        // replay a timeout, connection failure, forbidden response or server error.
        if (response.status == HttpStatusCode.Unauthorized && issued != null) {
            response.bodyAsText()
            val fresh = renew(session, issued)
            currentCoroutineContext().ensureActive()
            if (slot.value !== session) throw ApiException(Errors.Auth)
            response = send(fresh.access)
            if (response.status == HttpStatusCode.Unauthorized) expire(session)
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
    private fun expire(session: SessionSlot) {
        if (slot.compareAndSet(session, SessionSlot())) device.forget()
    }

    private suspend fun renew(session: SessionSlot, previous: Grant): Grant = session.renewal.run {
        if (slot.value !== session) throw ApiException(Errors.Auth)
        val current = session.grant.value ?: throw ApiException(Errors.Auth)
        if (previous !== current) return@run current
        val rotated = try { device.rotate(previous.refresh) }
        catch (e: ApiException) {
            expire(session)
            throw ApiException(Errors.Auth)
        }
        if (rotated.user.id != previous.user.id || rotated.user.role != session.role || slot.value !== session) {
            expire(session)
            revoke(rotated)
            throw ApiException(Errors.Auth)
        }
        session.grant.value = rotated
        device.remember(rotated)
        rotated
    }

    private suspend fun accept(pending: SessionSlot, grant: Grant): User {
        if (!currentCoroutineContext().isActive || !slot.compareAndSet(pending, SessionSlot(grant))) {
            revoke(grant)
            throw CancellationException(Errors.Auth)
        }
        device.remember(grant)
        return grant.user
    }

    override suspend fun restore(): User? {
        val pending = slot.value
        if (pending.role != null) return null
        val refresh = device.stored() ?: return null
        return try { accept(pending, device.rotate(refresh)) }
        catch (e: ApiException) {
            expire(pending)
            null
        }
    }

    override suspend fun login(account: String, password: String): User {
        val pending = SessionSlot()
        slot.getAndUpdate { pending }.grant.value?.let(::revoke)
        device.forget()
        val challenge = request<LoginChallenge>(StaffPaths.Challenge, session = pending, access = Access.Self)
        if (slot.value !== pending) throw CancellationException(Errors.Auth)
        val envelope = codec.encodeToString(Login(account, password).seal(challenge))
        return accept(pending, device.login(envelope))
    }

    override fun signOut() {
        val previous = slot.getAndUpdate { SessionSlot() }
        device.forget()
        previous.grant.value?.let(::revoke)
    }
    private fun revoke(old: Grant) {
        // A server restart can invalidate the access key. Use only the captured
        // refresh credential, never the next user's vault or live session.
        http.launch {
            try {
                suspend fun remove(access: String): HttpStatusCode {
                    val response = http.delete(origin + StaffPaths.CurrentSession) {
                        writeOrigin(origin)
                        bearerAuth(access)
                    }
                    response.bodyAsText()
                    return response.status
                }
                if (remove(old.access) == HttpStatusCode.Unauthorized) {
                    val renewed = device.rotate(old.refresh)
                    if (renewed.user.id == old.user.id) remove(renewed.access)
                }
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
        if (session.grant.value == null) throw ApiException(Errors.Auth)
        if (session.role == Role.ORDER_MANAGER) {
            return@coroutineScope Workspace(orders = request(StaffPaths.Orders,
                session = session, access = Access.Order))
        }
        val orders = async { request<List<Order>>(StaffPaths.Orders, session = session, access = Access.Order) }
        val customers = async { request<List<Customer>>(StaffPaths.Customers, session = session) }
        val messages = async { request<List<Message>>(StaffPaths.Messages, session = session) }
        val staff = async { request<List<User>>(StaffPaths.Sales, session = session) }
        val catalog = async { request<List<BeanDetail>>(StaffPaths.Catalog, session = session) }
        val reports = async { request<List<SalesReport>>(StaffPaths.reports(ReportPeriod.endingAt()), session = session) }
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
