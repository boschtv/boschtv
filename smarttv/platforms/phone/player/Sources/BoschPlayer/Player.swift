import AVFoundation
import CoreText
import UIKit
import VLCKit

/// One player of the page's (player/engine/NativeEngine.ts): VLC, drawing in a box under the page. It decides
/// nothing itself; a few times a second it tells the page how it stands.
final class Player: NSObject, VLCMediaPlayerDelegate {
    let id: Int
    /// The box on the page (black, as the TV's), and the picture in it.
    let box = UIView()
    private let picture = Screen()
    private let vlc: VLCMediaPlayer
    private let tell: (String, [String: Any]) -> Void
    /// Whether the page takes in what it is told: iOS puts it to sleep while the app is away.
    private let awake: () -> Bool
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
    private var videoTrack = -1
    /// The page knows a track by a number, VLC by a name.
    private var numbers: [String: Int] = [:]
    /// Where it was when last asked: once it has stopped, VLC no longer says.
    private var time = 0
    private var length = 0
    /// Whether VLC began on this address: what it still says of the one before it does not count.
    private var begun = false
    /// Where it has to start, until it is there.
    private var from: Int?
    private var fromTries = 0
    private var asked = false
    private var late = false
    /// The small window over other apps; VLC lets go of it with the picture.
    private weak var window: VLCPictureInPictureWindowControlling?
    private(set) var inWindow = false

    init(id: Int, awake: @escaping () -> Bool, tell: @escaping (String, [String: Any]) -> Void) {
        self.id = id
        self.awake = awake
        self.tell = tell
        vlc = VLCMediaPlayer(options: ["--no-video-title-show"] + SubtitleStyle.options)
        super.init()
        box.backgroundColor = .black
        box.clipsToBounds = true
        box.isUserInteractionEnabled = false
        box.isHidden = true
        picture.clipsToBounds = true
        box.addSubview(picture)
        picture.remote.player = self
        picture.ready = { [weak self] window in self?.has(window) }
        vlc.drawable = picture
        // VLC tells the time once a second by itself: too coarse for the seek bar and for subtitles the page draws.
        vlc.timeChangeUpdateInterval = 0.2
        vlc.minimalTimePeriod = 100_000
        vlc.delegate = self
    }

    func open(url: URL, gen: Int, startMs: Double, live: Bool, smallWindow: Bool, userAgent: String) {
        picture.mayShrink = smallWindow
        if url != self.url { numbers = [:] }
        self.url = url
        self.gen = gen
        self.live = live
        self.userAgent = userAgent
        over = false
        begun = false
        // Not VLC's option start-time: VLC 4 then counts from there, as if the film began at that place.
        from = startMs >= 1000 ? Int(startMs) : nil
        fromTries = 0
        asked = false
        late = false
        time = Int(startMs)
        length = 0
        lastTracks = ""
        guard let media = VLCMedia(url: url) else {
            over = true
            return tell("failed", ["id": id, "gen": gen, "status": 0, "badAddress": true])
        }
        media.addOption(":http-user-agent=\(userAgent)")
        media.addOption(":http-reconnect")
        media.addOption(":network-caching=\(live ? 1500 : 3000)")
        vlc.media = media
        // VLC keeps the speed of the one before; the page only tells a speed that is not the normal one.
        vlc.rate = 1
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
    func seek(_ ms: Double) {
        vlc.time = VLCTime(int: Int32(clamping: Int(ms)))
        window?.invalidatePlaybackState()
    }
    func rate(_ rate: Float) { vlc.rate = rate }
    func volume(_ volume: Double) { vlc.audio?.volume = Int32(max(0, min(1, volume)) * 100) }

    func audio(_ track: Int) {
        if let it = vlc.audioTracks.first(where: { number($0) == track }) { it.isSelectedExclusively = true } else if track < 0 { vlc.deselectAllAudioTracks() }
    }

    func text(_ track: Int) {
        if let it = vlc.textTracks.first(where: { number($0) == track }) { it.isSelectedExclusively = true } else if track < 0 { vlc.deselectAllTextTracks() }
    }

    func video(_ on: Bool) {
        if on {
            vlc.videoTracks.first { number($0) == videoTrack }?.isSelectedExclusively = true
        } else if let it = vlc.videoTracks.first(where: { $0.isSelected }) {
            videoTrack = number(it)
            vlc.deselectAllVideoTracks()
        }
    }

    private func number(_ track: VLCMediaPlayer.Track) -> Int {
        if let known = numbers[track.trackId] { return known }
        numbers[track.trackId] = numbers.count
        return numbers.count - 1
    }

    // MARK: the small window

    private func has(_ window: VLCPictureInPictureWindowControlling) {
        // Only a film or a channel that is watched: not a preview or a clip.
        guard picture.mayShrink else { return }
        self.window = window
        window.stateChangeEventHandler = { [weak self] on in
            DispatchQueue.main.async { self?.window(on) }
        }
    }

    func window(open: Bool) {
        if open { window?.startPictureInPicture() } else { window?.stopPictureInPicture() }
    }

    private func window(_ on: Bool) {
        inWindow = on
        tick()
        guard !on else { return }
        // Back to the app, or closed? The app is on screen again by then, or it is not.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            guard let self, !self.inWindow, UIApplication.shared.applicationState == .background else { return }
            self.asked(false)
            self.leave()
        }
    }

