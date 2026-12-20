#if DEBUG && CAFE_ENV_PICKER
import SwiftUI

// All labels and origins come from the Debug plist. No URL can be supplied by a launch argument.
private struct EnvironmentConfig: Decodable {
    let title, hint, unavailable: String
    let testName, testOrigin: String
    let developmentName, developmentOrigin: String
    let productionName, productionOrigin: String

    static func load() -> Self {
        let key = "CafeDebugEnvironments"
        guard let values = Bundle.main.object(forInfoDictionaryKey: key) as? [String: String],
              let data = try? JSONEncoder().encode(values),
              let config = try? JSONDecoder().decode(Self.self, from: data) else {
            preconditionFailure(key)
        }
        return config
    }
}

struct DebugEnvironments<Content: View>: View {
    private let config = EnvironmentConfig.load()
    @State private var selection: String?
    let content: (String) -> Content

    private enum Choice: String {
        case test, development, production

        var symbol: String {
            switch self {
            case .test: return "testtube.2"
            case .development: return "laptopcomputer"
            case .production: return "lock.shield"
            }
        }
    }

    var body: some View {
        if let selection {
            content(selection)
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(config.title).font(.largeTitle.bold())
                    Text(config.hint).foregroundStyle(.secondary).padding(.bottom, 14)
                    option(.test, config.testName, config.testOrigin)
                    if !config.developmentOrigin.isEmpty &&
                        config.developmentOrigin != config.testOrigin &&
                        config.developmentOrigin != config.productionOrigin {
                        option(.development, config.developmentName, config.developmentOrigin)
                    }
                    option(.production, config.productionName, config.productionOrigin)
                }
                .frame(maxWidth: 480, alignment: .leading)
                .padding(.horizontal, 22)
                .padding(.top, 64)
                .frame(maxWidth: .infinity)
            }
            .background(Color(uiColor: .systemGroupedBackground))
        }
    }

    private func option(_ choice: Choice, _ name: String, _ origin: String) -> some View {
        Button {
            selection = origin
        } label: {
            HStack(spacing: 14) {
                Image(systemName: choice.symbol)
                    .font(.title2).frame(width: 32)
                    .foregroundStyle(origin.isEmpty ? Color.secondary : Color.brown)
                VStack(alignment: .leading, spacing: 5) {
                    Text(name).font(.headline)
                    Text(origin.isEmpty ? config.unavailable : origin)
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                if !origin.isEmpty {
                    Image(systemName: "chevron.right").font(.footnote.bold()).foregroundStyle(.secondary)
                }
            }
            .padding(18)
            .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(origin.isEmpty)
        .accessibilityIdentifier("staff-environment-" + choice.rawValue)
    }
}
#endif
