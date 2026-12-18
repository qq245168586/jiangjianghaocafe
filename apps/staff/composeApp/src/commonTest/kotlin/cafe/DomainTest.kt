package cafe

import kotlin.test.*

class DomainTest {
    private val boss = User("a", "A", Role.ADMIN)
    private val seller = User("s", "S", Role.SALES)
    private val unPaid = Order("1", "c", "C", seller.id, seller.name, 152000,
        OrderStatus.UNPAID, "2026-01-02T00:00:00Z", emptyList())

    @Test fun entitlement() {
        for (status in OrderStatus.entries) {
            val row = unPaid.copy(status = status)
            assertEquals(status == OrderStatus.TO_SHIP, boss.canShip(row))
            assertFalse(seller.canShip(row))
            assertTrue(Copy.status(status).isNotBlank())
        }
        assertTrue(boss.canTransfer())
        assertFalse(seller.canTransfer())
    }

    @Test fun ownershipFollowsTheSnapshot() {
        val customer = Customer("c", "C", boss.id, boss.name, "x", "123", 2)
        val state = Workspace(orders = listOf(unPaid), customers = listOf(customer))
        assertEquals(1, state.forSales(seller.id).orders.size)
        assertTrue(state.forSales(seller.id).customers.isEmpty())
        assertEquals(1, state.forSales(boss.id).customers.size)
        assertTrue(state.forSales(boss.id).orders.isEmpty())
    }

    @Test fun integerMoney() {
        assertEquals("¥1520.00", money(unPaid.totalFen))
        assertEquals("¥0.01", money(1))
        assertEquals("-¥12.05", money(-1205))
        assertEquals("-¥0.01", money(-1))
    }
}
