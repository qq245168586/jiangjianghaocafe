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

    private func check(_ account: String, key: String) throws {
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
        _ = awaitItem("overview-sales")
        capture(account + "-overview")
        for section in ["Orders", "Customers", "Catalog", "Messages"] {
            awaitItem("nav-" + section).tap()
            capture(account + "-" + section)
        }
        awaitItem("staff-logout").tap()
        _ = awaitItem("staff-account")
        XCTAssertFalse(item("overview-sales").exists)
    }

    func testBothRoles() throws {
        capture("sign-in")
        try check("admin", key: "CAFE_ADMIN_PASSWORD")
        try check("sales", key: "CAFE_SALES_PASSWORD")
    }
}
