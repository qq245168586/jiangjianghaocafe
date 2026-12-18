package cafe

import androidx.compose.ui.test.*
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import io.ktor.client.utils.HttpResponseReceived
import io.ktor.http.*
import java.util.concurrent.ConcurrentLinkedQueue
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
                    onNodeWithText(Copy.reportsTitle).performClick()
                    onNodeWithText(Copy.runReport).assertExists()
                    onNodeWithText(Copy.back).performClick()
                    if (role == Role.ADMIN) {
                        onNodeWithText(Copy.teamManage).performClick()
                        onNodeWithText(Copy.inviteEmployee).assertExists()
                        onNodeWithText(Copy.back).performClick()
                    } else {
                        onNodeWithText(Copy.teamManage).assertDoesNotExist()
                    }
                    onNodeWithText(Copy.title(Section.Orders)).performClick()
                    val row = screen.data.orders.first()
                    onNodeWithText(row.id).performClick()
                    waitUntil(timeoutMillis = 10_000) { !screen.busy }
                    assertEquals(row.id, screen.detail?.id)
                    if (role == Role.SALES) onNodeWithText(Copy.ship).assertDoesNotExist()
                    onNodeWithText(Copy.back).performClick()
                    onNodeWithText(Copy.title(Section.Customers)).performClick()
                    onNodeWithText(Copy.register).assertExists()
                    onNodeWithText(Copy.title(Section.Catalog)).performClick()
                    if (role == Role.ADMIN) {
                        val title = onNodeWithText(Copy.manageBeans).fetchSemanticsNode().boundsInRoot
                        val create = onNodeWithText(Copy.newBean).fetchSemanticsNode().boundsInRoot
                        assertTrue(title.width > 0 && create.left >= title.right, "Catalog header needs space for both controls")
                    } else {
                        onNodeWithText(Copy.newBean).assertDoesNotExist()
                    }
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

    @Test fun liveCatalogReportsReadAndFulfillment() {
        val origin = System.getenv("CAFE_TEST_API") ?: ""
        assumeTrue(origin.matches(Regex("""http://127\.0\.0\.1:\d+""")))
        runBlocking {
            val transport = newTransport()
            try {
                val admin = StaffApi(origin, transport)
                val seller = StaffApi(origin, transport)
                admin.login("admin", System.getenv("CAFE_ADMIN_PASSWORD"))
                val employee = seller.login("sales", System.getenv("CAFE_SALES_PASSWORD"))
                val all = admin.load()
                val mine = seller.load()
                assertEquals(employee.id, mine.reports.single().salesId)
                assertTrue(all.reports.size > mine.reports.size)
                assertTrue(all.reports.sumOf { it.netFen } > 0)
                val message = mine.messages.first()
                seller.markRead(message.id)
                assertTrue(seller.load().messages.single { it.id == message.id }.read)
                assertFalse(admin.load().messages.single { it.orderId == message.orderId }.read)
                val shipped = all.orders.first { it.status == OrderStatus.SHIPPED }
                assertEquals(shipped.totalFen, admin.payment(shipped.id).paidFen)
                assertEquals(shipped.trackingNo, admin.parcel(shipped.id).trackingNo)
                val bean = all.catalog.first { it.visible && it.skus.isNotEmpty() }
                val sku = bean.skus.first()
                assertFailsWith<ApiException> { seller.ledger(sku.id) }.also { assertEquals(Errors.Forbidden, it.code) }
                val revision = admin.ledger(sku.id).version
                val request = InventoryChange(2, "Delivery", revision)
                val key = "request-" + sku.id
                admin.adjustStock(sku.id, request, key)
                admin.adjustStock(sku.id, request, key)
                val after = admin.ledger(sku.id)
                assertEquals(revision + 1, after.version)
                assertEquals(2, after.movements.first().quantityDelta)
                assertEquals(sku.available + 2, admin.load().catalog.single { it.id == bean.id }.skus.first().available)
                assertFailsWith<ApiException> { admin.adjustStock(sku.id, request, key + "-stale") }
                admin.adjustStock(sku.id, InventoryChange(-2, "Return", after.version), key + "-undo")
                admin.publish(bean.id, Publish(false, bean.bean.version))
                assertFalse(seller.load().catalog.any { it.id == bean.id })
                val hidden = admin.load().catalog.single { it.id == bean.id }
                admin.publish(bean.id, Publish(true, hidden.bean.version))
                assertTrue(seller.load().catalog.any { it.id == bean.id })
                admin.signOut()
                seller.signOut()
            } finally {
                transport.close()
            }
        }
    }

    @Test fun liveDispatchUsesOnlyOrderRequestsAndCanShipAcrossOwners() {
        val origin = System.getenv("CAFE_TEST_API") ?: ""
        assumeTrue(origin.matches(Regex("""http://127\.0\.0\.1:\d+""")))
        runBlocking {
            val transport = newTransport()
            val calls = ConcurrentLinkedQueue<String>()
            val revoked = CompletableDeferred<Int>()
            transport.monitor.subscribe(HttpResponseReceived) { response ->
                val request = response.call.request
                calls.add(request.method.value + " " + request.url.encodedPath)
                if (request.method == HttpMethod.Delete) revoked.complete(response.status.value)
            }
            try {
                val dispatch = StaffApi(origin, transport)
                val actor = dispatch.login("orders", checkNotNull(System.getenv("CAFE_ORDER_PASSWORD")))
                assertEquals(Role.ORDER_MANAGER, actor.role)
                assertEquals(actor, dispatch.profile())
                val list = dispatch.load()
                assertEquals(Workspace(orders = list.orders), list)
                assertTrue(list.orders.map { it.salesId }.distinct().size > 1)
                val forbidden = Sandbox()
                assertFailsWith<ApiException> { dispatch.register(forbidden.draft) }
                assertFailsWith<ApiException> { dispatch.transfer(forbidden.buyer, forbidden.owner) }
                assertFailsWith<ApiException> { dispatch.ledger("sku") }
                assertFailsWith<ApiException> { dispatch.adjustStock("sku", InventoryChange(1, "In", 1), "denied") }
                assertFailsWith<ApiException> { dispatch.publish("bean", Publish(false, 1)) }
                assertFailsWith<ApiException> { dispatch.markRead("message") }
                val row = list.orders.first { it.status == OrderStatus.TO_SHIP && it.salesId == "admin" }
                assertEquals(row, dispatch.detail(row.id))
                assertEquals(row.totalFen, dispatch.payment(row.id).paidFen)
                assertEquals(OrderStatus.SHIPPED, dispatch.ship(row.id, "Dispatch", "TEST087").status)
                assertEquals("TEST087", dispatch.parcel(row.id).trackingNo)
                assertEquals(OrderStatus.SHIPPED, dispatch.load().orders.single { it.id == row.id }.status)
                dispatch.signOut()
                assertEquals(200, withTimeout(5_000) { revoked.await() })
                val staff = "/api/v1/staff"
                val order = "$staff/orders/${row.id}"
                assertEquals(listOf(
                    "GET $staff/login-challenge", "POST $staff/sessions", "GET $staff/profile", "GET $staff/orders",
                    "GET $order", "GET $order/payment", "POST $order/shipment", "GET $order/parcel",
                    "GET $staff/orders", "DELETE /api/v1/common/sessions/current",
                ), calls.toList())
            } finally {
                transport.close()
            }
        }
    }
}
