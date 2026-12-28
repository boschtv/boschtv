import AVFoundation
import CoreText
import MobileVLCKit
import UIKit

/// One player of the page's (player/engine/NativeEngine.ts): VLC, drawing in a box under the page. It decides
/// nothing itself; a few times a second it tells the page how it stands.
final class Player: NSObject, VLCMediaPlayerDelegate {
    let id: Int
    /// The box on the page (black, as the TV's), and the picture in it.
    let box = UIView()
    private let picture = UIView()
    private let vlc: VLCMediaPlayer
    private let tell: (String, [String: Any]) -> Void
    private var timer: Timer?
    private var url: URL?
    private var userAgent = ""
    private var live = false
    private var gen = 0
    private var over = false
    private var fit = "contain"
    private var letterSize = SubtitleStyle.full
    private var small = false
    private var lastTracks = ""
    private var videoTrack: Int32 = -1

    init(id: Int, tell: @escaping (String, [String: Any]) -> Void) {
        self.id = id
        self.tell = tell
        vlc = VLCMediaPlayer(options: ["--no-video-title-show"] + SubtitleStyle.options)
        super.init()
        box.backgroundColor = .black
        box.clipsToBounds = true
        box.isUserInteractionEnabled = false
        box.isHidden = true
        picture.clipsToBounds = true
        box.addSubview(picture)
        vlc.drawable = picture
        vlc.delegate = self
    }

