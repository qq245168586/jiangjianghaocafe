package cafe

import androidx.compose.runtime.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch

internal class WorkspaceController(private val api: StaffRepository, private val scope: CoroutineScope) {
    var user by mutableStateOf<User?>(null)
        private set
    var data by mutableStateOf(Workspace())
        private set
    var owner by mutableStateOf<String?>(null)
    var registering by mutableStateOf(false)
    var section by mutableStateOf(Section.Overview)
    var detail by mutableStateOf<Order?>(null)
        private set
    var profile by mutableStateOf<Customer?>(null)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    private var generation = 0
    private var running: Job? = null

    fun close() { registering = false; detail = null; profile = null; error = null }
    fun signOut() {
        generation++
        running?.cancel()
        running = null
        busy = false
        api.signOut()
        user = null
        data = Workspace()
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
                fail(e)
            } catch (_: Exception) {
                error = Copy.problem
            } finally {
                if (coroutineContext[Job]?.isCancelled != true) busy = false
            }
        }
    }

    private suspend fun load() {
        val current = ++generation
        val result = api.load()
        if (current == generation) {
            data = result.copy(customers = result.customers.map(Customer::maskPhone))
            detail = data.orders.find { it.id == detail?.id }
            profile = data.customers.find { it.id == profile?.id }
        }
    }

    fun login(account: String, password: String) {
        if (user != null || account.isBlank() || password.isBlank()) return
        execute {
            val accountUser = api.login(account.trim(), password)
            currentCoroutineContext().ensureActive()
            user = accountUser
            load()
        }
    }

    fun refresh() {
        if (user != null) execute { load() }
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

    fun openOrder(id: String) {
        if (user == null || id.isBlank()) return
        execute {
            val result = api.detail(id)
            currentCoroutineContext().ensureActive()
            profile = null
            detail = result
        }
    }

    fun openCustomer(row: Customer) {
        if (user == null || busy) return
        profile = data.customers.find { it.id == row.id }
    }

    fun ship(carrier: String, number: String) {
        val row = detail ?: return
        if (user?.canShip(row) != true || carrier.isBlank() || number.isBlank()) return
        execute {
            val result = api.ship(row.id, carrier.trim(), number.trim())
            currentCoroutineContext().ensureActive()
            detail = result
            load()
        }
    }

    fun register(input: RegistrationInput) {
        val actor = user ?: return
        if (input.issue() != null) return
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
