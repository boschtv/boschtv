import UIKit

/// Films and episodes kept on the phone, to watch without internet (src/platform/downloads.ts). One at a time, and
/// none while something streams: a provider may allow a single connection.
///
/// While the app is open it fetches them itself (Fetch.swift); when it is left, iOS goes on with the rest of the
/// file. Not iOS all the time: it can take seconds to stop, and holds the connection for a while after.
///
/// The list lies beside the files and not in the page's storage: iOS may clear that, and then gigabytes would be
/// left that nobody knows of.
public final class Downloads: NSObject, URLSessionDownloadDelegate {
    public static let shared = Downloads()

    struct Item: Codable {
        /// Its file's name ("movie-1234.mkv").
        let key: String
        let url: String
        let userAgent: String
        /// What the page shows of it (its own JSON).
        let info: String
        /// waiting, loading, done or failed.
        var state = "waiting"
        var bytes: Int64 = 0
        var total: Int64 = 0
        /// Where in the file iOS was asked to begin.
        var from: Int64 = 0
    }

    /// Told the list at every change: with what the page shows of each (pictures too), or only how far they are.
    var changed: ((Bool) -> Void)?
    /// iOS woke the app for the downloads: called when all of it is handled.
    public var handled: (() -> Void)?

    private var items: [Item] = []
    /// One for Wi-Fi only and one that may use the mobile network too: a download that goes on where it was keeps
    /// the permission it was first asked with, unless its session says no.
    private var wifi: URLSession!
    private var any: URLSession!
    private var session: URLSession { mobileData ? any : wifi }
    /// At most one of these two: the app's own, or iOS's.
    private var fetch: (key: String, it: Fetch)?
    private var running: URLSessionDownloadTask?
    /// How often in a row the one under way was dropped.
    private var drops = 0
    private var pause: DispatchWorkItem?
    private var stopping = false
    private var ready = false
    /// The players that stream now.
    private var streams = Set<Int>()
    private var afterStop: [() -> Void] = []
    private var lastTold = Date.distantPast
    private let folder: URL
    private var listFile: URL { folder.appendingPathComponent("list.json") }

