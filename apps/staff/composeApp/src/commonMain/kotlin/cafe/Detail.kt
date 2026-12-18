package cafe

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable internal fun Detail(state: WorkspaceController, user: User, order: Order) {
    var carrier by remember(order.id) { mutableStateOf("") }
    var tracking by remember(order.id) { mutableStateOf("") }
    Panel {
        PairLine(order.customerName, Copy.status(order.status), Brand.caramel)
        Caption(order.id + Copy.gap + localTime(order.createdAt))
        Caption(Copy.orderSales + Copy.separator + order.salesName)
        HorizontalDivider()
        order.items.forEach { line ->
            PairLine(line.name + Copy.gap + weight(line.weightGrams.toLong()) + Copy.itemMark + line.quantity + Copy.bags,
                money(line.quantity * line.priceFen))
        }
        HorizontalDivider()
        val freight = order.totalFen - order.items.sumOf { it.quantity * it.priceFen }
        if (freight > 0 && order.items.isNotEmpty()) PairLine(Copy.serviceFreight, money(freight))
        PairLine(Copy.total, money(order.totalFen))
        when (order.status) {
            OrderStatus.UNPAID -> Caption(Copy.pending)
            OrderStatus.TO_SHIP -> Caption(when {
                state.payment.settledFor(order) -> Copy.received
                state.busy -> Copy.checkingPayment
                else -> Copy.dispatchVerify
            })
            else -> order.trackingNo?.let { Caption(listOfNotNull(order.carrier, it).joinToString(Copy.gap)) }
        }
        state.payment?.takeIf { it.orderId == order.id }?.let { payment ->
            if (payment.verifying && order.status != OrderStatus.TO_SHIP) Caption(Copy.checkingPayment)
            if (payment.paidAt != null) {
                PairLine(Copy.getPaid, money(payment.paidFen), Style.success)
                Caption(Copy.paidAt + Copy.separator + localTime(payment.paidAt))
            }
        }
        state.parcel?.let { parcel ->
            HorizontalDivider(color = Style.border)
            Text(Copy.shippingHistory, fontWeight = FontWeight.SemiBold)
            parcel.history.forEach { event ->
                val label = OrderStatus.entries.find { it.name == event.text }?.let { Copy.status(it) } ?: event.text
                Caption(localTime(event.at) + Copy.gap + label)
            }
        }
        if (user.canShip(order) && state.payment.settledFor(order)) {
            OutlinedTextField(carrier, { carrier = it }, Modifier.fillMaxWidth(), singleLine = true,
                label = { Text(Copy.carrier) }, shape = Style.control)
            OutlinedTextField(tracking, { tracking = it }, Modifier.fillMaxWidth(), singleLine = true,
                label = { Text(Copy.number) }, shape = Style.control)
            Button({ state.ship(carrier, tracking) }, Modifier.fillMaxWidth().heightIn(min = 50.dp), shape = Style.control,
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
        state.management?.let { BuyerInvitation(it, customer, state.busy) }
        if (user.canTransfer()) {
            state.data.staff.filter { it.id != customer.salesId }.forEach { person ->
                FilterChip(next == person, { next = person }, { Text(person.name) })
            }
            Button({ next?.let(state::transfer) }, enabled = !state.busy && next != null) { Text(Copy.transfer) }
        }
    }
}
