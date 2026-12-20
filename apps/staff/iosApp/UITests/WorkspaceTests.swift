import XCTest

// Credentials belong to the test runner. The application receives ordinary keyboard input.
final class WorkspaceTests: XCTestCase {
    private let app = XCUIApplication()
    private let environment = ProcessInfo.processInfo.environment

    override func setUp() {
        continueAfterFailure = false
        app.launch()
    }

    #if CAFE_ENV_PICKER
    func testDebugEnvironmentSelection() {
        XCTAssertFalse(item("staff-account").exists)
        let preview = awaitEnabled("staff-environment-test")
        _ = awaitItem("staff-environment-production")
        #if targetEnvironment(simulator)
        XCTAssertTrue(item("staff-environment-development").exists)
        #endif
        capture("environments")
        preview.tap()
        verifyConfiguredLogin(canRemember: true)
        XCTAssertFalse(item("staff-environment-test").exists)
        app.terminate()
        app.launch()
        _ = awaitEnabled("staff-environment-test")
        #if targetEnvironment(simulator)
        awaitEnabled("staff-environment-development").tap()
        verifyConfiguredLogin(canRemember: false)
        #endif
    }
    #else
    func testFixedEnvironmentGoesStraightToLogin() {
        verifyConfiguredLogin(canRemember: true)
        XCTAssertFalse(item("staff-environment-test").exists)
    }
    #endif

    private func verifyConfiguredLogin(canRemember: Bool) {
        let account = awaitItem("staff-account")
        XCTAssertEqual(account.elementType, .textField)
        XCTAssertEqual(awaitItem("staff-password").elementType, .secureTextField)
        let remember = item("staff-remember")
        XCTAssertEqual(remember.exists, canRemember)
        if canRemember {
            XCTAssertFalse(remember.isSelected)
            capture("native-login")
            remember.tap()
            XCTAssertTrue(remember.isSelected)
            remember.tap()
        }
        account.tap()
        app.typeText("probe")
        awaitItem("staff-password").tap()
        app.typeText("x")
        // A missing origin disables this button even when the form is complete.
        _ = awaitEnabled("staff-submit")
    }

    private func openLogin() {
        #if CAFE_ENV_PICKER && targetEnvironment(simulator)
        awaitEnabled("staff-environment-development").tap()
        #elseif CAFE_ENV_PICKER
        awaitEnabled("staff-environment-test").tap()
        #endif
    }

