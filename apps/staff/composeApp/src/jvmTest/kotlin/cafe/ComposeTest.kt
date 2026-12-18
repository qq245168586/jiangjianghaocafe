@file:OptIn(androidx.compose.ui.test.ExperimentalTestApi::class)
package cafe

import androidx.compose.ui.test.*
import androidx.compose.material3.MaterialTheme
import kotlinx.coroutines.*
import kotlin.test.*

class ComposeTest {
    private val repo = Sandbox()
    private val scope = CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
    private val state = WorkspaceController(repo, scope)
    @AfterTest fun end() { scope.cancel() }

    @Test fun profileHidesRawPhoneAndOnlyOffersValidTransfer() = runComposeUiTest {
        state.login(repo.owner.id, "valid")
        state.openCustomer(repo.buyer)
        setContent { MaterialTheme { Profile(state, repo.owner, state.profile!!) } }
        onNodeWithText(repo.buyer.phone, substring = true).assertDoesNotExist()
        onNodeWithText("139****1234", substring = true).assertExists()
        onNodeWithText(Copy.transfer).assertIsNotEnabled()
        onNodeWithText(repo.owner.name).performClick()
        onNodeWithText(Copy.transfer).assertIsEnabled().performClick()
        waitForIdle()
        assertEquals(1, repo.transfers)
        onNodeWithText(Copy.transfer).assertIsNotEnabled()
    }

    @Test fun sellerCannotShipPaidOrder() = runComposeUiTest {
        state.login(repo.seller.id, "valid")
        state.openOrder(repo.paid.id)
        setContent { MaterialTheme { Detail(state, repo.seller, repo.paid) } }
        onNodeWithText(Copy.received).assertExists()
        onNodeWithText(Copy.ship).assertDoesNotExist()
        onNodeWithText(Copy.carrier).assertDoesNotExist()
        onNodeWithText(Copy.getPaid).assertExists()
        onNodeWithText(Copy.total).assertExists()
        // The single line item, order total and verified receipt are equal in this fixture.
        onAllNodesWithText(money(repo.paid.totalFen)).assertCountEquals(3)
    }

    @Test fun cardShowsAmountAndEmitsOnlyItsOwnId() = runComposeUiTest {
        var orderId: String? = null
        setContent { MaterialTheme { OrderCard(repo.unpaid) { orderId = it } } }
        onNodeWithText(money(repo.unpaid.totalFen)).assertExists()
        onNodeWithText(Copy.status(repo.unpaid.status)).assertExists()
        onNodeWithText(repo.unpaid.id).performClick()
        assertEquals(repo.unpaid.id, orderId)
    }
}
