package cafe

import kotlin.math.absoluteValue
import kotlin.time.Duration.Companion.hours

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
    Section.Catalog -> tabCatalog
    Section.Messages -> tabMessages
}

private const val FenPerYuan = 100L
private const val FractionDigits = 2
private const val GramsPerKg = 1000L
private const val GramDigits = 3
private val ChinaOffset = 8.hours
internal fun money(fen: Long): String {
    val sign = if (fen < 0) "-" else ""
    return sign + Copy.currency + (fen / FenPerYuan).absoluteValue + "." +
        (fen % FenPerYuan).absoluteValue.toString().padStart(FractionDigits, '0')
}
internal fun compactMoney(fen: Long): String {
    val whole = (fen / FenPerYuan).absoluteValue.toString().reversed().chunked(3).joinToString(",").reversed()
    val tail = if (fen % FenPerYuan == 0L) "" else money(fen).takeLast(FractionDigits + 1)
    return (if (fen < 0) "-" else "") + Copy.currency + whole + tail
}
internal fun weight(grams: Long): String {
    val whole = grams / GramsPerKg
    val remainder = (grams % GramsPerKg).absoluteValue
    if (remainder == 0L) return whole.toString() + Copy.kg
    if (whole == 0L) return grams.toString() + Copy.grams
    val tail = remainder.toString().padStart(GramDigits, '0').trimEnd('0')
    return whole.toString() + "." + tail + Copy.kg
}

@OptIn(kotlin.time.ExperimentalTime::class)
internal fun localTime(raw: String) = runCatching {
    val time = (kotlin.time.Instant.parse(raw) + ChinaOffset).toString()
    time.substring(5, 10) + " " + time.substring(11, 16)
}.getOrDefault(raw)