    private override init() {
        folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Downloads", isDirectory: true)
        super.init()
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // They can be fetched again: not in the phone's backup.
        var place = folder
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? place.setResourceValues(values)
        if let data = try? Data(contentsOf: listFile), let list = try? JSONDecoder().decode([Item].self, from: data) {
            items = list
            // What nobody knows of any more. Not when the list cannot be read: then that is all of it.
            for name in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] where name != "list.json" && !list.contains(where: { name.hasPrefix($0.key) }) {
                try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
            }
        }
        for (name, away) in [(UIApplication.didEnterBackgroundNotification, true), (UIApplication.willEnterForegroundNotification, false)] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in away ? self.left() : self.next() }
        }
        wifi = make("wifi", mobile: false)
        any = make("any", mobile: true)
        // What iOS went on with while the app was closed.
        wifi.getAllTasks { a in self.any.getAllTasks { b in
            DispatchQueue.main.async {
                self.running = (a + b).compactMap { $0 as? URLSessionDownloadTask }.first { $0.state == .running || $0.state == .suspended }
                let key = self.running?.taskDescription
                for i in self.items.indices where self.items[i].state == "loading" && self.items[i].key != key { self.items[i].state = "waiting" }
                self.ready = true
                self.next()
            }
        } }
    }

    private func make(_ name: String, mobile: Bool) -> URLSession {
        let c = URLSessionConfiguration.background(withIdentifier: "nl.boschtv.phone.downloads." + name)
        c.sessionSendsLaunchEvents = true
        c.isDiscretionary = false
        c.httpMaximumConnectionsPerHost = 1
        c.allowsCellularAccess = mobile
        return URLSession(configuration: c, delegate: self, delegateQueue: .main)
    }

    // MARK: what the page asks

    func list(whole: Bool = true) -> [String: Any] {
        let free = (try? folder.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]))?.volumeAvailableCapacityForImportantUsage ?? 0
        return [
            "items": items.map { ["key": $0.key, "info": whole ? $0.info : "", "state": $0.state, "bytes": Double($0.bytes), "total": Double($0.total)] as [String: Any] },
            "free": Double(free), "mobileData": mobileData, "held": !streams.isEmpty
        ]
    }

    func add(key: String, url: String, userAgent: String, info: String) {
        guard Self.isName(key) else { return }
        if let i = items.firstIndex(where: { $0.key == key }) {
            if items[i].state == "failed" { items[i].state = "waiting" }
        } else {
            items.append(Item(key: key, url: url, userAgent: userAgent, info: info))
        }
        save()
        next()
    }

    func remove(_ key: String) {
        guard Self.isName(key), items.contains(where: { $0.key == key }) else { return }
        items.removeAll { $0.key == key }
        if fetch?.key == key {
            fetch?.it.stop()
            fetch = nil
        }
        if running?.taskDescription == key {
            running?.cancel()
            running = nil
        }
        [file(key), rest(key), part(key), folder.appendingPathComponent(key + ".more")].forEach { try? FileManager.default.removeItem(at: $0) }
        save()
        next()
    }

    /// Also over the mobile network, or over Wi-Fi only (at first).
    var mobileData: Bool {
        get { UserDefaults.standard.bool(forKey: "downloadsMobileData") }
        set {
            UserDefaults.standard.set(newValue, forKey: "downloadsMobileData")
            // The one under way was asked for with the old answer.
            stop { self.next() }
            changed?(true)
        }
    }

    /// The file of [key] when it is here whole.
    func whole(_ key: String) -> URL? {
        guard Self.isName(key), items.contains(where: { $0.key == key && $0.state == "done" }) else { return nil }
        let at = file(key)
        return FileManager.default.fileExists(atPath: at.path) ? at : nil
    }

    /// Player [id] is about to stream: [then] once the download has let go of the connection.
    func streaming(_ id: Int, then: @escaping () -> Void) {
        streams.insert(id)
        stop(then)
    }

    func streamed(_ id: Int) {
        guard streams.remove(id) != nil, streams.isEmpty else { return }
        // The next film or channel often follows at once.
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { self.next() }
        changed?(true)
    }

    // MARK: fetching

    private func next() {
        guard ready, fetch == nil, running == nil, !stopping, pause == nil, streams.isEmpty, let i = items.firstIndex(where: { $0.state == "waiting" }) else { return }
        let item = items[i]
        guard let url = URL(string: item.url) else { return fail(i) }
        items[i].state = "loading"
        if let data = try? Data(contentsOf: rest(item.key)) {
            // iOS was at it: only iOS can go on with what it has.
            try? FileManager.default.removeItem(at: rest(item.key))
            begin(session.downloadTask(withResumeData: data), item.key)
        } else if UIApplication.shared.applicationState == .background {
            let from = Fetch.size(part(item.key))
            items[i].from = from
            var ask = URLRequest(url: url)
            ask.setValue(item.userAgent, forHTTPHeaderField: "User-Agent")
            if from > 0 { ask.setValue("bytes=\(from)-", forHTTPHeaderField: "Range") }
            begin(session.downloadTask(with: ask), item.key)
        } else {
            let it = Fetch(url, userAgent: item.userAgent, part: part(item.key), mobile: mobileData, tell: { [weak self] bytes, total in
                guard let self, let i = self.items.firstIndex(where: { $0.key == item.key }) else { return }
                self.drops = 0
                self.items[i].bytes = bytes
                self.items[i].total = total
                self.changed?(false)
            }, end: { [weak self] in self?.fetched(item.key, $0) })
            fetch = (item.key, it)
        }
        save()
    }

    private func begin(_ task: URLSessionDownloadTask, _ key: String) {
        task.taskDescription = key
        running = task
        task.resume()
    }

    private func fetched(_ key: String, _ how: Fetch.End) {
        fetch = nil
        guard let i = items.firstIndex(where: { $0.key == key }) else { return next() }
        switch how {
        case .whole: finish(i)
        case .refused, .broken: fail(i)
        case .dropped:
            drops += 1
            guard drops < 6 else { return fail(i) }
            // What is there stays; the provider gets a moment.
            items[i].state = "waiting"
            save()
            let again = DispatchWorkItem { [weak self] in
                self?.pause = nil
                self?.next()
            }
            pause = again
            DispatchQueue.main.asyncAfter(deadline: .now() + Double(drops) * 5, execute: again)
        }
    }

    /// The app is left: iOS goes on where the app was.
    private func left() {
        pause?.cancel()
        pause = nil
        guard fetch != nil else { return next() }
        // iOS stops the app within seconds, unless it says it is busy.
        var busy = UIBackgroundTaskIdentifier.invalid
        let free = {
            UIApplication.shared.endBackgroundTask(busy)
            busy = .invalid
        }
        busy = UIApplication.shared.beginBackgroundTask(expirationHandler: free)
        stop {
            self.next()
            DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: free)
        }
    }

    /// Lets go of the connection and keeps what is there; [then] when it is free.
    private func stop(_ then: @escaping () -> Void) {
        if let (key, it) = fetch {
            fetch = nil
            it.stop()
            if let i = items.firstIndex(where: { $0.key == key }) { items[i].state = "waiting" }
            save()
            // The provider has to see it go, too.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.15, execute: then)
            return
        }
        guard let task = running else { return stopping ? afterStop.append(then) : then() }
        running = nil
        stopping = true
        afterStop.append(then)
        let key = task.taskDescription ?? ""
        let go = {
            let all = self.afterStop
            self.afterStop = []
            all.forEach { $0() }
        }
        // iOS may take its time; whoever wants to watch does not wait for that.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1, execute: go)
        task.cancel { data in
            DispatchQueue.main.async {
                self.stopping = false
                if let i = self.items.firstIndex(where: { $0.key == key }), self.items[i].state == "loading" {
                    if let data { try? data.write(to: self.rest(key)) }
                    self.items[i].state = "waiting"
                    self.save()
                }
                go()
                self.next()
            }
        }
    }

    private func finish(_ i: Int) {
        let key = items[i].key
        let size = Fetch.size(part(key))
        // A provider's refusal is often a page of a few words, with a friendly 200.
        guard size > 200_000 else {
            try? FileManager.default.removeItem(at: part(key))
            return fail(i)
        }
        try? FileManager.default.removeItem(at: file(key))
        do { try FileManager.default.moveItem(at: part(key), to: file(key)) } catch { return fail(i) }
        items[i].state = "done"
        items[i].bytes = size
        items[i].total = size
        drops = 0
        save()
        next()
    }

    private func fail(_ i: Int) {
        items[i].state = "failed"
        drops = 0
        save()
        next()
    }

    public func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData written: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        guard let i = items.firstIndex(where: { $0.key == downloadTask.taskDescription }) else { return }
        items[i].bytes = items[i].from + totalBytesWritten
        items[i].total = totalBytesExpectedToWrite > 0 ? items[i].from + totalBytesExpectedToWrite : 0
        // Four times a second is plenty for a bar.
        guard Date().timeIntervalSince(lastTold) > 0.25 else { return }
        lastTold = Date()
        changed?(false)
    }

    public func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let i = items.firstIndex(where: { $0.key == downloadTask.taskDescription }) else { return }
        if running === downloadTask { running = nil }
        let r = downloadTask.response as? HTTPURLResponse
        guard (200..<300).contains(r?.statusCode ?? 200) else { return fail(i) }
        let key = items[i].key
        let from = items[i].from
        let size = Fetch.size(location)
        // "bytes 100-199/200": 200 in all.
        let all = r?.value(forHTTPHeaderField: "Content-Range")?.split(separator: "/").last.flatMap { Int64($0) }
        guard from > 0, all.map({ from + size == $0 }) ?? (r?.statusCode == 206) else {
            guard from == 0 || all == nil || all == size else { return fail(i) }
            try? FileManager.default.removeItem(at: part(key))
            do { try FileManager.default.moveItem(at: location, to: part(key)) } catch { return fail(i) }
            return finish(i)
        }
        // The rest of what the app had: behind it, a piece at a time and not on the main thread. iOS takes its
        // own file away after this, so it is moved first. Cut short, what is there is still a good beginning.
        let (to, more) = (part(key), folder.appendingPathComponent(key + ".more"))
        try? FileManager.default.removeItem(at: more)
        do { try FileManager.default.moveItem(at: location, to: more) } catch { return fail(i) }
        DispatchQueue.global(qos: .utility).async {
            var good = false
            if let out = try? FileHandle(forWritingTo: to), let inp = try? FileHandle(forReadingFrom: more) {
                do {
                    try out.truncate(atOffset: UInt64(from))
                    try out.seekToEnd()
                    while try autoreleasepool(invoking: {
                        guard let piece = try inp.read(upToCount: 4 << 20), !piece.isEmpty else { return false }
                        try out.write(contentsOf: piece)
                        return true
                    }) {}
                    try out.close()
                    good = true
                } catch {}
            }
            try? FileManager.default.removeItem(at: more)
            DispatchQueue.main.async {
                guard let i = self.items.firstIndex(where: { $0.key == key && $0.state == "loading" }) else { return }
                good ? self.finish(i) : self.fail(i)
            }
        }
    }

    public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        // Stopped by the app itself, or done: handled there.
        guard let error = error as NSError?, let key = task.taskDescription, running == nil || running === task,
              let i = items.firstIndex(where: { $0.key == key && $0.state == "loading" }), !stopping else { return }
        running = nil
        if let data = error.userInfo[NSURLSessionDownloadTaskResumeData] as? Data {
            try? data.write(to: rest(key))
            // The app was closed by hand, or the network went: go on where it was.
            if error.code == NSURLErrorCancelled {
                items[i].state = "waiting"
                save()
                return next()
            }
        }
        fail(i)
    }

    public func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        handled?()
        handled = nil
    }

    // MARK: files

    private func save() {
        if let data = try? JSONEncoder().encode(items) { try? data.write(to: listFile, options: .atomic) }
        changed?(true)
    }

    private func file(_ key: String) -> URL { folder.appendingPathComponent(key) }
    /// What iOS needs to go on with a download that stopped halfway.
    private func rest(_ key: String) -> URL { folder.appendingPathComponent(key + ".rest") }

    /// What is here of a file that is not whole yet.
    private func part(_ key: String) -> URL { folder.appendingPathComponent(key + ".part") }

    /// A plain file name and nothing that leads out of the folder.
    private static func isName(_ key: String) -> Bool {
        key.range(of: "^[a-z]+-[A-Za-z0-9_-]+\\.[a-z0-9]+$", options: .regularExpression) != nil
    }
}
