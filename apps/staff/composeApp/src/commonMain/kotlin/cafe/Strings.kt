package cafe

internal fun Copy.status(value: OrderStatus) = when (value) {
    OrderStatus.UNPAID -> orderUnpaid
    OrderStatus.TO_SHIP -> orderToShip
    OrderStatus.SHIPPED -> orderShipped
    OrderStatus.COMPLETED -> orderCompleted
    OrderStatus.CLOSED -> orderClosed
}
internal fun Copy.title(value: Section) = when (value) {
    Section.Overview -> tabOverview
    Section.Orders -> tabOrders
    Section.Customers -> tabCustomers
    Section.Messages -> tabMessages
}

private const val FenPerYuan = 100L
private const val FractionDigits = 2
internal fun money(fen: Long) = Copy.currency + (fen / FenPerYuan) + "." +
    (fen % FenPerYuan).toString().padStart(FractionDigits, '0')
