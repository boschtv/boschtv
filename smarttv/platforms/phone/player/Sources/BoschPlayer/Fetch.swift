import Foundation

/// One file coming in while the app is open, straight into [part], after what is there already. Unlike a download
/// iOS does by itself (Downloads.swift) it lets go of the provider's connection the moment it is stopped.
final class Fetch: NSObject, URLSessionDataDelegate {
    enum End {
        /// All of it is in the file.
        case whole
        /// The provider will not give it.
        case refused
        /// The connection went, or the provider is busy: it may go on later.
        case dropped
        /// No room, or the file cannot be written.
        case broken
    }

    private let part: URL
    private let tell: (Int64, Int64) -> Void
    private let end: (End) -> Void
    private var session: URLSession?
    private var file: FileHandle?
    private var size: Int64 = 0
    private var total: Int64 = 0
    private var told = Date.distantPast
    private var ended: End?

    /// [tell]: bytes so far and in all (0: unknown). Both are called on the main thread, and not after [stop].
    init(_ url: URL, userAgent: String, part: URL, mobile: Bool, tell: @escaping (Int64, Int64) -> Void, end: @escaping (End) -> Void) {
        self.part = part
        self.tell = tell
        self.end = end
        super.init()
        let c = URLSessionConfiguration.ephemeral
        c.allowsCellularAccess = mobile
        c.waitsForConnectivity = true
        c.timeoutIntervalForRequest = 60
        c.timeoutIntervalForResource = 7 * 24 * 3600
        c.urlCache = nil
        // A queue of its own: writing gigabytes is not for the main thread.
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1
        let session = URLSession(configuration: c, delegate: self, delegateQueue: queue)
        self.session = session
        size = Self.size(part)
        var ask = URLRequest(url: url)
        ask.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        if size > 0 { ask.setValue("bytes=\(size)-", forHTTPHeaderField: "Range") }
        session.dataTask(with: ask).resume()
    }

    static func size(_ file: URL) -> Int64 {
        (try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? Int64) ?? 0
    }

    func stop() {
        session?.invalidateAndCancel()
        session = nil
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let r = response as? HTTPURLResponse
        let status = r?.statusCode ?? 200
        switch status {
        case 206:
            total = size + max(0, response.expectedContentLength)
            // Another part than asked for would make a broken film.
            if let range = r?.value(forHTTPHeaderField: "Content-Range"), !range.hasPrefix("bytes \(size)-") { ended = .refused }
        case 200..<300:
            // The whole file, whatever was asked: from the start then.
            size = 0
            total = max(0, response.expectedContentLength)
        case 416: ended = size > 0 ? .whole : .refused
        case 408, 429, 458, 500...599: ended = .dropped
        default: ended = .refused
        }
        guard ended == nil else { return completionHandler(.cancel) }
        do {
            if !FileManager.default.fileExists(atPath: part.path) { FileManager.default.createFile(atPath: part.path, contents: nil) }
            let file = try FileHandle(forWritingTo: part)
            try file.truncate(atOffset: UInt64(size))
            try file.seekToEnd()
            self.file = file
            completionHandler(.allow)
        } catch {
            ended = .broken
            completionHandler(.cancel)
        }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard ended == nil else { return }
        do { try file?.write(contentsOf: data) } catch {
            ended = .broken
            return dataTask.cancel()
        }
        size += Int64(data.count)
        // Four times a second is plenty for a bar.
        guard Date().timeIntervalSince(told) > 0.25 else { return }
        told = Date()
        let (size, total) = (size, total)
        DispatchQueue.main.async { if self.session != nil { self.tell(size, total) } }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        try? file?.close()
        file = nil
        let how = ended ?? (error == nil && (total == 0 || size >= total) ? .whole : .dropped)
        DispatchQueue.main.async {
            guard self.session != nil else { return }
            self.stop()
            self.end(how)
        }
    }
}
