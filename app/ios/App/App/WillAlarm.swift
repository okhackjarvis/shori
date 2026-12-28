import Foundation
import UIKit
import SwiftUI
import UserNotifications
import Capacitor
#if canImport(AlarmKit)
import ActivityKit
import AlarmKit
#endif

/// 休憩終了を知らせる。アプリを閉じていても、WILL の音で鳴る
///  - ふつう：iPhone の通知（マナーモードでは振動だけ）
///  - 「マナーモードでも鳴らす」がオン：iPhone のアラーム（iOS 26 以降）
@objc(WillAlarm)
public class WillAlarm: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WillAlarm"
    public let jsName = "WillAlarm"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enableLoud", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveSound", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise)
    ]

    private static let noteID = "will-rest"
    private static let alarmID = UUID(uuidString: "6B1D6C1E-2F0B-4B0A-9C55-57494C4C0001")!
    private static let customName = "will-custom.wav"
    private let center = UNUserNotificationCenter.current()

    private var customURL: URL {
        FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Sounds").appendingPathComponent(Self.customName)
    }
    private var soundName: String {
        FileManager.default.fileExists(atPath: customURL.path) ? Self.customName : "will-go.wav"
    }

    @objc func status(_ call: CAPPluginCall) {
        var loud = false
        if #available(iOS 26.0, *) { loud = true }
        call.resolve(["loudAvailable": loud])
    }

    @objc func enable(_ call: CAPPluginCall) {
        center.requestAuthorization(options: [.alert, .sound]) { ok, _ in call.resolve(["granted": ok]) }
    }

    @objc func enableLoud(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else { call.resolve(["granted": false]); return }
        Task {
            let state = try? await AlarmManager.shared.requestAuthorization()
            call.resolve(["granted": state == .authorized])
        }
    }

    /// at：終わる時刻（ミリ秒）。前の予約は必ず消してから入れる
    @objc func set(_ call: CAPPluginCall) {
        guard let at = call.getDouble("at") else { call.reject("at"); return }
        let date = Date(timeIntervalSince1970: at / 1000)
        let label = call.getString("label") ?? ""
        let sound = call.getBool("sound") ?? true
        let loud = (call.getBool("loud") ?? false) && sound
        cancelAll()
        guard date.timeIntervalSinceNow > 0.5 else { call.resolve(); return }
        Task {
            if loud, #available(iOS 26.0, *), await self.setLoud(date) { call.resolve(); return }
            let content = UNMutableNotificationContent()
            content.title = "休憩終了"
            content.body = label
            if sound { content.sound = UNNotificationSound(named: UNNotificationSoundName(self.soundName)) }
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(0.5, date.timeIntervalSinceNow), repeats: false)
            do {
                try await self.center.add(UNNotificationRequest(identifier: Self.noteID, content: content, trigger: trigger))
                call.resolve()
            } catch { call.reject(error.localizedDescription) }
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        cancelAll()
        call.resolve()
    }

    private func cancelAll() {
        center.removePendingNotificationRequests(withIdentifiers: [Self.noteID])
        center.removeDeliveredNotifications(withIdentifiers: [Self.noteID])
        if #available(iOS 26.0, *) { try? AlarmManager.shared.cancel(id: Self.alarmID) }
    }

    @available(iOS 26.0, *)
    private func setLoud(_ date: Date) async -> Bool {
        guard AlarmManager.shared.authorizationState == .authorized else { return false }
        let alert: AlarmPresentation.Alert
        if #available(iOS 26.1, *) {
            alert = AlarmPresentation.Alert(title: "休憩終了")
        } else {
            alert = AlarmPresentation.Alert(title: "休憩終了", stopButton: AlarmButton(text: "止める", textColor: .white, systemImageName: "stop.fill"))
        }
        let attributes = AlarmAttributes<RestMetadata>(
            presentation: AlarmPresentation(alert: alert), metadata: RestMetadata(),
            tintColor: Color(red: 0.89, green: 0.075, blue: 0.173))
        do {
            _ = try await AlarmManager.shared.schedule(id: Self.alarmID, configuration: .alarm(
                schedule: .fixed(date), attributes: attributes, sound: .named(soundName)))
            return true
        } catch {
            CAPLog.print("WillAlarm", error)
            return false
        }
    }

    /// 自分で選んだ音（30秒未満の WAV）を、通知でも使えるようにしまう。空なら、いつもの音に戻す
    @objc func saveSound(_ call: CAPPluginCall) {
        let url = customURL
        do {
            if let text = call.getString("data"), let data = Data(base64Encoded: text) {
                try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
                try data.write(to: url, options: .atomic)
            } else if FileManager.default.fileExists(atPath: url.path) {
                try FileManager.default.removeItem(at: url)
            }
            call.resolve()
        } catch { call.reject(error.localizedDescription) }
    }

    @objc func haptic(_ call: CAPPluginCall) {
        let strong = call.getBool("strong") ?? false
        DispatchQueue.main.async {
            if strong { UINotificationFeedbackGenerator().notificationOccurred(.success) } else { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
            call.resolve()
        }
    }
}

#if canImport(AlarmKit)
@available(iOS 26.0, *)
struct RestMetadata: AlarmMetadata {}
#endif

/// WILL の画面。上の機能を、画面側から使えるようにする
class WillViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WillAlarm())
    }
}
