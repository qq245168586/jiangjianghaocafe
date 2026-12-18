package cafe

import androidx.compose.ui.test.*
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import io.ktor.client.utils.HttpResponseReceived
import io.ktor.http.HttpMethod
import org.junit.Assume.assumeTrue
import kotlin.test.*

/** Only the local test runner supplies this isolated, disposable Go server. */
class LocalServiceTest {
    @Test fun bothManagementRoles() {
        val origin = System.getenv("CAFE_TEST_API") ?: ""
        assumeTrue(origin.matches(Regex("""http://127\.0\.0\.1:\d+""")))
        runBlocking {
            val transport = newTransport()
            try {
                val revoked = Channel<Int>(2)
                transport.monitor.subscribe(HttpResponseReceived) { response ->
                    if (response.call.request.method == HttpMethod.Delete) revoked.trySend(response.status.value)
                }
                val admin = StaffApi(origin, transport)
                val seller = StaffApi(origin, transport)
                val owner = admin.login("admin", System.getenv("CAFE_ADMIN_PASSWORD"))
                val employee = seller.login("sales", System.getenv("CAFE_SALES_PASSWORD"))
                val mine = seller.load()
                val all = admin.load()
                assertTrue(mine.customers.isNotEmpty())
                assertTrue(mine.customers.all { it.salesId == employee.id })
                assertTrue(all.customers.size > mine.customers.size)
                val order = admin.detail(mine.orders.first { it.status == OrderStatus.TO_SHIP }.id)
                assertFalse(employee.canShip(order))
                assertTrue(owner.canShip(order))
                assertEquals(OrderStatus.SHIPPED, admin.ship(order.id, "Sample Logistics", "SF10001").status)
                val moved = admin.transfer(mine.customers.first(), owner)
                assertTrue(seller.load().customers.none { it.id == moved.id })
                assertEquals(employee.id, seller.detail(order.id).salesId)
                assertEquals(owner.id, admin.register(RegistrationInput(
                    CustomerType.COMPANY, "Shop", "91330106MA0YU0002P", "fixture", "Contact",
                    "13800001111", "Sample address"
                )).salesId)
                admin.signOut()
                seller.signOut()
                repeat(2) { assertEquals(200, withTimeout(5_000) { revoked.receive() }) }
            } finally {
                transport.close()
            }
        }
    }

    @OptIn(ExperimentalTestApi::class)
    @Test fun clickThroughBothRolesOnGo() {
        val origin = System.getenv("CAFE_TEST_API") ?: ""
        assumeTrue(origin.matches(Regex("""http://127\.0\.0\.1:\d+""")))
        val transport = newTransport()
        val scope = CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
        val screen = WorkspaceController(StaffApi(origin, transport), scope)
        try {
            runComposeUiTest {
                setContent { ManagementScreen(screen, true) }
                for ((account, secret, role) in listOf(
                    Triple("sales", "CAFE_SALES_PASSWORD", Role.SALES),
                    Triple("admin", "CAFE_ADMIN_PASSWORD", Role.ADMIN),
                )) {
                    onNode(hasSetTextAction() and hasText(Copy.account)).performTextReplacement(account)
                    onNode(hasSetTextAction() and hasText(Copy.password)).performTextReplacement(System.getenv(secret))
                    onNodeWithText(Copy.signIn).performClick()
                    waitUntil(timeoutMillis = 10_000) { !screen.busy }
                    assertEquals(role, screen.user?.role)
                    assertNull(screen.error)
                    onNodeWithText(if (role == Role.ADMIN) Copy.team else Copy.own).assertExists()
                    onNodeWithText(Copy.title(Section.Orders)).performClick()
                    val row = screen.data.orders.first()
                    onNodeWithText(row.id).performClick()
                    waitUntil(timeoutMillis = 10_000) { !screen.busy }
                    assertEquals(row.id, screen.detail?.id)
                    if (role == Role.SALES) onNodeWithText(Copy.ship).assertDoesNotExist()
                    onNodeWithText(Copy.back).performClick()
                    onNodeWithText(Copy.title(Section.Customers)).performClick()
                    onNodeWithText(Copy.register).assertExists()
                    onNodeWithText(Copy.title(Section.Messages)).performClick()
                    onNodeWithText(Copy.logout).performClick()
                    onNodeWithText(Copy.signIn).assertIsNotEnabled()
                    assertNull(screen.user)
                }
            }
        } finally {
            scope.cancel()
            transport.close()
        }
    }
}