    func open(url: URL, gen: Int, startMs: Double, live: Bool, userAgent: String) {
        self.url = url
        self.gen = gen
        self.live = live
        self.userAgent = userAgent
        over = false
        lastTracks = ""
        let media = VLCMedia(url: url)
        media.addOption(":http-user-agent=\(userAgent)")
        media.addOption(":http-reconnect")
        media.addOption(":network-caching=\(live ? 1500 : 3000)")
        if startMs >= 1000 { media.addOption(":start-time=\(startMs / 1000)") }
        vlc.media = media
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        vlc.play()
        timer?.invalidate()
        let every = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in self?.tick() }
        // Also while a finger is on the screen.
        RunLoop.main.add(every, forMode: .common)
        timer = every
    }

    func play() { if !over { vlc.play() } }
    func pause() { if vlc.isPlaying { vlc.pause() } }
    func seek(_ ms: Double) { vlc.time = VLCTime(int: Int32(clamping: Int(ms))) }
    func rate(_ rate: Float) { vlc.rate = rate }
    func volume(_ volume: Double) { vlc.audio?.volume = Int32(max(0, min(1, volume)) * 100) }
    func audio(_ track: Int32) { vlc.currentAudioTrackIndex = track }
    func text(_ track: Int32) { vlc.currentVideoSubTitleIndex = track }

    func video(_ on: Bool) {
        if on {
            if videoTrack >= 0 { vlc.currentVideoTrackIndex = videoTrack }
        } else if vlc.currentVideoTrackIndex >= 0 {
            videoTrack = vlc.currentVideoTrackIndex
            vlc.currentVideoTrackIndex = -1
        }
    }

    func stop() {
        timer?.invalidate()
        timer = nil
        gen = -1
        vlc.stop()
    }

    func release() {
        stop()
        vlc.delegate = nil
        vlc.drawable = nil
        box.removeFromSuperview()
    }

    /// [middle] and [size] of the box on the page, turned by [turn] degrees; [inner]: the picture's place in it.
    /// [ms]: how long it takes to get there (small to full screen and back); 0: at once.
    func place(middle: CGPoint, size: CGSize, turn: Double, inner: CGRect, fit: String, ms: Double) {
        guard ms > 0, !box.isHidden else { return put(middle, size, turn, inner, fit) }
        // The curve of the page's own (Player.tsx).
        let curve = UICubicTimingParameters(controlPoint1: CGPoint(x: 0.3, y: 0), controlPoint2: CGPoint(x: 0.1, y: 1))
        let move = UIViewPropertyAnimator(duration: ms / 1000, timingParameters: curve)
        move.addAnimations { self.put(middle, size, turn, inner, fit) }
        move.startAnimation()
    }

    private func put(_ middle: CGPoint, _ size: CGSize, _ turn: Double, _ inner: CGRect, _ fit: String) {
        box.isHidden = size.width < 1 || size.height < 1
        small = turn == 0 && size.width < size.height * 2 && size.height < 400 && (box.superview?.bounds.height ?? 0) > size.height * 1.5
        letters(small: small)
        box.bounds = CGRect(origin: .zero, size: size)
        box.center = middle
        box.transform = CGAffineTransform(rotationAngle: turn * .pi / 180)
        if picture.frame != inner || self.fit != fit {
            self.fit = fit
            picture.frame = inner
            shape()
        }
    }

    /// Small at the top of the page the letters are larger for the picture, as the app's own are (phone.css).
    private func letters(small: Bool) {
        let size = small ? SubtitleStyle.small : SubtitleStyle.full
        let set = NSSelectorFromString("setTextRendererFontSize:")
        guard size != letterSize, vlc.responds(to: set) else { return }
        letterSize = size
        vlc.perform(set, with: NSNumber(value: size))
    }

    /// Fit keeps the film's shape; fill stretches it to the box; cover cuts off what sticks out.
    private func shape() {
        let shape = "\(max(1, Int(picture.bounds.width))):\(max(1, Int(picture.bounds.height)))"
        set(fit == "fill" ? shape : nil) { vlc.videoAspectRatio = $0 }
        set(fit == "cover" ? shape : nil) { vlc.videoCropGeometry = $0 }
    }

    private func set(_ value: String?, _ to: (UnsafeMutablePointer<CChar>?) -> Void) {
        guard let value else { return to(nil) }
        let copy = strdup(value)
        to(copy)
        free(copy)
    }

    // MARK: how it stands

    private func tick() {
        guard gen >= 0, !over else { return }
        let s = vlc.media?.statistics
        var now: [String: Any] = [
            "id": id, "gen": gen,
            // Until something of this address was seen or heard, VLC still says where the one before it was.
            "time": (s?.displayedPictures ?? 0) > 0 || (s?.playedAudioBuffers ?? 0) > 0 ? Int(vlc.time.intValue) : 0,
            "length": Int(vlc.media?.length.intValue ?? 0),
            "playing": vlc.isPlaying,
            "paused": vlc.state == .paused,
            "seekable": vlc.isSeekable,
            "shown": Int(s?.displayedPictures ?? 0),
            "decoded": Int(s?.decodedVideo ?? 0),
            "lost": Int(s?.lostPictures ?? 0),
            "read": Int(s?.readBytes ?? 0),
            "bitrate": Double(s?.demuxBitrate ?? 0) * 8_000_000
        ]
        let list = tracks()
        // Sorted: a dictionary written out as it is has another order every time, and would be told every time.
        let mark = (try? JSONSerialization.data(withJSONObject: list, options: .sortedKeys)).map { String(decoding: $0, as: UTF8.self) } ?? ""
        if mark != lastTracks {
            lastTracks = mark
            now["tracks"] = list
        }
        tell("tick", now)
    }

    private func tracks() -> [[String: Any]] {
        let info = (vlc.media?.tracksInformation as? [[String: Any]]) ?? []
        func one(_ type: String, _ at: Int, _ index: Int32, _ name: String?, _ on: Int32) -> [String: Any] {
            // By its number, else by its place among those of its kind (a live stream numbers them differently).
            let kind = info.filter { $0[VLCMediaTracksInformationType] as? String == type }
            let x = info.first { ($0[VLCMediaTracksInformationId] as? NSNumber)?.int32Value == index } ?? (at < kind.count ? kind[at] : [:])
            var t: [String: Any] = ["type": type, "id": Int(index), "on": index == on]
            if let name { t["name"] = name }
            if let v = x[VLCMediaTracksInformationLanguage] as? String { t["language"] = v }
            if let v = x[VLCMediaTracksInformationDescription] as? String { t["title"] = v }
            if let v = (x[VLCMediaTracksInformationCodec] as? NSNumber)?.uint32Value {
                // Four letters in a number: "h264", "a52 ".
                let bytes = (0..<4).map { UInt8((v >> (8 * UInt32($0))) & 0xff) }
                t["codec"] = String(decoding: bytes, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            }
            func number(_ key: String) -> Double? { (x[key] as? NSNumber)?.doubleValue }
            if let v = number(VLCMediaTracksInformationAudioChannelsNumber) { t["channels"] = v }
            if let v = number(VLCMediaTracksInformationVideoWidth) { t["width"] = v }
            if let v = number(VLCMediaTracksInformationVideoHeight) { t["height"] = v }
            if let v = number(VLCMediaTracksInformationBitrate) { t["bitrate"] = v }
            if let n = number(VLCMediaTracksInformationFrameRate), let d = number(VLCMediaTracksInformationFrameRateDenominator), d > 0 { t["frameRate"] = n / d }
            return t
        }
        func all(_ type: String, _ indexes: [Any], _ names: [Any], _ on: Int32) -> [[String: Any]] {
            let real = indexes.compactMap { ($0 as? NSNumber)?.int32Value }.filter { $0 >= 0 }
            let place = { (index: Int32) in real.firstIndex(of: index) ?? 0 }
            return indexes.enumerated().compactMap { at, raw in
                // -1 is VLC's own "Disable".
                guard let index = (raw as? NSNumber)?.int32Value, index >= 0 else { return nil }
                return one(type, place(index), index, at < names.count ? names[at] as? String : nil, on)
            }
        }
        return all("video", vlc.videoTrackIndexes, vlc.videoTrackNames, vlc.currentVideoTrackIndex)
            + all("audio", vlc.audioTrackIndexes, vlc.audioTrackNames, vlc.currentAudioTrackIndex)
            + all("text", vlc.videoSubTitlesIndexes, vlc.videoSubTitlesNames, vlc.currentVideoSubTitleIndex)
    }

    func mediaPlayerStateChanged(_ notification: Notification) {
        let state = vlc.state
        guard gen >= 0, !over, state == .ended || state == .error else { return }
        tick()
        over = true
        let time = Double(vlc.time.intValue)
        let length = Double(vlc.media?.length.intValue ?? 0)
        // VLC calls a connection that dropped "ended" too: only the end of a film is the end.
        if state == .ended, !live, length > 0, time > length - 15_000 {
            tell("ended", ["id": id, "gen": gen])
        } else {
            why(state == .ended)
        }
    }

    /// VLC does not say why it stopped; the server does.
    private func why(_ dropped: Bool) {
        guard let url else { return }
        let gen = self.gen
        var ask = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        ask.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        if !live { ask.setValue("bytes=0-1", forHTTPHeaderField: "Range") }
        Headers.of(ask) { [weak self] status in
            guard let self, self.gen == gen else { return }
            self.tell("failed", ["id": self.id, "gen": gen, "status": status ?? 0, "dropped": dropped])
        }
    }
}

