package cafe

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import kotlinx.serialization.Serializable

@Serializable
internal enum class CustomerType { COMPANY, SOLE_TRADER }

@Serializable
internal data class RegistrationInput(
    val type: CustomerType,
    val name: String,
    val creditCode: String,
    val licenseRef: String,
    val contact: String,
    val phone: String,
    val address: String,
    val operatorName: String? = null,
    val salesId: String? = null,
) {
    override fun toString() = Copy.masked
}

private const val CreditCodeLength = 18
private val ContactLength = 2..40
private val AddressLength = 5..120
private val PhoneFormat = Regex("""1[3-9][0-9]{9}|0[0-9]{2,3}-?[0-9]{7,8}""")

// The server owns code normalization, checksum verification and the global uniqueness check.
internal fun RegistrationInput.issue(): String? = when {
    listOf(name, creditCode, licenseRef, contact, phone, address).any { it.isBlank() } ->
        RegistrationCopy.required
    type == CustomerType.SOLE_TRADER && operatorName.isNullOrBlank() -> RegistrationCopy.required
    creditCode.count { !it.isWhitespace() } != CreditCodeLength -> RegistrationCopy.invalidCreditCode
    contact.length !in ContactLength -> RegistrationCopy.invalidContact
    !PhoneFormat.matches(phone) -> RegistrationCopy.invalidPhone
    address.length !in AddressLength -> RegistrationCopy.invalidAddress
    else -> null
}

@Composable
private fun RegistrationField(
    label: String,
    value: String,
    busy: Boolean,
    keyboard: KeyboardType = KeyboardType.Text,
    change: (String) -> Unit,
) {
    OutlinedTextField(
        value = value,
        onValueChange = change,
        label = { Text(label) },
        singleLine = true,
        enabled = !busy,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun RegistrationOwner(
    owners: List<User>,
    selected: User?,
    busy: Boolean,
    choose: (String) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(
            onClick = { expanded = true },
            enabled = !busy,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text(RegistrationCopy.owner + Copy.gap + (selected?.name ?: RegistrationCopy.chooseOwner))
        }
        DropdownMenu(expanded = expanded && !busy, onDismissRequest = { expanded = false }) {
            owners.forEach { owner ->
                DropdownMenuItem(
                    text = { Text(owner.name) },
                    onClick = {
                        choose(owner.id)
                        expanded = false
                    },
                )
            }
        }
    }
}

@Composable
internal fun Registration(
    staff: List<User>,
    current: User,
    busy: Boolean,
    submit: (RegistrationInput) -> Unit,
) {
    var soleTrader by remember(current.id) { mutableStateOf(false) }
    var name by remember(current.id) { mutableStateOf("") }
    var operatorName by remember(current.id) { mutableStateOf("") }
    var creditCode by remember(current.id) { mutableStateOf("") }
    var licenseRef by remember(current.id) { mutableStateOf("") }
    var contact by remember(current.id) { mutableStateOf("") }
    var phone by remember(current.id) { mutableStateOf("") }
    var address by remember(current.id) { mutableStateOf("") }
    var ownerId by remember(current.id) { mutableStateOf(current.id) }
    var attempted by remember(current.id) { mutableStateOf(false) }

    val canAssign = current.role == Role.ADMIN
    val owners = remember(current, staff) { (listOf(current) + staff).distinctBy { it.id } }
    val selected = owners.find { it.id == ownerId }
    val input = RegistrationInput(
        type = if (soleTrader) CustomerType.SOLE_TRADER else CustomerType.COMPANY,
        name = name.trim(),
        operatorName = operatorName.trim().takeIf { soleTrader },
        creditCode = creditCode.trim(),
        licenseRef = licenseRef.trim(),
        contact = contact.trim(),
        phone = phone.trim(),
        address = address.trim(),
        salesId = if (canAssign) selected?.id else null,
    )
    val issue = if (canAssign && selected == null) RegistrationCopy.chooseOwner else input.issue()

    Panel {
        Text(RegistrationCopy.title, style = MaterialTheme.typography.titleLarge)
        Caption(RegistrationCopy.temporary)
        Row(horizontalArrangement = Arrangement.spacedBy(Style.gap)) {
            CustomerType.entries.forEach { kind ->
                FilterChip(
                    selected = input.type == kind,
                    onClick = { soleTrader = kind == CustomerType.SOLE_TRADER },
                    label = { Text(RegistrationCopy.typeName(kind)) },
                    enabled = !busy,
                )
            }
        }
        RegistrationField(RegistrationCopy.name, name, busy) { name = it }
        if (soleTrader) {
            RegistrationField(RegistrationCopy.operatorName, operatorName, busy) { operatorName = it }
        }
        RegistrationField(RegistrationCopy.creditCode, creditCode, busy) { creditCode = it }
        RegistrationField(RegistrationCopy.licenseRef, licenseRef, busy) { licenseRef = it }
        LocalCatalogApi.current?.let { api ->
            LicensePicker(api, busy) { ref, result ->
                licenseRef = ref
                result?.creditCode?.takeIf(String::isNotBlank)?.let { creditCode = it }
                if (name.isBlank()) result?.name?.let { name = it }
                if (soleTrader && operatorName.isBlank()) result?.operatorName?.let { operatorName = it }
            }
        }
        HorizontalDivider()
        RegistrationField(RegistrationCopy.contact, contact, busy) { contact = it }
        RegistrationField(RegistrationCopy.phone, phone, busy, KeyboardType.Phone) { phone = it }
        RegistrationField(RegistrationCopy.address, address, busy) { address = it }
        if (canAssign) {
            RegistrationOwner(owners, selected, busy) { ownerId = it }
        } else {
            PairLine(RegistrationCopy.owner, current.name)
        }
        if (attempted && issue != null) {
            Text(issue, color = MaterialTheme.colorScheme.error)
        } else {
            Caption(RegistrationCopy.assigned)
        }
        Button(
            onClick = {
                attempted = true
                if (issue == null && !busy) submit(input)
            },
            enabled = !busy,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text(if (busy) RegistrationCopy.saving else RegistrationCopy.save)
        }
    }
}
