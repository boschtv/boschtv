import Capacitor
import UIKit

/// The players of the page (player/engine/NativeEngine.ts), by the number the page gave each.
@objc(BoschPlayerPlugin)
public class BoschPlayerPlugin: CAPPlugin, CAPBridgedPlugin {
    /// Posted with a Bool.
    public static let fullScreenChanged = Notification.Name("BoschPlayerFullScreen")
    /// The ways the screen may stand while the app has turned it itself; nil: as the phone is held (AppDelegate.swift).
    public private(set) static var orientations: UIInterfaceOrientationMask?
    public let identifier = "BoschPlayerPlugin"
    public let jsName = "BoschPlayer"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "call", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reset", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fullScreen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "turn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "downloads", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "download", returnType: CAPPluginReturnPromise)
    ]
    private var players: [Int: Player] = [:]
    /// The opening each player waits with until the download has let go of the provider's connection.
    private var waiting: [Int: Int] = [:]
    /// The page was asked something while the app is away and has not answered: it sleeps.
    private var unanswered = false
    private var wasAway = false

    override public func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(wentAway), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(cameBack), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    /// The viewer went to another app. A film goes on in the small window; without one it stops.
    @objc private func wentAway() {
        wasAway = true
        let app = UIApplication.shared
        var task = UIBackgroundTaskIdentifier.invalid
        let done = {
            guard task != .invalid else { return }
            app.endBackgroundTask(task)
            task = .invalid
        }
        task = app.beginBackgroundTask(expirationHandler: done)
        // iOS opens the window in the meantime.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
            if let self, app.applicationState == .background, !self.players.values.contains(where: { $0.inWindow }) {
                self.players.values.forEach { $0.leave() }
            }
            done()
        }
    }

    /// Back in the app the film is back in its place. Not after Control Center only: the window can be open in the app.
    @objc private func cameBack() {
        guard wasAway else { return }
        wasAway = false
        unanswered = false
        players.values.filter { $0.inWindow }.forEach { $0.window(open: false) }
    }

    /// A sleeping page would get hours of ticks at once when it wakes: the next one waits for its answer.
    private func awake() -> Bool {
        guard UIApplication.shared.applicationState == .background else { return true }
        guard !unanswered else { return false }
        unanswered = true
        webView?.evaluateJavaScript("1") { [weak self] _, _ in self?.unanswered = false }
        return true
    }

    /// A page that loads (again) starts without players: those of the page before it are gone.
    @objc func reset(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.players.values.forEach { $0.release() }
            self.players.keys.forEach { Downloads.shared.streamed($0) }
            self.players = [:]
            self.waiting = [:]
            UIApplication.shared.isIdleTimerDisabled = false
            self.hold(nil)
            call.resolve()
        }
    }

    /// A tick the hand feels, for a tap that does something.
    @objc func haptic(_ call: CAPPluginCall) {
        let kind = call.getString("kind")
        DispatchQueue.main.async {
            switch kind {
            case "select": UISelectionFeedbackGenerator().selectionChanged()
            case "press": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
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

    /// Turns the screen itself, also when the phone's turning is locked: what iOS draws over a film (the volume) then
    /// stands as the film does. "wide", "upright", or "free": as the phone is held again.
    @objc func turn(_ call: CAPPluginCall) {
        let to = call.getString("to")
        DispatchQueue.main.async {
            switch to {
            case "wide":
                self.hold(.landscape)
                self.ask(.landscapeRight)
                // Held sideways already, there will be no turn to hear of.
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.heldSideways() }
            case "upright":
                self.hold(nil)
                self.ask(.portrait)
            default:
                // The phone was turned by hand: it stays as it is.
                guard BoschPlayerPlugin.orientations != nil else { break }
                self.hold(nil)
                self.ask(.portrait)
            }
            call.resolve()
        }
    }

    private func hold(_ ways: UIInterfaceOrientationMask?) {
        guard ways != BoschPlayerPlugin.orientations else { return }
        BoschPlayerPlugin.orientations = ways
        webView?.window?.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
        let device = UIDevice.current
        NotificationCenter.default.removeObserver(self, name: UIDevice.orientationDidChangeNotification, object: device)
        guard ways != nil else { return device.endGeneratingDeviceOrientationNotifications() }
        device.beginGeneratingDeviceOrientationNotifications()
        NotificationCenter.default.addObserver(self, selector: #selector(heldSideways), name: UIDevice.orientationDidChangeNotification, object: device)
    }

    private func ask(_ way: UIInterfaceOrientationMask) {
        webView?.window?.windowScene?.requestGeometryUpdate(.iOS(interfaceOrientations: way)) { [weak self] _ in
            // It may not turn (an iPad next to another app): the page turns the player.
            DispatchQueue.main.async { self?.hold(nil) }
        }
    }

    /// Turned by hand too by now: from here on it follows the hand, and upright is small again. (With the phone's
    /// turning locked iOS does not tell how it is held, and the screen stays wide until the page gives it back.)
    @objc private func heldSideways() {
        if BoschPlayerPlugin.orientations != nil, UIDevice.current.orientation.isLandscape { hold(nil) }
    }

    /// What is kept on the phone, and how far each is; from now on `downloads` tells of every change.
    @objc func downloads(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            Downloads.shared.changed = { [weak self] whole in self?.notifyListeners("downloads", data: Downloads.shared.list(whole: whole)) }
            call.resolve(Downloads.shared.list())
        }
    }

    @objc func download(_ call: CAPPluginCall) {
        let key = call.getString("key") ?? ""
        DispatchQueue.main.async {
            switch call.getString("do") {
            case "add": Downloads.shared.add(key: key, url: call.getString("url") ?? "", userAgent: call.getString("userAgent") ?? "", info: call.getString("info") ?? "{}")
            case "remove": Downloads.shared.remove(key)
            case "mobileData": Downloads.shared.mobileData = call.getBool("on") ?? false
            default: break
            }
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
            waiting[id] = nil
            Downloads.shared.streamed(id)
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
            let gen = call.getInt("gen") ?? 0
            let live = call.getBool("live") ?? false
            let userAgent = call.getString("userAgent") ?? ""
            // Kept on the phone: from there, with or without internet.
            let smallWindow = call.getBool("smallWindow") ?? false
            if let key = call.getString("file"), let here = Downloads.shared.whole(key) {
                waiting[id] = nil
                Downloads.shared.streamed(id)
                return player.open(url: here, gen: gen, startMs: value, live: false, smallWindow: smallWindow, userAgent: userAgent)
            }
            waiting[id] = gen
            Downloads.shared.streaming(id) { [weak self, weak player] in
                guard let self, self.waiting[id] == gen else { return }
                self.waiting[id] = nil
                player?.open(url: url, gen: gen, startMs: value, live: live, smallWindow: smallWindow, userAgent: userAgent)
            }
        case "play": player.play()
        case "pause": player.pause()
        case "stop":
            waiting[id] = nil
            player.stop()
            Downloads.shared.streamed(id)
        case "seek": player.seek(value)
        case "rate": player.rate(Float(value))
        case "volume": player.volume(value)
        case "audio": player.audio(Int(value))
        case "text": player.text(Int(value))
        case "video": player.video(value > 0)
        case "pip": player.window(open: value > 0)
        case "place":
            func n(_ key: String) -> CGFloat { CGFloat(call.getDouble(key) ?? 0) }
            player.place(
                middle: CGPoint(x: n("x"), y: n("y")), size: CGSize(width: n("w"), height: n("h")), turn: call.getDouble("turn") ?? 0,
                inner: CGRect(x: n("ix"), y: n("iy"), width: n("iw"), height: n("ih")), fit: call.getString("fit") ?? "contain", ms: n("ms"))
        default: break
        }
    }

    private func make(_ id: Int) -> Player {
        let player = Player(id: id, awake: { [weak self] in self?.awake() ?? false }) { [weak self] event, data in
            if event == "left" { Downloads.shared.streamed(id) }
            self?.notifyListeners(event, data: data)
        }
        players[id] = player
        // Under the page, which is see-through where a film is (App's BridgeViewController).
        webView?.insertSubview(player.box, at: 0)
        return player
    }
}