/// The subtitles inside a file, which VLC draws, in the look of the app's own (player/engine/SubtitleLayer.tsx):
/// Geist in white, a thin black edge, a sharp shadow down and to the right, no box.
private enum SubtitleStyle {
    /// VLC counts how many letters go in the height.
    /// Larger than on a TV (22), which fills more of what the viewer sees; the same as phone.css.
    static let full = 16
    static let small = 13

    static let options: [String] = {
        let font = Bundle.module.url(forResource: "geist", withExtension: "ttf")
        let known = font.map { CTFontManagerRegisterFontsForURL($0 as CFURL, .process, nil) } ?? false
        return (known ? ["--freetype-font=Geist"] : []) + [
            "--freetype-rel-fontsize=\(full)", "--freetype-color=16777215", "--freetype-opacity=255",
            "--freetype-background-opacity=0", "--freetype-outline-color=0", "--freetype-outline-opacity=255",
            "--freetype-outline-thickness=3", "--freetype-shadow-color=0", "--freetype-shadow-opacity=230",
            "--freetype-shadow-angle=-53", "--freetype-shadow-distance=0.1",
            // As far from the bottom as the app's own: in pixels of the screen, however sharp the film is. Small at
            // the top that is a larger part of the picture, clear of where it runs into the page.
            "--sub-margin=\(Int(min(UIScreen.main.nativeBounds.width, UIScreen.main.nativeBounds.height) * 0.093))"
        ]
    }()
}

/// Asks for an address and hangs up as soon as the answer's first line is there.
private final class Headers: NSObject, URLSessionDataDelegate {
    private let done: (Int?) -> Void
    private var status: Int?

    private init(_ done: @escaping (Int?) -> Void) { self.done = done }

    static func of(_ request: URLRequest, _ done: @escaping (Int?) -> Void) {
        let session = URLSession(configuration: .ephemeral, delegate: Headers(done), delegateQueue: .main)
        session.dataTask(with: request).resume()
        session.finishTasksAndInvalidate()
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        status = (response as? HTTPURLResponse)?.statusCode
        completionHandler(.cancel)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) { done(status) }
}
