import Capacitor
import UIKit

/// The players of the page (player/engine/NativeEngine.ts), by the number the page gave each.
@objc(BoschPlayerPlugin)
public class BoschPlayerPlugin: CAPPlugin, CAPBridgedPlugin {
    /// Posted with a Bool.
    public static let fullScreenChanged = Notification.Name("BoschPlayerFullScreen")
    public let identifier = "BoschPlayerPlugin"
    public let jsName = "BoschPlayer"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "call", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reset", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fullScreen", returnType: CAPPluginReturnPromise)
    ]
    private var players: [Int: Player] = [:]

    /// A page that loads (again) starts without players: those of the page before it are gone.
    @objc func reset(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.players.values.forEach { $0.release() }
            self.players = [:]
            UIApplication.shared.isIdleTimerDisabled = false
            call.resolve()
        }
    }

    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }

    /// The film has the whole screen: the phone's clock, battery and home bar go (App.swift listens).
    @objc func fullScreen(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            NotificationCenter.default.post(name: BoschPlayerPlugin.fullScreenChanged, object: on)
            call.resolve()
        }
    }

    @objc func call(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.run(call)
            call.resolve()
        }
    }

    private func run(_ call: CAPPluginCall) {
        guard let id = call.getInt("id"), let what = call.getString("do") else { return }
        if what == "release" {
            players.removeValue(forKey: id)?.release()
            return
        }
        let player = players[id] ?? make(id)
        let value = call.getDouble("value") ?? 0
        switch what {
        case "open":
            guard let url = call.getString("url").flatMap({ URL(string: $0) }) else {
                notifyListeners("failed", data: ["id": id, "gen": call.getInt("gen") ?? 0, "status": 0, "badAddress": true])
                return
            }
            player.open(url: url, gen: call.getInt("gen") ?? 0, startMs: value, live: call.getBool("live") ?? false, userAgent: call.getString("userAgent") ?? "")
        case "play": player.play()
        case "pause": player.pause()
        case "stop": player.stop()
        case "seek": player.seek(value)
        case "rate": player.rate(Float(value))
        case "volume": player.volume(value)
        case "audio": player.audio(Int32(value))
        case "text": player.text(Int32(value))
        case "video": player.video(value > 0)
        case "place":
            func n(_ key: String) -> CGFloat { CGFloat(call.getDouble(key) ?? 0) }
            player.place(
                middle: CGPoint(x: n("x"), y: n("y")), size: CGSize(width: n("w"), height: n("h")), turn: call.getDouble("turn") ?? 0,
                inner: CGRect(x: n("ix"), y: n("iy"), width: n("iw"), height: n("ih")), fit: call.getString("fit") ?? "contain", ms: n("ms"))
        default: break
        }
    }

    private func make(_ id: Int) -> Player {
        let player = Player(id: id) { [weak self] event, data in self?.notifyListeners(event, data: data) }
        players[id] = player
        // Under the page, which is see-through where a film is (App's BridgeViewController).
        webView?.insertSubview(player.box, at: 0)
        return player
    }
}