    private func item(_ identifier: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: identifier).firstMatch
    }

    private func awaitItem(_ identifier: String) -> XCUIElement {
        let value = item(identifier)
        XCTAssertTrue(value.waitForExistence(timeout: 18), identifier)
        return value
    }

    private func capture(_ label: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = label
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func awaitEnabled(_ identifier: String) -> XCUIElement {
        let value = awaitItem(identifier)
        let enabled = expectation(for: NSPredicate(format: "enabled == true"), evaluatedWith: value)
        wait(for: [enabled], timeout: 20)
        return value
    }

    private func visibleOrder() throws -> XCUIElement {
        // Compose can enumerate the clipped bottom row first after a filter change.
        let rows = app.buttons.matching(identifier: "dispatch-order").allElementsBoundByIndex
        return try XCTUnwrap(rows.filter { $0.isHittable }.min { $0.frame.minY < $1.frame.minY })
    }

    private func assertIncompleteForm(_ stage: String) {
        let submit = awaitItem("staff-submit")
        // A failed disabled-state check must not prevent testing the other roles.
        let original = continueAfterFailure
        continueAfterFailure = true
        defer { continueAfterFailure = original }
        XCTContext.runActivity(named: "Incomplete form: " + stage) { _ in
            XCTAssertFalse(submit.isEnabled, stage)
        }
    }

    private func checkCatalog(onBehalfOf account: String) {
        guard account == "admin" else {
            XCTAssertFalse(item("catalog-manager").exists)
            XCTAssertFalse(item("catalog-new-product").exists)
            return
        }
        awaitEnabled("catalog-manager").tap()
        _ = awaitItem("catalog-new-category")
        capture("admin-categories")
        awaitEnabled("catalog-new-category").tap()
        _ = awaitItem("catalog-category-name")
        capture("admin-category-form")
        awaitEnabled("catalog-cancel").tap()
        awaitEnabled("catalog-done").tap()
        awaitEnabled("catalog-new-product").tap()
        for field in ["catalog-product-name", "catalog-spec-name", "catalog-price", "catalog-stock"] {
            _ = awaitItem(field)
        }
        XCTAssertFalse(item("catalog-alert").exists)
        capture("admin-product-form")
        // An empty draft must be rejected locally. Never save a valid product on the shared server.
        awaitEnabled("catalog-submit").tap()
        _ = awaitItem("catalog-error")
        capture("admin-product-required")
        awaitEnabled("catalog-cancel").tap()
        _ = awaitItem("catalog-new-product")
    }

    private func signIn(_ account: String, key: String) throws {
        guard let password = environment[key], !password.isEmpty else {
            throw XCTSkip("Set the runner-only staff credential")
        }
        let user = awaitItem("staff-account")
        assertIncompleteForm("empty")
        user.tap()
        app.typeText(account)
        assertIncompleteForm("missing password")
        let secure = awaitItem("staff-password")
        secure.tap()
        app.typeText(password)
        awaitEnabled("staff-submit").tap()
    }

    private func check(_ account: String, key: String, dispatch: Bool = false) throws {
        try signIn(account, key: key)
        if dispatch {
            _ = awaitItem("dispatch-desk")
            _ = awaitEnabled("staff-logout")
            for key in ["overview-sales", "nav-Overview", "nav-Orders", "nav-Customers", "nav-Catalog", "nav-Messages"] {
                XCTAssertFalse(item(key).exists, key)
            }
            capture(account + "-desk")
            if item("dispatch-order").exists {
                try visibleOrder().tap()
                _ = awaitItem("dispatch-loaded")
                capture(account + "-paid")
                awaitEnabled("dispatch-back").tap()
            }
            awaitItem("dispatch-all").tap()
            _ = awaitItem("dispatch-order")
            capture(account + "-orders")
            try visibleOrder().tap()
            _ = awaitItem("dispatch-loaded")
            capture(account + "-detail")
            awaitEnabled("dispatch-back").tap()
        } else {
            _ = awaitItem("overview-sales")
            _ = awaitEnabled("staff-logout")
            #if !CAFE_ENV_PICKER
            if account == "sales" {
                // Do not opt into password storage. The refresh entry alone must restore this session.
                app.terminate()
                app.launch()
                _ = awaitItem("overview-sales")
                XCTAssertFalse(item("staff-account").exists)
                capture("sales-restored")
            }
            #endif
            XCTAssertFalse(item("dispatch-desk").exists)
            capture(account + "-overview")
            if account == "admin" {
                // Repeated navigation also exercises a refresh while lists are being replaced.
                for _ in 0..<6 {
                    item("nav-Orders").tap()
                    item("nav-Overview").tap()
                    XCTAssertTrue(item("overview-sales").exists)
                }
            }
            for section in ["Orders", "Customers", "Catalog", "Messages"] {
                awaitItem("nav-" + section).tap()
                if section == "Messages" {
                    _ = awaitItem("staff-notifications")
                    if account == "admin", environment["CAFE_SIMULATOR_ALERTS"] == "1" {
                        try checkNotifications()
                    }
                }
                capture(account + "-" + section)
                if section == "Catalog" { checkCatalog(onBehalfOf: account) }
            }
        }
        signOut(account)
    }

    private func signOut(_ account: String) {
        awaitEnabled("staff-logout").tap()
        _ = awaitItem("staff-account")
        XCTAssertFalse(item("overview-sales").exists)
        XCTAssertFalse(item("dispatch-desk").exists)
        capture(account + "-exit")
    }

    // Expected text comes from the mini-program receipt and the shared language pack.
    // All observed text is read from the running application's accessibility tree.
    private struct ExpectedOrder: Decodable {
        let id, customer, line, total, pending, unpaid, title, amount, notice, unread: String
        let team, own, teamOrder, ownOrder, dispatchRole: String
        let prohibited: [String]
    }

    private func withText(_ text: String) -> XCUIElement {
        let contains = NSPredicate(format: "label CONTAINS %@", text)
        return app.descendants(matching: .any).matching(contains).firstMatch
    }

    private func expectText(_ text: String) {
        XCTAssertTrue(withText(text).waitForExistence(timeout: 6), text)
    }

    private func orderElement(_ order: ExpectedOrder) -> XCUIElement {
        let row = withText(order.id)
        XCTAssertTrue(row.waitForExistence(timeout: 8))
        let token = NSRegularExpression.escapedPattern(for: order.id)
        XCTAssertNotNil(row.label.range(of: "(?<![A-Za-z0-9_-])" + token + "(?![A-Za-z0-9_-])",
                                        options: .regularExpression))
        return row
    }

    private func checkUnpaid(_ order: ExpectedOrder, account: String, dispatch: Bool) {
        let row = orderElement(order)
        XCTAssertTrue(row.isHittable)
        capture(account + "-list")
        row.tap()
        let back = dispatch ? "dispatch-back" : "staff-back"
        if dispatch { _ = awaitItem("dispatch-loaded") }
        _ = awaitEnabled(back)
        _ = orderElement(order)
        for text in [order.title, order.customer, order.line, order.total, order.amount, order.unpaid, order.pending] {
            expectText(text)
        }
        for text in order.prohibited { XCTAssertFalse(withText(text).exists, text) }
        capture(account + "-detail")
        awaitEnabled(back).tap()
    }

    private func verifyBusinessInbox(_ order: ExpectedOrder, account: String, key: String, manager: Bool) throws {
        try signIn(account, key: key)
        _ = awaitItem("overview-sales")
        expectText(manager ? order.team : order.own)
        capture(account + "-overview")
        awaitEnabled("nav-Orders").tap()
        expectText(manager ? order.teamOrder : order.ownOrder)
        checkUnpaid(order, account: account, dispatch: false)
        awaitEnabled("nav-Messages").tap()
        _ = awaitItem("staff-notifications")
        let message = orderElement(order)
        XCTAssertTrue(message.isHittable)
        for text in [order.notice, order.customer, order.amount, order.unread] {
            XCTAssertTrue(message.label.contains(text), text)
        }
        // Opening the card would change the shared inbox. Verify its contents in place.
        capture(account + "-message")
        signOut(account)
    }

    func testMiniOrderVisibility() throws {
        guard let data = environment["CAFE_IOS_EXPECTED_ORDER"]?.data(using: .utf8) else {
            throw XCTSkip("Run only against a local mini-program order fixture")
        }
        let order = try JSONDecoder().decode(ExpectedOrder.self, from: data)
        openLogin()
        try verifyBusinessInbox(order, account: "admin", key: "CAFE_ADMIN_PASSWORD", manager: true)
        try verifyBusinessInbox(order, account: "sales", key: "CAFE_SALES_PASSWORD", manager: false)
        try signIn("orders", key: "CAFE_ORDER_PASSWORD")
        _ = awaitItem("dispatch-desk")
        _ = awaitEnabled("dispatch-all")
        expectText(order.dispatchRole)
        XCTAssertFalse(item("overview-sales").exists)
        XCTAssertFalse(item("nav-Messages").exists)
        XCTAssertFalse(withText(order.id).exists)
        capture("orders-desk")
        awaitEnabled("dispatch-all").tap()
        checkUnpaid(order, account: "orders", dispatch: true)
        signOut("orders")
    }

    private func checkNotifications() throws {
        #if targetEnvironment(simulator)
        let request = item("staff-request-alerts")
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        if request.exists {
            request.tap()
            let prompt = system.alerts.firstMatch
            XCTAssertTrue(prompt.waitForExistence(timeout: 8))
            let allow = try XCTUnwrap(prompt.buttons.allElementsBoundByIndex.last)
            allow.tap()
            XCTAssertTrue(request.waitForNonExistence(timeout: 8))
        }
        // Only an opt-in simulator run pairs this test with simctl push.
        let banner = system.descendants(matching: .any).matching(identifier: "NotificationShortLookView").firstMatch
        XCTContext.runActivity(named: "SIMULATOR_READY_FOR_ORDER") { _ in }
        XCTAssertTrue(banner.waitForExistence(timeout: 22))
        banner.tap()
        let back = awaitEnabled("staff-back")
        XCTAssertFalse(item("staff-notifications").exists)
        if let order = environment["CAFE_SIMULATOR_ORDER"] {
            let match = NSPredicate(format: "label CONTAINS %@", order)
            XCTAssertTrue(app.descendants(matching: .any).matching(match).firstMatch.waitForExistence(timeout: 12))
        }
        capture("notification-order")
        back.tap()
        _ = awaitItem("staff-notifications")
        #endif
    }

    func testAllStaffRoles() throws {
        openLogin()
        _ = awaitItem("staff-account")
        capture("sign-in")
        try check("admin", key: "CAFE_ADMIN_PASSWORD")
        try check("sales", key: "CAFE_SALES_PASSWORD")
        #if !CAFE_ENV_PICKER
        app.terminate()
        app.launch()
        _ = awaitItem("staff-account")
        XCTAssertFalse(item("overview-sales").exists)
        #endif
        try check("orders", key: "CAFE_ORDER_PASSWORD", dispatch: true)
    }
}