    /// Play or pause in the small window: the page has to know what the viewer wants.
    fileprivate func asked(_ on: Bool) {
        guard gen >= 0, !over else { return }
        if on { play() } else { pause() }
        tell("wanted", ["id": id, "gen": gen, "on": on])
    }

    fileprivate var standing: (time: Int, length: Int, seekable: Bool, playing: Bool) {
        (gen >= 0 ? Int(vlc.time.intValue) : time, live ? 0 : length, !live && vlc.isSeekable, vlc.isPlaying)
    }

    fileprivate func jump(_ ms: Int64, _ done: @escaping () -> Void) {
        let there = { [weak self] in
            done()
            self?.window?.invalidatePlaybackState()
        }
        if !vlc.jump(withOffset: Int32(clamping: ms), completion: there) { done() }
    }

    /// The app is away and no small window shows it: stopped, not paused, which would keep the provider's
    /// connection. The page opens it again when the viewer is back.
    func leave() {
        guard gen >= 0, !over else { return }
        over = true
        timer?.invalidate()
        timer = nil
        vlc.stop()
        tell("left", ["id": id, "gen": gen, "time": time])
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
        guard size != letterSize else { return }
        letterSize = size
        vlc.currentSubTitleFontScale = Float(SubtitleStyle.full) / Float(size)
    }

    /// Fit keeps the film's shape; fill stretches it to the box; cover cuts off what sticks out.
    private func shape() {
        let w = max(1, Int(picture.bounds.width)), h = max(1, Int(picture.bounds.height))
        vlc.videoAspectRatio = fit == "fill" ? "\(w):\(h)" : nil
        // Not VLC's crop: what draws the film since VLC 4 (it can go in the small window) shows all of it anyway.
        vlc.videoFitMode = fit == "cover" ? .larger : .smaller
    }

    // MARK: how it stands

