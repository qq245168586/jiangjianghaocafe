package cafe

import androidx.compose.ui.graphics.vector.PathParser
import kotlin.test.*

class DomainTest {
    private val boss = User("a", "A", Role.ADMIN)
    private val seller = User("s", "S", Role.SALES)
    private val unPaid = Order("1", "c", "C", seller.id, seller.name, 152000,
        OrderStatus.UNPAID, "2026-01-02T00:00:00Z", emptyList())

    @Test fun entitlement() {
        val dispatch = User("d", "D", Role.ORDER_MANAGER)
        assertFalse(dispatch.canTransfer())
        for (status in OrderStatus.entries) {
            val row = unPaid.copy(status = status)
            assertEquals(status == OrderStatus.TO_SHIP, boss.canShip(row))
            assertFalse(seller.canShip(row))
            assertEquals(status == OrderStatus.TO_SHIP, dispatch.canShip(row))
            assertTrue(Copy.status(status).isNotBlank())
        }
        assertTrue(boss.canTransfer())
        assertFalse(seller.canTransfer())
        for (glyph in Glyph.entries) {
            val bounds = PathParser().parsePathString(glyph.vector).toPath().getBounds()
            assertTrue(bounds.left >= 0f && bounds.top >= 0f && bounds.right <= 24f && bounds.bottom <= 24f,
                "${glyph.name} outside the icon viewport: $bounds")
        }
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
        assertEquals("30.5 kg", weight(30500))
        assertEquals("1.05 kg", weight(1050))
        assertEquals("1.001 kg", weight(1001))
        assertEquals("-1.001 kg", weight(-1001))
        assertEquals("1 kg", weight(1000))
        assertEquals("250 g", weight(250))
        assertEquals("0 kg", weight(0))
        assertEquals("-9223372036854775.808 kg", weight(Long.MIN_VALUE))
    }
}
