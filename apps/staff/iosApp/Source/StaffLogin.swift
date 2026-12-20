import CafeStaff
import Security
import UIKit

final class StaffLoginHost: NSObject, AppleLoginHost {
    func create(fields: AppleLoginFields) -> UIView { LoginForm(fields) }

    func update(view: UIView, busy: Bool, clear: Bool) {
        (view as? LoginForm)?.update(busy: busy, clear: clear)
    }

    func save(origin: String, account: String, password: String) {
        guard let keychain = StaffKeychain(origin: origin) else { return }
        StaffKeychain.queue.async {
            let result = keychain.save(.init(account: account, password: password))
            if result != errSecSuccess && result != errSecUserCanceled {
                DispatchQueue.main.async {
                    showKeychainNotice(AppleLoginKt.applePasswordSaveFailure, AppleLoginKt.applePasswordAcknowledge)
                }
            }
        }
    }
}

private func showKeychainNotice(_ message: String, _ confirm: String) {
    let window = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        .flatMap { $0.windows }.first(where: { $0.isKeyWindow })
    let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: confirm, style: .default))
    window?.rootViewController?.present(alert, animated: true)
}

private final class LoginField: UITextField {
    private let accessoryWidth: CGFloat = 46
    override func leftViewRect(forBounds bounds: CGRect) -> CGRect {
        CGRect(x: 0, y: 0, width: accessoryWidth, height: bounds.height)
    }
    override func rightViewRect(forBounds bounds: CGRect) -> CGRect {
        CGRect(x: bounds.width - accessoryWidth, y: 0, width: accessoryWidth, height: bounds.height)
    }
}

private final class LoginForm: UIStackView, UITextFieldDelegate {
    private let model: AppleLoginFields
    private let vault: StaffKeychain?
    private let account = LoginField()
    private let secret = LoginField()
    private let reveal = UIButton(type: .system)
    private let remember = UIButton(type: .system)
    private let fill = UIButton(type: .system)
    private let forget = UIButton(type: .system)
    private var revision = 0

