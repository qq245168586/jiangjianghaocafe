package cafe

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*

private val MobileNumber = Regex("1[0-9]{10}")

internal class Task(private val scope: CoroutineScope) {
    var busy by mutableStateOf(false)
        private set
    var warning by mutableStateOf<String?>(null)
    fun run(action: suspend () -> Unit) {
        if (busy) return
        warning = null
        busy = true
        scope.launch {
            try { action() }
            catch (e: CancellationException) { throw e }
            catch (e: ApiException) { warning = e.label() }
            catch (_: Exception) { warning = Copy.problem }
            finally { busy = false }
        }
    }
}
@Composable internal fun TaskFeedback(task: Task) {
    if (task.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    task.warning?.let { Text(it,color = MaterialTheme.colorScheme.error) }
}
@Composable private fun PhoneInput(phone: String, label: String, busy: Boolean, change: (String) -> Unit) {
    OutlinedTextField(phone, { if (it.length <= 11 && it.all(Char::isDigit)) change(it) },
        Modifier.fillMaxWidth(), singleLine = true, enabled = !busy, label = { Text(label) },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), shape = Style.control)
}
@Composable internal fun TeamManager(state: WorkspaceController, api: ManagementApi, clients: (String) -> Unit) {
    if (state.user?.role != Role.ADMIN) return
    val scope = rememberCoroutineScope()
    val task = remember { Task(scope) }
    var staff by remember { mutableStateOf(emptyList<User>()) }
    var editing by remember { mutableStateOf(false) }
    var account by remember { mutableStateOf<String?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    LaunchedEffect(api,refresh,state.refreshId) { task.run { staff = api.employees() } }
    Column(verticalArrangement = Arrangement.spacedBy(Style.gap)) {
        if (editing) Panel {
            var name by remember { mutableStateOf("") }
            var phone by remember { mutableStateOf("") }
            var role by remember { mutableStateOf(Role.SALES) }
            Text(Copy.inviteEmployee,fontWeight=FontWeight.Bold)
            OutlinedTextField(name,{ name=it },Modifier.fillMaxWidth(),enabled=!task.busy,singleLine=true,
                label={Text(Copy.employeeName)},shape=Style.control)
            PhoneInput(phone,Copy.employeePhone,task.busy) { phone=it }
            Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                listOf(Role.SALES,Role.ORDER_MANAGER).forEach { option ->
                    FilterChip(role == option,{role=option},{Text(roleName(option))},enabled=!task.busy)
                }
            }
            if (role == Role.ORDER_MANAGER) Caption(Copy.dispatchNote)
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                TextButton({ editing=false; task.warning=null }, enabled=!task.busy) { Text(Copy.cancelAction) }
                Button({ task.run {
                    val created = api.inviteEmployee(name,phone,role)
                    account = created.id
                    editing = false
                    refresh++
                } },enabled=!task.busy && name.isNotBlank() && MobileNumber.matches(phone),shape=Style.control) {
                    Text(Copy.inviteEmployee)
                }
            }
        } else Button({ editing=true; account=null },Modifier.fillMaxWidth(),enabled=!task.busy,shape=Style.control) {
            Text(Copy.inviteEmployee)
        }
        account?.let { Caption(Copy.employeeCreated + Copy.separator + it) }
        TaskFeedback(task)
        if (!task.busy && staff.isEmpty()) Caption(Copy.employeesBlank)
        staff.forEach { person ->
            Panel {
                PairLine(person.name,roleName(person.role),Brand.caramel)
                Caption(Copy.account + Copy.separator + person.id)
                if (!person.ordersOnly && state.data.staff.any { it.id == person.id }) {
                    val owned = state.data.customers.count { it.salesId == person.id }
                    TextButton({clients(person.id)},enabled=!state.busy) {
                        Text(Copy.openClients + Copy.separator + owned + Copy.firms)
                    }
                }
            }
        }
    }
}
private fun roleName(role: Role) = when(role) {
    Role.ADMIN -> Copy.userAdmin
    Role.SALES -> Copy.salesRole
    Role.ORDER_MANAGER -> Copy.dispatchRole
}

@Suppress("DEPRECATION")
@Composable internal fun BuyerInvitation(api: ManagementApi, customer: Customer, busy: Boolean) {
    var show by remember(customer.id,customer.version) { mutableStateOf(false) }
    if (!show) {
        OutlinedButton({show=true},Modifier.fillMaxWidth(),enabled=!busy,shape=Style.control) { Text(Copy.inviteBuyer) }
        return
    }
    val scope = rememberCoroutineScope()
    val task = remember { Task(scope) }
    var phone by remember { mutableStateOf("") }
    var link by remember { mutableStateOf<AccessLink?>(null) }
    val result = link
    if (result == null) {
        PhoneInput(phone,Copy.buyerPhone,task.busy) { phone=it }
        TaskFeedback(task)
        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            TextButton({ show=false },enabled=!task.busy) { Text(Copy.cancelAction) }
            Button({ task.run { link=api.inviteBuyer(customer,phone); phone="" } },
                enabled=MobileNumber.matches(phone) && !busy && !task.busy,shape=Style.control) { Text(Copy.createLink) }
        }
    } else {
        val token = result.inviteId ?: result.url
        val clipboard = LocalClipboardManager.current
        var copied by remember { mutableStateOf(false) }
        Text(token)
        Caption(Copy.expires + Copy.separator + localTime(result.expiresAt))
        TextButton({ clipboard.setText(AnnotatedString(token)); copied=true }) { Text(if(copied) Copy.copiedLink else Copy.copyLink) }
    }
}

@Composable internal fun LicensePicker(api: ManagementApi, busy: Boolean, receive: (String, LicenseInfo?) -> Unit) {
    val scope = rememberCoroutineScope()
    val task = remember { Task(scope) }
    var hint by remember { mutableStateOf<String?>(null) }
    val pick = rememberProductPicker { bytes ->
        hint = null
        if (bytes.size !in 1..MaxImageBytes) task.warning = Copy.imageFailed
        else task.run {
            val ref = api.uploadLicense(bytes)
            val result = try { api.recognize(ref) }
                catch (e: CancellationException) { throw e }
                catch (_: Exception) { null }
            receive(ref,result)
            hint = if (result?.creditCode.isNullOrBlank()) Copy.licenseManual else Copy.licenseReview
        }
    }
    OutlinedButton(pick,Modifier.fillMaxWidth(),enabled=!busy && !task.busy,shape=Style.control) { Text(Copy.licenseChoose) }
    hint?.let { Caption(it) }
    TaskFeedback(task)
}
