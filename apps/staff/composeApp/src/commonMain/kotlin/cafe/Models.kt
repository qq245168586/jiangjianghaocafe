package cafe

import kotlinx.serialization.Serializable

private const val PhonePrefixLength = 3
private const val PhoneSuffixLength = 4
internal fun Customer.maskPhone(): Customer = copy(phone =
    if (phone.length <= PhonePrefixLength + PhoneSuffixLength) Copy.masked
    else phone.take(PhonePrefixLength) + Copy.masked + phone.takeLast(PhoneSuffixLength)
)

@Serializable enum class Role { ADMIN, SALES, ORDER_MANAGER }
@Serializable enum class OrderStatus { UNPAID, TO_SHIP, SHIPPED, COMPLETED, CLOSED }

@Serializable data class User(val id: String, val name: String, val role: Role)
@Serializable internal data class Login(val account: String, val password: String) {
    override fun toString() = Copy.masked
}
@Serializable internal data class Session(val token: String, val user: User) {
    override fun toString() = Copy.masked
}
@Serializable data class Customer(
    val id: String, val name: String, val salesId: String, val salesName: String,
    val contact: String, val phone: String, val version: Int,
) {
    override fun toString() = Copy.masked
}
@Serializable data class OrderLine(
    val skuId: String, val name: String, val quantity: Int,
    val priceFen: Long, val weightGrams: Int,
)
@Serializable data class Order(
    val id: String, val customerId: String, val customerName: String, val salesId: String,
    val salesName: String, val totalFen: Long, val status: OrderStatus, val createdAt: String,
    val items: List<OrderLine>, val carrier: String? = null, val trackingNo: String? = null,
) {
    override fun toString() = Copy.masked
}
@Serializable data class Message(
    val id: String, val orderId: String, val customerName: String, val totalFen: Long,
    val createdAt: String, val read: Boolean = false,
) {
    override fun toString() = Copy.masked
}
@Serializable internal data class Shipment(val carrier: String, val trackingNo: String) {
    override fun toString() = Copy.masked
}
@Serializable internal data class Transfer(val salesId: String, val version: Int)
@Serializable internal data class Failure(val code: String)

internal data class Workspace(
    val orders: List<Order> = emptyList(), val customers: List<Customer> = emptyList(),
    val messages: List<Message> = emptyList(), val staff: List<User> = emptyList(),
    val catalog: List<BeanDetail> = emptyList(), val reports: List<SalesReport> = emptyList(),
) {
    override fun toString() = Copy.masked
}
internal enum class Section { Overview, Orders, Customers, Catalog, Messages }
internal val User.ordersOnly get() = role == Role.ORDER_MANAGER
internal fun User.canShip(order: Order) =
    (role == Role.ADMIN || ordersOnly) && order.status == OrderStatus.TO_SHIP
internal fun PayState?.settledFor(order: Order) =
    this != null && orderId == order.id && status == OrderStatus.TO_SHIP && order.status == status &&
        !verifying && !paidAt.isNullOrBlank() && paidFen > 0 && paidFen == order.totalFen
internal fun User.canTransfer() = role == Role.ADMIN
internal fun Workspace.forSales(id: String?): Workspace {
    if (id == null) return this
    return copy(
        orders = orders.filter { it.salesId == id },
        customers = customers.filter { it.salesId == id },
        reports = reports.filter { it.salesId == id },
    )
}
