import AppIntents
import Foundation

/// 단축어 앱의 '카드 알림 담기' 동작. 알림 글을 이 휴대폰 안의 파일로만 담는다. 인터넷으로 보내지 않는다.
/// 금액·가게를 읽는 일은 차곡을 열었을 때 화면 쪽(cards.js)이 한다.
@available(iOS 16.0, *)
struct CardAlertIntent: AppIntent {
  static let title: LocalizedStringResource = "카드 알림 담기"
  static let description = IntentDescription("카드 결제 알림 글을 차곡의 '확인할 내역'에 담습니다.")
  static let openAppWhenRun = false
  static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

  @Parameter(title: "알림 내용")
  var text: String

  static var parameterSummary: some ParameterSummary {
    Summary("\(\.$text) 차곡에 담기")
  }

  func perform() async throws -> some IntentResult {
    let text = String(self.text.prefix(1000))
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return .result() }
    // src/alerts.rs 의 app_data_dir 와 같은 곳
    let dir = try FileManager.default
      .url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent(Bundle.main.bundleIdentifier ?? "")
      .appendingPathComponent("card-alerts")
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let data = try JSONSerialization.data(withJSONObject: [
      "text": text, "at": Int(Date().timeIntervalSince1970 * 1000),
    ])
    // 잠긴 화면에서도 담기게 한다. 휴대폰을 켜고 한 번도 풀지 않은 동안만 빼고
    try data.write(
      to: dir.appendingPathComponent(UUID().uuidString + ".json"),
      options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    return .result()
  }
}
