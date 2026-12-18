package cafe

internal fun RegistrationCopy.typeName(type: CustomerType) = when (type) {
    CustomerType.COMPANY -> company
    CustomerType.SOLE_TRADER -> soleTrader
}

