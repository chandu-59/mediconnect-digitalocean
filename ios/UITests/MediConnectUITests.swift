import XCTest

final class MediConnectUITests: XCTestCase {
    private func launch() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-localSandbox"]
        app.launch()
        return app
    }

    func testNativeLoginAndAccountSelection() {
        let app = launch()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.buttons["Sign in as patient"].waitForExistence(timeout: 30))
        XCTAssertFalse(web.buttons["Add to Home Screen"].exists)
        XCTAssertFalse(web.links["Download Android app"].exists)
        web.links["Doctor"].tap()
        XCTAssertTrue(web.buttons["Sign in as doctor"].waitForExistence(timeout: 10))
        web.links["Create an account"].tap()
        XCTAssertTrue(web.buttons["Create doctor account"].waitForExistence(timeout: 10))
        XCTAssertTrue(web.secureTextFields.firstMatch.exists)
    }

    private func signIn(_ web: XCUIElement, doctor: Bool) {
        XCTAssertTrue(web.buttons["Sign in as patient"].waitForExistence(timeout: 30))
        if doctor { web.links["Doctor"].tap() }
        let button = web.buttons[doctor ? "Sign in as doctor" : "Sign in as patient"]
        XCTAssertTrue(button.waitForExistence(timeout: 10))
        let phone = web.textFields.firstMatch
        phone.tap()
        phone.typeText(doctor ? "7000000001" : "7000000002")
        let password = web.secureTextFields.firstMatch
        password.tap()
        password.typeText("sandbox123")
        button.tap()
        XCTAssertTrue(web.buttons["Open menu"].waitForExistence(timeout: 15))
    }

    func testPatientNavigationAndLogout() {
        let app = launch()
        let web = app.webViews.firstMatch
        signIn(web, doctor: false)
        XCTAssertTrue(web.buttons["Create Appointment"].waitForExistence(timeout: 10))
        web.buttons["Open menu"].tap()
        web.links["Medi-Kit"].tap()
        XCTAssertTrue(web.staticTexts["My Medi-Kit"].waitForExistence(timeout: 10))
        web.buttons["Open menu"].tap()
        web.buttons["Logout"].tap()
        XCTAssertTrue(web.buttons["Sign in as patient"].waitForExistence(timeout: 10))
    }

    func testDoctorDirectory() {
        let app = launch()
        let web = app.webViews.firstMatch
        signIn(web, doctor: true)
        web.buttons["Open menu"].tap()
        web.buttons["Patients"].tap()
        web.links["Patient List"].tap()
        XCTAssertTrue(web.links["Sandbox Patient"].waitForExistence(timeout: 10))
    }

    func testInvalidLoginAndRetry() {
        let app = launch()
        let web = app.webViews.firstMatch
        let phone = web.textFields.firstMatch
        XCTAssertTrue(phone.waitForExistence(timeout: 30))
        phone.tap()
        phone.typeText("7000000000")
        let password = web.secureTextFields.firstMatch
        password.tap()
        password.typeText("invalid-test")
        web.buttons["Sign in as patient"].tap()
        let rejected = web.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", "Invalid phone")).firstMatch
        XCTAssertTrue(rejected.waitForExistence(timeout: 10))
        XCTAssertTrue(web.buttons["Sign in as patient"].isEnabled)
    }
}
