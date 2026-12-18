package cafe

import io.ktor.client.HttpClient
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.*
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

private object Paths {
    private const val Api = "/api/v1"
    private const val Staff = "$Api/staff"
    const val CurrentSession = "$Api/common/sessions/current"
    const val Login = "$Staff/sessions"
    const val Orders = "$Staff/orders"
    const val Customers = "$Staff/customers"
    const val Sales = "$Staff/sales"
    const val Messages = "$Staff/messages"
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
}
internal class ApiException(val code: String) : Exception() {
    fun label() = when (code) {
        Errors.Auth -> Copy.loginError
        Errors.Forbidden -> Copy.forbidden
        Errors.Duplicate -> Copy.duplicate
        Errors.Invalid -> Copy.invalid
        Errors.Conflict, Errors.Changed -> Copy.changed
        else -> Copy.problem
    }
}
internal interface StaffRepository {
    suspend fun login(account: String, password: String): User
    suspend fun load(): Workspace
    suspend fun detail(id: String): Order
    suspend fun ship(id: String, carrier: String, tracking: String): Order
    suspend fun register(input: RegistrationInput): Customer
    suspend fun transfer(customer: Customer, to: User): Customer
    fun signOut()
}

private const val HttpTimeoutMs = 12_000L
internal fun newTransport() = HttpClient {
    followRedirects = false
    install(HttpTimeout) { requestTimeoutMillis = HttpTimeoutMs }
}
internal class StaffApi(private val origin: String, private val http: HttpClient) : StaffRepository {
    init { require(origin.isEmpty() || ALLOWED_ORIGIN.matches(origin)) }
    private val codec = Json { ignoreUnknownKeys = true }
    // Identity, not token equality, distinguishes successive signed-out states.
    private class SessionSlot(val token: String? = null)
    private val slot = MutableStateFlow(SessionSlot())
    private suspend inline fun <reified T> request(
        path: String, verb: HttpMethod = HttpMethod.Get, payload: String? = null,
        credential: String? = slot.value.token,
    ): T {
        check(origin.isNotEmpty())
        val response = http.request(origin + path) {
            method = verb
            credential?.let { bearerAuth(it) }
            if (payload != null) {
                contentType(ContentType.Application.Json)
                setBody(payload)
            }
        }
        val body = response.bodyAsText()
        if (!response.status.isSuccess()) throw ApiException(codec.decodeFromString<Failure>(body).code)
        return codec.decodeFromString<T>(body)
    }
    override suspend fun login(account: String, password: String): User {
        val pending = SessionSlot()
        slot.getAndUpdate { pending }.token?.let(::revoke)
        val session = request<Session>(Paths.Login, HttpMethod.Post, codec.encodeToString(Login(account, password)), credential = null)
        if (!currentCoroutineContext().isActive || !slot.compareAndSet(pending, SessionSlot(session.token))) {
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
                http.delete(origin + Paths.CurrentSession) { bearerAuth(old) }.bodyAsText()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                // Local access has already ended. Do not cache credentials for retries.
            }
        }
    }
    override suspend fun load() = coroutineScope {
        val orders = async { request<List<Order>>(Paths.Orders) }
        val customers = async { request<List<Customer>>(Paths.Customers) }
        val messages = async { request<List<Message>>(Paths.Messages) }
        val staff = async { request<List<User>>(Paths.Sales) }
        Workspace(orders.await(), customers.await(), messages.await(), staff.await())
    }
    override suspend fun detail(id: String): Order = request(Paths.order(id))
    override suspend fun ship(id: String, carrier: String, tracking: String): Order =
        request(Paths.shipment(id), HttpMethod.Post, codec.encodeToString(Shipment(carrier.trim(), tracking.trim())))
    override suspend fun register(input: RegistrationInput): Customer =
        request(Paths.Customers, HttpMethod.Post, codec.encodeToString(input))
    override suspend fun transfer(customer: Customer, to: User): Customer =
        request(Paths.owner(customer.id), HttpMethod.Put, codec.encodeToString(Transfer(to.id, customer.version)))
}
