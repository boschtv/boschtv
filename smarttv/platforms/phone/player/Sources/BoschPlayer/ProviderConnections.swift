import Foundation
import WebKit

/// The page's connections to providers (platform/phone.ts): `/__net?url=…` on the page's own address. A provider
/// answers over plain HTTP and without CORS headers, which a page may not read; the app itself may. The answer
/// goes on to the page in pieces as it arrives, so a list of 100 MB is never here as a whole.
public final class ProviderConnections: NSObject, WKURLSchemeHandler, URLSessionDataDelegate {
    static let path = "/__net"
    private static let userAgent = "BoschTV/2.0 (Android TV)"
    private lazy var session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        // kit/http.ts keeps the time.
        c.timeoutIntervalForRequest = 180
        c.urlCache = nil
        return URLSession(configuration: c, delegate: self, delegateQueue: .main)
    }()
    // Both on the main thread only, as WebKit wants its tasks.
    private var asked: [Int: WKURLSchemeTask] = [:]

    public func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let request = task.request
        guard let from = request.url else { return }
        guard let text = URLComponents(url: from, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "url" })?.value,
              let url = URL(string: text), url.scheme == "http" || url.scheme == "https"
        else { return answer(task, from, 400, [:]) }
        var ask = URLRequest(url: url)
        ask.httpMethod = request.httpMethod
        ask.httpBody = request.httpBody
        if ask.httpBody == nil { ask.httpBodyStream = request.httpBodyStream }
        for (name, value) in request.allHTTPHeaderFields ?? [:] where !["origin", "referer", "host", "user-agent"].contains(name.lowercased()) {
            ask.setValue(value, forHTTPHeaderField: name)
        }
        ask.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        let call = session.dataTask(with: ask)
        asked[call.taskIdentifier] = task
        call.resume()
    }

    public func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        guard let id = asked.first(where: { $0.value === task })?.key else { return }
        asked[id] = nil
        session.getAllTasks { all in all.first { $0.taskIdentifier == id }?.cancel() }
    }

    private func answer(_ task: WKURLSchemeTask, _ url: URL, _ status: Int, _ more: [String: String]) {
        task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: more)!)
        task.didFinish()
    }

    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard let task = asked[dataTask.taskIdentifier], let url = task.request.url else { return completionHandler(.cancel) }
        let r = response as? HTTPURLResponse
        var more: [String: String] = [:]
        for (name, value) in r?.allHeaderFields ?? [:] {
            guard let name = name as? String, let value = value as? String else { continue }
            // It is unpacked already, so its size and packing are no longer what these say.
            if ["content-encoding", "content-length", "transfer-encoding", "set-cookie"].contains(name.lowercased()) { continue }
            more[name] = value
        }
        task.didReceive(HTTPURLResponse(url: url, statusCode: r?.statusCode ?? 200, httpVersion: "HTTP/1.1", headerFields: more)!)
        completionHandler(.allow)
    }

    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        asked[dataTask.taskIdentifier]?.didReceive(data)
    }

    public func urlSession(_ session: URLSession, task call: URLSessionTask, didCompleteWithError error: Error?) {
        guard let task = asked.removeValue(forKey: call.taskIdentifier) else { return }
        if let error { task.didFailWithError(error) } else { task.didFinish() }
    }
}

/// The web view's settings, with [ProviderConnections] beside what Capacitor serves on the page's address (the
/// app's files): a page may only call its own address, and WebKit takes one handler for it.
public final class PageConfiguration: WKWebViewConfiguration {
    public override func setURLSchemeHandler(_ handler: (any WKURLSchemeHandler)?, forURLScheme scheme: String) {
        super.setURLSchemeHandler(handler.map { Both(files: $0) }, forURLScheme: scheme)
    }
}

private final class Both: NSObject, WKURLSchemeHandler {
    private let files: any WKURLSchemeHandler
    private let net = ProviderConnections()

    init(files: any WKURLSchemeHandler) { self.files = files }

    private func of(_ task: any WKURLSchemeTask) -> any WKURLSchemeHandler {
        task.request.url?.path == ProviderConnections.path ? net : files
    }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) { of(task).webView(webView, start: task) }
    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) { of(task).webView(webView, stop: task) }
}