    init(_ model: AppleLoginFields) {
        self.model = model
        vault = StaffKeychain(origin: model.origin)
        super.init(frame: .zero)
        axis = .vertical
        spacing = 12
        overrideUserInterfaceStyle = .light
        tintColor = .brown
        prepare(account, hint: model.accountHint, id: model.accountId, icon: "person")
        prepare(secret, hint: model.passwordHint, id: model.passwordId, icon: "lock")
        account.textContentType = .username
        account.returnKeyType = .next
        secret.textContentType = .password
        secret.returnKeyType = .done
        secret.isSecureTextEntry = true
        reveal.addTarget(self, action: #selector(toggleReveal), for: .touchUpInside)
        secret.rightView = reveal
        secret.rightViewMode = .always
        refreshReveal()
        NotificationCenter.default.addObserver(self, selector: #selector(conceal),
            name: UIApplication.willResignActiveNotification, object: nil)
        if let vault { addVaultControls(vault) }
    }
    required init(coder: NSCoder) { fatalError() }

    private func prepare(_ field: UITextField, hint: String, id: String, icon: String) {
        field.attributedPlaceholder = NSAttributedString(string: hint,
            attributes: [.foregroundColor: UIColor.secondaryLabel])
        field.accessibilityLabel = hint
        field.accessibilityIdentifier = id
        field.autocorrectionType = .no
        field.autocapitalizationType = .none
        field.spellCheckingType = .no
        field.smartDashesType = .no
        field.smartQuotesType = .no
        field.delegate = self
        field.layer.borderWidth = 1
        field.layer.borderColor = UIColor.systemGray3.cgColor
        field.layer.cornerRadius = 12
        field.backgroundColor = .white
        field.clipsToBounds = true
        let image = UIImageView(image: UIImage(systemName: icon))
        image.contentMode = .center
        image.tintColor = .secondaryLabel
        field.leftView = image
        field.leftViewMode = .always
        field.addTarget(self, action: #selector(edited), for: .editingChanged)
        addArrangedSubview(field)
        field.heightAnchor.constraint(greaterThanOrEqualToConstant: 54).isActive = true
    }

    private func addVaultControls(_ vault: StaffKeychain) {
        remember.accessibilityIdentifier = "staff-remember"
        remember.setImage(UIImage(systemName: "square"), for: .normal)
        remember.setImage(UIImage(systemName: "checkmark.square.fill"), for: .selected)
        remember.setTitle(model.remember, for: .normal)
        remember.addTarget(self, action: #selector(toggleRemember), for: .touchUpInside)
        fill.setTitle(model.fill, for: .normal)
        fill.accessibilityIdentifier = "staff-fill-login"
        fill.addTarget(self, action: #selector(fillLogin), for: .touchUpInside)
        forget.setImage(UIImage(systemName: "ellipsis.circle"), for: .normal)
        forget.accessibilityLabel = model.forget
        forget.menu = UIMenu(children: [UIAction(title: model.forget, attributes: .destructive) { [weak self] _ in
            self?.forgetLogin()
        }])
        forget.showsMenuAsPrimaryAction = true
        let controls = UIStackView(arrangedSubviews: [remember, UIView(), fill, forget])
        controls.spacing = 6
        controls.heightAnchor.constraint(equalToConstant: 44).isActive = true
        let width = forget.widthAnchor.constraint(equalToConstant: 44)
        width.priority = .defaultHigh
        width.isActive = true
        setCustomSpacing(4, after: secret)
        addArrangedSubview(controls)
        showSaved(false)
        StaffKeychain.queue.async { [weak self] in
            let exists = vault.hasLogin()
            DispatchQueue.main.async { self?.showSaved(exists) }
        }
    }

    private func showSaved(_ exists: Bool) {
        fill.isHidden = !exists
        forget.isHidden = !exists
    }

    @objc private func edited() {
        revision += 1
        model.edited(account: account.text ?? "", password: secret.text ?? "", remember: remember.isSelected)
    }
    @objc private func toggleRemember() {
        remember.isSelected.toggle()
        edited()
    }
    @objc private func toggleReveal() {
        secret.isSecureTextEntry.toggle()
        refreshReveal()
    }
    @objc private func conceal() {
        guard !secret.isSecureTextEntry else { return }
        secret.isSecureTextEntry = true
        refreshReveal()
    }
    private func refreshReveal() {
        reveal.setImage(UIImage(systemName: secret.isSecureTextEntry ? "eye" : "eye.slash"), for: .normal)
        reveal.accessibilityLabel = secret.isSecureTextEntry ? model.show : model.hide
    }

    @objc private func fillLogin() {
        guard let vault else { return }
        endEditing(true)
        let version = revision
        let reason = model.unlock
        fill.isEnabled = false
        StaffKeychain.queue.async { [weak self] in
            let (status, login) = vault.read(reason: reason)
            DispatchQueue.main.async {
                guard let self else { return }
                self.fill.isEnabled = true
                guard self.window != nil, self.revision == version, self.isUserInteractionEnabled else { return }
                if let login {
                    self.account.text = login.account
                    self.secret.isSecureTextEntry = true
                    self.secret.text = login.password
                    self.refreshReveal()
                    self.edited()
                } else if status != errSecUserCanceled && status != errSecAuthFailed {
                    showKeychainNotice(self.model.unavailable, self.model.confirm)
                }
            }
        }
    }

    private func forgetLogin() {
        guard let vault else { return }
        remember.isSelected = false
        secret.text = nil
        conceal()
        edited()
        showSaved(false)
        StaffKeychain.queue.async { [weak self] in
            let status = vault.forget()
            DispatchQueue.main.async {
                guard let self, self.window != nil else { return }
                if status != errSecSuccess && status != errSecItemNotFound {
                    self.showSaved(true)
                    showKeychainNotice(self.model.unavailable, self.model.confirm)
                }
            }
        }
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        if textField === account { secret.becomeFirstResponder() }
        else { endEditing(true); model.submit() }
        return false
    }

    func update(busy: Bool, clear: Bool) {
        if busy && isUserInteractionEnabled {
            revision += 1
            endEditing(true)
            conceal()
        }
        isUserInteractionEnabled = !busy
        if clear && !(secret.text ?? "").isEmpty {
            secret.text = nil
            conceal()
        }
    }
}
