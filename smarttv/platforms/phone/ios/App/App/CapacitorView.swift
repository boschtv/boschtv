import BoschPlayer
import Capacitor
import SwiftUI
import WebKit

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        BridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

class BridgeViewController: CAPBridgeViewController {
    override func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        // As Capacitor's own, and with the app's connections to providers.
        let configuration = PageConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.allowsAirPlayForMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        // A page's own full screen (requestFullscreen) moves the web view to another window, and iOS ends the app
        // over it: this controller's view is the web view. The page fills the screen already, so it is off.
        configuration.preferences.isElementFullscreenEnabled = false
        return configuration
    }

    override func capacitorDidLoad() {
        // Films are drawn under the page (BoschPlayer): the page is see-through where it draws nothing, over the
        // app's own colour (App.swift). A colour here WebKit would paint over the film.
        webView?.isOpaque = false
        webView?.backgroundColor = .clear
        webView?.scrollView.backgroundColor = .clear
    }
}
