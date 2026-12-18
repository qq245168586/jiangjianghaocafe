package cafe

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier

@Composable internal fun Detail(state: WorkspaceController, user: User, order: Order) {
    var carrier by remember(order.id) { mutableStateOf("") }
    var tracking by remember(order.id) { mutableStateOf("") }
    Panel {
        PairLine(order.customerName, Copy.status(order.status), Brand.caramel)
        Caption(order.id)
        Caption(Copy.orderSales + Copy.separator + order.salesName)
        HorizontalDivider()
        order.items.forEach { line ->
            PairLine(line.name + Copy.itemMark + line.quantity + Copy.bags, money(line.quantity * line.priceFen))
        }
        HorizontalDivider()
        PairLine(Copy.total, money(order.totalFen))
        when (order.status) {
            OrderStatus.UNPAID -> Caption(Copy.pending)
            OrderStatus.TO_SHIP -> Caption(Copy.received)
            else -> order.trackingNo?.let { Caption(listOfNotNull(order.carrier, it).joinToString(Copy.gap)) }
        }
        if (user.canShip(order)) {
            OutlinedTextField(carrier, { carrier = it }, Modifier.fillMaxWidth(), singleLine = true,
                label = { Text(Copy.carrier) })
            OutlinedTextField(tracking, { tracking = it }, Modifier.fillMaxWidth(), singleLine = true,
                label = { Text(Copy.number) })
            Button({ state.ship(carrier, tracking) }, Modifier.fillMaxWidth(),
                enabled = !state.busy && carrier.isNotBlank() && tracking.isNotBlank()) { Text(Copy.ship) }
        }
    }
}
@Composable internal fun Profile(state: WorkspaceController, user: User, customer: Customer) {
    var next by remember(customer.id, customer.version) { mutableStateOf<User?>(null) }
    Panel {
        Text(customer.name, style = MaterialTheme.typography.titleLarge)
        Caption(customer.contact + Copy.gap + customer.phone)
        PairLine(Copy.currentSales, customer.salesName)
        if (user.canTransfer()) {
            state.data.staff.filter { it.id != customer.salesId }.forEach { person ->
                FilterChip(next == person, { next = person }, { Text(person.name) })
            }
            Button({ next?.let(state::transfer) }, enabled = !state.busy && next != null) { Text(Copy.transfer) }
        }
    }
}
