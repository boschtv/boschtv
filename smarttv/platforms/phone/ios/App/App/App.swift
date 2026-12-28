import BoschPlayer
import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    @State private var fullScreen = false

    var body: some Scene {
        WindowGroup {
            CapacitorView()
                .background(Color(red: 10 / 255, green: 10 / 255, blue: 36 / 255))
                .ignoresSafeArea()
                .statusBarHidden(fullScreen)
                .persistentSystemOverlays(fullScreen ? .hidden : .automatic)
                .onReceive(NotificationCenter.default.publisher(for: BoschPlayerPlugin.fullScreenChanged)) { fullScreen = $0.object as? Bool ?? false }
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
