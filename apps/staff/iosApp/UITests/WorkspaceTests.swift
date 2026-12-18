import XCTest

// Credentials belong to the test runner. The application receives ordinary keyboard input.
final class WorkspaceTests: XCTestCase {
    private let app = XCUIApplication()
    private let environment = ProcessInfo.processInfo.environment

    override func setUp() {
        continueAfterFailure = false
        app.launch()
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

    private func check(_ account: String, key: String, dispatch: Bool = false) throws {
        guard let password = environment[key], !password.isEmpty else {
            throw XCTSkip("Set the runner-only staff credential")
        }
        let user = awaitItem("staff-account")
        user.tap()
        app.typeText(account)
        let secure = awaitItem("staff-password")
        secure.tap()
        app.typeText(password)
        awaitItem("staff-submit").tap()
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
            }
        }
        awaitEnabled("staff-logout").tap()
        _ = awaitItem("staff-account")
        XCTAssertFalse(item("overview-sales").exists)
        XCTAssertFalse(item("dispatch-desk").exists)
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
        capture("sign-in")
        try check("admin", key: "CAFE_ADMIN_PASSWORD")
        try check("sales", key: "CAFE_SALES_PASSWORD")
        try check("orders", key: "CAFE_ORDER_PASSWORD", dispatch: true)
    }
}
