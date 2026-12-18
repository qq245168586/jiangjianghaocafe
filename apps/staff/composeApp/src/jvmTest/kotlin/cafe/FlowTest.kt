@file:OptIn(androidx.compose.ui.test.ExperimentalTestApi::class)
package cafe

import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.*
import androidx.compose.ui.semantics.SemanticsProperties
import kotlinx.coroutines.*
import kotlin.test.*

class FlowTest {
    private val repo = Sandbox()
    private val scope = CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
    private val state = WorkspaceController(repo, scope)
    @AfterTest fun close() { scope.cancel() }
    private fun ComposeUiTest.open(actor: User? = null, configured: Boolean = true) {
        actor?.let { state.login(it.id, "valid") }
        setContent { ManagementScreen(state, configured) }
    }
    private fun ComposeUiTest.tap(text: String) {
        onNodeWithText(text).performClick()
        waitForIdle()
    }
    private fun ComposeUiTest.field(text: String) = onNode(hasSetTextAction() and hasText(text))
    private fun ComposeUiTest.type(text: String, value: String) {
        field(text).performTextReplacement(value)
        waitForIdle()
    }

    @Test fun loginFailureClearsThePasswordAndRetriesWithAccount() = runComposeUiTest {
        open()
        onNodeWithText(Copy.brand).assertExists()
        onNodeWithText(Copy.slogan).assertExists()
        onNodeWithText(Copy.company).assertExists()
        onNodeWithText(Copy.signIn).assertIsNotEnabled()
        type(Copy.account, " " + repo.owner.id + " ")
        type(Copy.password, "wrong")
        tap(Copy.signIn)
        onNodeWithText(Copy.loginError).assertExists()
        onNodeWithText(Copy.signIn).assertIsNotEnabled()
        field(Copy.password).assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Password))
        type(Copy.password, "valid")
        tap(Copy.signIn)
        onNodeWithText(Copy.team).assertExists()
        tap(Copy.refresh)
        assertEquals(2, repo.loads)
        tap(Copy.logout)
        onNodeWithText(Copy.signIn).assertIsNotEnabled()
        assertFalse(repo.loggedIn)
    }

    @Test fun emptyOriginNeverSendsCredentials() = runComposeUiTest {
        open(configured = false)
        type(Copy.account, repo.seller.id)
        type(Copy.password, "valid")
        onNodeWithText(Copy.unconfigured).assertExists()
        onNodeWithText(Copy.signIn).assertIsNotEnabled()
        assertEquals(0, repo.logins)
    }

    @Test fun ownerFilterAppliesToOrdersAndCustomersButNotInbox() = runComposeUiTest {
        open(repo.owner)
        onNodeWithText(Copy.team).assertExists()
        onNodeWithText(repo.unpaid.id).assertExists()
        onNode(hasText(repo.owner.name) and hasClickAction()).performClick()
        tap(Copy.title(Section.Orders))
        onNodeWithText(Copy.empty).assertExists()
        tap(Copy.title(Section.Customers))
        onNodeWithText(Copy.empty).assertExists()
        tap(Copy.title(Section.Messages))
        onNodeWithText(Copy.all).assertDoesNotExist()
        tap(Copy.newOrder + Copy.gap + repo.paid.id)
        onNodeWithText(Copy.received).assertExists()
        tap(Copy.back)
        tap(Copy.title(Section.Orders))
        tap(Copy.all)
        tap(repo.unpaid.id)
        onNodeWithText(Copy.pending).assertExists()
        onNodeWithText(Copy.ship).assertDoesNotExist()
        tap(Copy.back)
        onNodeWithText(repo.paid.id).assertExists()
    }

    @Test fun shipmentRequiresBothFieldsAndDisablesRepeatedSubmit() = runComposeUiTest {
        open(repo.owner)
        tap(repo.paid.id)
        onNodeWithText(Copy.ship).assertIsNotEnabled()
        type(Copy.carrier, " Courier ")
        onNodeWithText(Copy.ship).assertIsNotEnabled()
        type(Copy.number, " 123 ")
        repo.shipGate = CompletableDeferred()
        tap(Copy.ship)
        onNodeWithText(Copy.ship).assertIsNotEnabled()
        runOnIdle { repo.shipGate!!.complete(Unit) }
        onNodeWithText(Copy.status(OrderStatus.SHIPPED)).assertExists()
        onNodeWithText("Courier" + Copy.gap + "123").assertExists()
        onNodeWithText(Copy.ship).assertDoesNotExist()
        assertEquals(1, repo.shipments)
    }

    @Test fun sellerOnlySeesOwnScopeAndNoTransfer() = runComposeUiTest {
        open(repo.seller)
        onNodeWithText(Copy.own).assertExists()
        onNodeWithText(Copy.all).assertDoesNotExist()
        tap(Copy.title(Section.Customers))
        tap(repo.buyer.name)
        onNodeWithText(Copy.transfer).assertDoesNotExist()
        onNodeWithText(repo.buyer.phone, substring = true).assertDoesNotExist()
        tap(repo.paid.id)
        onNodeWithText(Copy.ship).assertDoesNotExist()
        tap(Copy.back)
        tap(Copy.register)
        onNodeWithText(RegistrationCopy.title).assertExists()
        tap(Copy.back)
        onNodeWithText(RegistrationCopy.title).assertDoesNotExist()
    }

    private fun ComposeUiTest.fillDraft() {
        val draft = repo.draft
        type(RegistrationCopy.name, " " + draft.name + " ")
        type(RegistrationCopy.creditCode, draft.creditCode)
        type(RegistrationCopy.licenseRef, draft.licenseRef)
        type(RegistrationCopy.contact, draft.contact)
        type(RegistrationCopy.phone, draft.phone)
        type(RegistrationCopy.address, draft.address)
    }

    @Test fun soleTraderValidationRetainsDraftAndEmitsOnlyPermittedFields() = runComposeUiTest {
        val submitted = mutableListOf<RegistrationInput>()
        setContent { MaterialTheme { Registration(repo.data.staff, repo.seller, false) { submitted.add(it) } } }
        tap(RegistrationCopy.soleTrader)
        fillDraft()
        tap(RegistrationCopy.save)
        onNodeWithText(RegistrationCopy.required).assertExists()
        assertTrue(submitted.isEmpty())
        type(RegistrationCopy.operatorName, " Director ")
        type(RegistrationCopy.creditCode, "invalid")
        onNodeWithText(RegistrationCopy.invalidCreditCode).assertExists()
        type(RegistrationCopy.creditCode, repo.draft.creditCode)
        type(RegistrationCopy.contact, "X")
        onNodeWithText(RegistrationCopy.invalidContact).assertExists()
        type(RegistrationCopy.contact, repo.draft.contact)
        type(RegistrationCopy.phone, "123")
        onNodeWithText(RegistrationCopy.invalidPhone).assertExists()
        type(RegistrationCopy.phone, repo.draft.phone)
        type(RegistrationCopy.address, "road")
        onNodeWithText(RegistrationCopy.invalidAddress).assertExists()
        type(RegistrationCopy.address, repo.draft.address)
        tap(RegistrationCopy.save)
        assertEquals(repo.draft.copy(type = CustomerType.SOLE_TRADER, operatorName = "Director"), submitted.single())
    }

    @Test fun companyCanAssignSellerAndDropsOperatorOnTypeChange() = runComposeUiTest {
        val submitted = mutableListOf<RegistrationInput>()
        setContent { MaterialTheme { Registration(repo.data.staff, repo.owner, false) { submitted.add(it) } } }
        tap(RegistrationCopy.soleTrader)
        type(RegistrationCopy.operatorName, "Director")
        tap(RegistrationCopy.company)
        field(RegistrationCopy.operatorName).assertDoesNotExist()
        fillDraft()
        tap(RegistrationCopy.owner + Copy.gap + repo.owner.name)
        tap(repo.seller.name)
        tap(RegistrationCopy.save)
        assertEquals(repo.draft.copy(salesId = repo.seller.id), submitted.single())
    }

    @Test fun registrationErrorRetainsDraftThenOpensNewCustomer() = runComposeUiTest {
        open(repo.seller)
        tap(Copy.title(Section.Customers))
        tap(Copy.register)
        fillDraft()
        repo.registerFailure = Errors.Duplicate
        tap(RegistrationCopy.save)
        onNodeWithText(Copy.duplicate).assertExists()
        onNodeWithText(repo.draft.creditCode).assertExists()
        repo.registerFailure = null
        tap(RegistrationCopy.save)
        onNodeWithText(RegistrationCopy.title).assertDoesNotExist()
        onNodeWithText(repo.draft.name).assertExists()
        assertEquals(2, repo.registrations.size)
    }

    @Test fun emptyListsShowNoDataAndKeepNavigation() = runComposeUiTest {
        repo.data = Workspace()
        open(repo.seller)
        for (section in listOf(Section.Orders, Section.Customers, Section.Messages)) {
            tap(Copy.title(section))
            onNodeWithText(Copy.empty).assertExists()
        }
    }
}
