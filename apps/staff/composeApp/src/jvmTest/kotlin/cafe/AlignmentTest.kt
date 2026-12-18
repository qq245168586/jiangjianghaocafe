package cafe

import kotlin.test.*
import kotlinx.coroutines.*
import org.junit.Assume.assumeTrue

class AlignmentTest {
    private fun message(id: String, read: Boolean = false) = Message(id, "ord-$id", "Name", 100, "2026-12-01T00:00:00Z", read)

    @Test fun onlyFreshUnreadOrdersAndNoReplay() {
        val inbox = InboxDelta()
        assertTrue(inbox.observe(listOf(message("old"))).isEmpty())
        assertEquals(listOf("fresh"), inbox.observe(listOf(message("fresh"), message("seen",true), message("old"),message("fresh"))))
        assertTrue(inbox.observe(emptyList()).isEmpty())
        assertTrue(inbox.observe(listOf(message("old"),message("fresh"))).isEmpty())
        assertTrue(InboxDelta().observe(listOf(message("fresh"))).isEmpty())
    }
    @Test fun notificationOpensOnlyCurrentInbox() {
        val api=Sandbox()
        val scope=CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
        try {
            val controller=WorkspaceController(api,scope)
            controller.login(api.owner.id,"valid")
            assertFalse(controller.openNotification("foreign"))
            assertNull(controller.detail)
            val row=controller.data.messages.first()
            assertTrue(controller.openNotification(row.id))
            assertEquals(row.orderId,controller.detail?.id)
            assertTrue(controller.data.messages.first{it.id==row.id}.read)
            controller.signOut()
            assertFalse(controller.openNotification(row.id))
        } finally { scope.cancel() }
    }
    @Test fun exportsAndMembershipRespectRoles() {
        assertTrue(Role.ADMIN.canInvite(Role.ORDER_MANAGER))
        assertFalse(Role.ADMIN.canInvite(Role.ADMIN))
        assertFalse(Role.SALES.canInvite(Role.SALES))
        assertFalse(Role.SALES.exports().contains(ExportKind.INVOICES))
        assertTrue(Role.ORDER_MANAGER.exports().isEmpty())
        assertEquals(3,Role.ADMIN.exports().size)
        assertTrue(ReportPeriod("2026-02-01","2026-02-28").isValid())
        assertFalse(ReportPeriod("2026-02-30","2026-03-01").isValid())
        assertFalse(ReportPeriod("2026-03-01","2026-02-01").isValid())
    }
    @Test fun fileTicketsStayAtTrustedOrigin(){
        val base="https://example.com"
        val path="/mock-storage/abc-def"
        assertTrue(signedURL(base,base+path,FileScope.Storage))
        for(bad in listOf(base+".invalid"+path,base+path+"?key=3",base+path+"/../../private",base+"/api/v1/staff",base+path+"#target"))
            assertFalse(signedURL(base,bad,FileScope.Storage))
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",staffDigest("abc".encodeToByteArray()))
    }
    @Test fun paidTrendUsesBeijingAndIgnoresUnpaid() {
        val store = Sandbox()
        val now = "2026-12-31T16:30:00Z"
        val rows = paidDays(listOf(
            store.paid.copy(createdAt = "2026-12-31T16:00:00Z"),
            store.paid.copy(createdAt = "2026-12-31T15:59:59Z", totalFen = 3500),
            store.unpaid.copy(createdAt = now),
            store.paid.copy(createdAt = "2026-12-31T17:00:00Z")
        ), 7, now)
        assertEquals(7, rows.size)
        assertEquals(3500L, rows["2026-12-31"])
        assertEquals(store.paid.totalFen, rows["2027-01-01"])
    }
    @Test fun webParityAgainstIsolatedGo() {
        val base=System.getenv("CAFE_TEST_API")?:""
        assumeTrue(base.matches(Regex("""http://127\.0\.0\.1:\d+""")))
        runBlocking {
            val http=newTransport()
            try{
                val client=StaffApi(base,http)
                client.login("admin",System.getenv("CAFE_ADMIN_PASSWORD"))
                val management=checkNotNull(client.management)
                val device = PushDevice(java.util.UUID.randomUUID().toString(),"IOS","ab".repeat(32))
                assertFalse(management.bind(device))
                management.unbind(device.id)
                assertTrue(management.employees().any{it.role==Role.ORDER_MANAGER})
                val period=ReportPeriod.endingAt()
                assertTrue(management.report(period).isNotEmpty())
                assertTrue(management.export(period,ExportKind.ORDERS).isNotEmpty())
                val invite=management.inviteEmployee("Test Operator","13800007684",Role.ORDER_MANAGER)
                assertTrue(invite.id.isNotEmpty())
                val customer=client.load().customers.first()
                assertTrue(management.inviteBuyer(customer,"13800007687").inviteId?.isNotBlank() == true)
                client.signOut()
                assertFails { management.employees() }
                client.login("sales",System.getenv("CAFE_SALES_PASSWORD"))
                assertFails { management.employees() }
                val mine=checkNotNull(client.management)
                assertFailsWith<ApiException>{ mine.employees() }
                assertFailsWith<ApiException>{ mine.export(period,ExportKind.INVOICES) }
                assertTrue(mine.report(period).all{it.salesId=="sales"})
                client.signOut()
                client.login("orders",System.getenv("CAFE_ORDER_PASSWORD"))
                assertNull(client.management)
                client.signOut()
            }finally{http.close()}
        }
    }
}