    private func tick() {
        guard gen >= 0, !over else { return }
        let s = vlc.media?.statistics
        let shown = s?.displayedPictures ?? 0
        // Counted per address. Until something of this one was seen or heard, VLC still says where the one before it was.
        let runs = (shown > 0 || (s?.playedAudioBuffers ?? 0) > 0) && isThere()
        if runs {
            time = Int(vlc.time.intValue)
            // Opened over one that still played, it does not say that it opens.
            begun = true
        }
        length = Int(vlc.media?.length.intValue ?? 0)
        guard awake() else { return }
        var now: [String: Any] = [
            "id": id, "gen": gen,
            "time": runs ? time : 0,
            "length": length,
            "playing": vlc.isPlaying,
            "paused": vlc.state == .paused,
            "seekable": vlc.isSeekable,
            "shown": runs ? Int(shown) : 0,
            "decoded": Int(s?.decodedVideo ?? 0),
            "lost": Int(s?.lostPictures ?? 0),
            "read": Int(s?.readBytes ?? 0),
            "bitrate": Double(s?.demuxBitrate ?? 0) * 8_000_000,
            "pip": inWindow ? "on" : window != nil ? "ready" : "no"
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

    /// Whether it is where it had to start. Asked while VLC opens it (stands), it starts there. One opened over
    /// another that still played never says that it opens: it is asked here, once it plays.
    private func isThere() -> Bool {
        guard let from else { return true }
        fromTries += 1
        if !asked && vlc.isSeekable && fromTries >= 2 {
            asked = true
            late = true
            fromTries = 0
            vlc.time = VLCTime(int: Int32(clamping: from))
            return false
        }
        let now = Int(vlc.time.intValue)
        // Asked late, the clock says the old place for a moment more. VLC starts at a key frame near it.
        let near = asked && now > 0 && abs(now - from) < 15_000 && (!late || fromTries >= 3)
        // Not there after five seconds: it plays from where it is.
        if near || fromTries > 20 {
            self.from = nil
            return true
        }
        return false
    }

    private func tracks() -> [[String: Any]] {
        func all(_ type: String, _ list: [VLCMediaPlayer.Track]) -> [[String: Any]] {
            list.map { it in
                var t: [String: Any] = ["type": type, "id": number(it), "on": it.isSelected, "name": it.trackName]
                if let v = it.language { t["language"] = v }
                if let v = it.trackDescription { t["title"] = v }
                // Four letters in a number: "h264", "a52 ".
                let bytes = (0..<4).map { UInt8((it.codec >> (8 * UInt32($0))) & 0xff) }
                t["codec"] = String(decoding: bytes, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
                t["bitrate"] = Double(it.bitrate)
                if let a = it.audio { t["channels"] = Double(a.channelsNumber) }
                if let v = it.video {
                    t["width"] = Double(v.width)
                    t["height"] = Double(v.height)
                    if v.frameRateDenominator > 0 { t["frameRate"] = Double(v.frameRate) / Double(v.frameRateDenominator) }
                }
                return t
            }
        }
        return all("video", vlc.videoTracks) + all("audio", vlc.audioTracks) + all("text", vlc.textTracks)
    }

    func mediaPlayerStateChanged(_ newState: VLCMediaPlayerState) {
        DispatchQueue.main.async { self.stands(newState) }
    }

    private func stands(_ state: VLCMediaPlayerState) {
        window?.invalidatePlaybackState()
        guard gen >= 0, !over else { return }
        switch state {
        case .opening:
            begun = true
            if let from {
                asked = true
                vlc.time = VLCTime(int: Int32(clamping: from))
            }
        case .playing, .paused: begun = true
        case .stopping, .stopped, .error:
            // Not stopped by us (stop and leave end it first).
            guard begun else { return }
            over = true
            // VLC stops when a connection dropped too: only the end of a film is the end.
            if state != .error, !live, length > 0, time > length - 15_000 {
                tell("ended", ["id": id, "gen": gen])
            } else {
                why(state != .error)
            }
        default: break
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

/// What VLC draws in. That it is also this kind of "drawable" gives it the small window over other apps, which iOS
/// opens by itself when the viewer leaves the app while the film plays.
private final class Screen: UIView, VLCPictureInPictureDrawable {
    let remote = Remote()
    var mayShrink = false
    var ready: ((VLCPictureInPictureWindowControlling) -> Void)?

    /// VLC asks for this one by name when it makes the picture; its headers do not have it.
    @objc func canStartPictureInPictureAutomaticallyFromInline() -> Bool { mayShrink }

    /// VLC takes this view's size when it opens an address, and puts its own view in only once it has a picture. Made
    /// larger or smaller in between (full screen while a channel loads), the picture would keep the wrong size.
    override func layoutSubviews() {
        super.layoutSubviews()
        for view in subviews where view.frame != bounds { view.frame = bounds }
    }

    func mediaController() -> VLCPictureInPictureMediaControlling { remote }

    func pictureInPictureReady() -> ((VLCPictureInPictureWindowControlling?) -> Void)? {
        { [weak self] window in
            guard let window else { return }
            DispatchQueue.main.async { self?.ready?(window) }
        }
    }
}

/// The buttons of the small window.
private final class Remote: NSObject, VLCPictureInPictureMediaControlling {
    weak var player: Player?

    func play() { player?.asked(true) }
    func pause() { player?.asked(false) }
    func seek(by offset: Int64, completion: @escaping () -> Void) {
        guard let player else { return completion() }
        player.jump(offset, completion)
    }
    /// 0: live.
    func mediaLength() -> Int64 { Int64(player?.standing.length ?? 0) }
    func mediaTime() -> Int64 { Int64(player?.standing.time ?? 0) }
    func isMediaSeekable() -> Bool { player?.standing.seekable ?? false }
    func isMediaPlaying() -> Bool { player?.standing.playing ?? false }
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
            // As far from the bottom as the app's own (phone.css): in pixels of the screen, however sharp the film is.
            // VLC adds 4% of the picture itself. Small at the top it is a larger part of the picture, just clear of
            // where that runs into the page: not less than this.
            "--sub-margin=\(Int(min(UIScreen.main.nativeBounds.width, UIScreen.main.nativeBounds.height) * 0.05))"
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
