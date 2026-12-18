# Samsung Tizen TV: AVPlay reference notes

Status: desk research only. **Nothing in this file has been verified on a real Samsung TV by the
author.** Research date 2026-12-17. The research was cut short; unread leads are in section 16.

Legend used on every claim:

- **[doc KEY]**: stated in official Samsung documentation; KEY points to a URL in section 16.
- **[community KEY]**: taken from source code or issue reports of other projects; URL in section 16.
- **[inference]**: a reasoned guess by the author. Treat as a hypothesis.
- **not confirmed**: no official statement was found; test on a TV before relying on it.

Quotes are verbatim, including the documentation's own typos; "(sic)" marks them.

## 0. Verdicts in one screen

| Topic | Verdict |
| --- | --- |
| Speed 1.25x / 1.5x | Not available through AVPlay. `setSpeed(long playbackSpeed)` takes whole numbers; the reference lists "-16x, -8x, -4x, -2x, 1x, 2x, 4x, 8x, 16x" [doc API]. A jellyfin-tizen collaborator who tried it: "it only supports x1, x2, x4, x8 and x16 speeds - there are no intermediate values" and "there is no sound either" [community JF148]. |
| Speed 2x with sound | **not confirmed**, expect silence. For plain HTTP the reference calls it "(Repeated seek)" [doc API]. HTML5 `playbackRate` is accepted but users report muted audio at any rate other than 1 on Tizen 2.4 to 6.x and again on 9; one report says it works on Tizen 8 [community JF117, JF402]. |
| Two pictures at once | Documented only for Tizen 7.0+ through `IN_APP_MULTIVIEW` with two `webapis.avplaystore` players [doc API]. No per-model decoder table was found. An AVPlay instance and a `<video>` element "cannot play content simultaneously" [doc FAQ-MM]. Plan for one decoder; treat the second picture as an optional upgrade. |
| Endless MPEG-TS over HTTP | The TS container is in the media specifications, but the behaviour of an endless progressive `.ts` (duration, current time, stall, source drop) is **not documented**. Build a watchdog and a full reopen path. |
| Subtitles | AVPlay delivers text through `onsubtitlechange(duration, subtitles, type, attributes)`; the app draws it in HTML. Markup inside the text is **not documented**. Parse external SRT in JavaScript instead of `setExternalSubtitlePath`. |
| Hide and resume | Official: use `suspend()` on hide and `restore()` / `restoreAsync()` on show, not `pause()` / `play()` [doc FAQ-MM]. For live, the parameter rules are contradictory; reopen the stream instead [inference]. Always keep a timeout and a full reopen fallback [community MOONFIN]. |

## 1. Scope

The app plays live MPEG-TS over plain HTTP (`http://host/live/u/p/123.ts`, endless), HLS
(`.m3u8`), and films and episodes as progressive MP4 and MKV over HTTP (H.264 or HEVC video; AAC,
AC3, EAC3, DTS audio; several audio tracks; embedded text subtitles; external SRT files the app
downloads itself). This file covers the `webapis.avplay` adapter for a packaged web app (`.wgt`).

Model year to platform [doc GEN, ENG]:

| Year | Tizen | Web engine | HLS version |
| --- | --- | --- | --- |
| 2026 | 10.0 | Chromium M130 | v10 |
| 2025 | 9.0 | Chromium M120 | v10 |
| 2024 | 8.0 | Chromium M108 | v10 |
| 2023 | 7.0 | Chromium M94 | v7 |
| 2022 | 6.5 | Chromium M85 | v7 |
| 2021 | 6.0 | Chromium M76 | v7 |
| 2020 | 5.5 | Chromium M69 | v7 |
| 2019 | 5.0 | Chromium M63 | v7 |
| 2018 | 4.0 | Chromium M56 | v7 |
| 2017 | 3.0 | Chromium M47 | v7 |
| 2016 | 2.4 | Webkit r152340 | v7 |
| 2015 | 2.3 | Webkit r152340 | v3 |

"Samsung Smart TV from the 2023 lineup onwards will support OS Upgrade. This means that the
General Features are not fixed and can be changed every year." [doc GEN]. From 2023 models on,
the model year does not tell you the Tizen version: detect features, do not assume.

## 2. Setup

### 2.1 Script include and privileges

- The reference: "To use Samsung Product API, `<script type="text/javascript"
  src="$WEBAPIS/webapis/webapis.js"></script>` Should be loaded in index.html" [doc API].
- Privilege, official: "Since 2015 models, the http://developer.samsung.com/privilege/avplay
  privilege is not used in TV Web applications." [doc GUIDE]. Contradiction: Samsung's own samples
  still declare it (config.xml of the 2016 multitasking sample; README of the 2020 player sample
  says it must be included) [community SDF-MT, SDF-AV]. Declaring it is harmless [inference].
- Only `setDrm` and `getUID` carry a privilege in the reference
  (`http://developer.samsung.com/privilege/drmplay`) [doc API]. Not needed here.
- The guide also asks to "set the appropriate content security policy (CSP) in the "config.xml"
  file" [doc GUIDE]. Community apps use `<access origin="*" subdomains="true"></access>`
  [community JFTIZEN].
- `http://tizen.org/privilege/internet`: declared by forum posters next to AVPlay code
  [community FORUM-30108]; whether AVPlay network playback needs it is **not confirmed**.
- Only for the optional recipes: `http://tizen.org/privilege/download` (`tizen.download`)
  [doc DL], `http://tizen.org/privilege/filesystem.read` (`tizen.filesystem`) [doc FILE],
  `http://developer.samsung.com/privilege/productinfo` for `webapis.productinfo`
  [community JFTIZEN].
- `background-support` must stay `"disable"`: "Since 2015 TV models, applications are
  automatically paused when they are hidden." [doc FAQ-OT].
- The 2016 multitasking sample sets metadata `http://samsung.com/tv/metadata/multitasking.support`
  to `true` [community SDF-MT]; whether current firmware still reads it is **not confirmed**.

### 2.2 The object element and the video plane

Official setup step [doc GUIDE]:

```js
var objElem = document.createElement('object');
objElem.type = 'application/avplayer';
// style: left, top, width, height
document.body.appendChild(objElem);
```

"If you use the setDisplayRect() method to change the media display area size or position during
media playback, the object element style attribute must also be changed correspondingly."
[doc GUIDE].

The documentation does not describe the layering. What the samples show:

- Samsung's samples keep an opaque page background (`body { background-color: #222222 }` in the
  2016 sample, `#fff` in the 2020 sample) and place
  `<object id="av-player" type="application/avplayer">` where the picture must appear; the 2016
  sample even gives it `z-index: -1` [community SDF-MT, SDF-AV].
- Stremio appends the object at 100% size with a black background and puts the subtitle `<div>`
  above it with `zIndex 1` [community STREMIO].
- Reading [inference]: the picture is drawn on a plane under the web page; the object element is
  the cut-out. HTML placed above the object in z-order covers the picture, so overlays (controls,
  subtitles) need transparent backgrounds where the picture must stay visible. The rest of the
  page may be opaque.
- Open point: Samsung TOAST creates the object with `width:0px; height:0px` inside a container
  and sizes the picture with `setDisplayRect` [community TOAST]. That suggests the rectangle,
  not the object box, decides where the picture is. Which of the two the firmware really uses,
  and whether a page with no object element and a transparent body works, is **not confirmed**.
- Safe rule [inference]: always create the object, give it exactly the same rectangle as
  `setDisplayRect`, keep everything stacked above that area transparent.
- "No video, only audio": the FAQ points at `setDisplayRect` and 4K support [doc FAQ-MM]. Two 2025
  forum reports of audio with a black picture (MP4 and HLS, one on a 2021 AU7700) got no answer
  [community FORUM-40399, FORUM-40226].

### 2.3 setDisplayRect coordinates

`void setDisplayRect(unsigned long x, unsigned long y, unsigned long width, unsigned long height);`
[doc API]

- "The 4 parameters specify the left side, top, window width, and window height based on a 1920 x
  1080 resolution screen, regardless of the actual application resolution." [doc API]
- "the TV screen resolution is always treated as 1920x1080 px, regardless of the application
  resolution or viewport size." Conversion: `var ratio = 1920 /
  window.document.documentElement.clientWidth;` then multiply left, top, width, height
  [doc GUIDE]. TOAST does the same with `Math.ceil` [community TOAST].
- App resolution, two official pages disagree: General Specifications says application
  resolution "1920x1080 (All models)" [doc GEN]; Managing Screen Resolution lists "Samsung UHD TV
  1920x1080" and "Samsung FHD TV 1280x720" and adds: "multimedia elements always have the
  1920x1080 px resolution, as defined by the AVPlay API. When you scale the application screen
  size up or down, multimedia elements are not scaled" [doc RES]. Use the ratio formula always.
- On a 4K panel the page is still 1920 wide; the rectangle stays in 1920x1080 units and the
  picture is rendered at panel resolution by the video plane [inference].
- Valid states: `"IDLE", "READY", "PLAYING", "PAUSED" (when APP is using normal calling sequence ,
  OPEN+setDisplay+PREPARE etc)` [doc API]. Negative values throw InvalidValuesError.
- The reference says width "Must be less than the TV screen width." while its own examples call
  `setDisplayRect(0, 0, 1920, 1080)` [doc API].
- Community code that deviates: Stremio passes `window.innerWidth` / `innerHeight` directly
  (correct only when the viewport is 1920 wide) [community STREMIO]; the AVPlayStore sample scales
  by `screenWidth / 1920` from `tizen.systeminfo` [community SDF-STORE].

### 2.4 setDisplayMethod

`void setDisplayMethod(AVPlayDisplayMode displayMode);` States IDLE, READY, PLAYING, PAUSED.
Since 6.0 an unknown value throws TypeMismatchError [doc API].

```
enum AVPlayDisplayMode {
  "PLAYER_DISPLAY_MODE_LETTER_BOX",        // Letterbox mode
  "PLAYER_DISPLAY_MODE_FULL_SCREEN",       // Full-screen mode
  "PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO"  // Screen mode based on video dar/par info
};
```

"By default, video is displayed full screen within the media display area." (stretched to the
rectangle). To keep the aspect ratio: `setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX')`
[doc GUIDE].

## 3. State machine

`enum AVPlayPlayerState { "NONE", "IDLE", "READY", "PLAYING", "PAUSED" };` NONE "Player is not
created", IDLE "Player is created but not prepared", READY "Player is ready to play media"
[doc API]. `getSubState()` (since 9.0) can also return "PRELOAD" [doc API].

Valid states exactly as the API reference words them [doc API]; last column from the guide's
Table 4 [doc GUIDE].

| Method | Valid states (API reference) | State after / guide differs |
| --- | --- | --- |
| `open` | "NONE", "IDLE" | IDLE |
| `close` | NONE, IDLE, READY, PLAYING, PAUSED | NONE |
| `prepare`, `prepareAsync` | "IDLE", "READY" | READY |
| `play` | "READY", "PLAYING", "PAUSED" | PLAYING |
| `pause` | "PLAYING", "PAUSED" | PAUSED |
| `stop` | NONE, IDLE, READY, PLAYING, PAUSED | IDLE |
| `seekTo` | "IDLE","READY", "PLAYING" (buffered data is flushed and buffering starts over), "PAUSED" | unchanged |
| `jumpForward`, `jumpBackward` | "READY" (when using the synchronous prepare method), "PLAYING", "PAUSED" | guide: READY, PLAYING, PAUSED |
| `setDisplayRect`, `setDisplayMethod` | IDLE, READY, PLAYING, PAUSED | |
| `setListener` | "NONE", "IDLE" (recommended), "READY", "PLAYING", "PAUSED" | guide: any |
| `getState`, `getVersion`, `getDuration`, `getCurrentTime` | any | |
| `setStreamingProperty`, `setBufferingParam` | "IDLE" only | |
| `getStreamingProperty` | READY, PLAYING, PAUSED | |
| `setTimeoutForBuffering` | IDLE, READY, PLAYING, PAUSED | |
| `setSpeed` | "READY, "PLAYING", "PAUSED" (sic) | |
| `getTotalTrackInfo` | "READY" (when using the synchronous prepare method), "PLAYING", "PAUSED" | |
| `getCurrentStreamInfo` | READY, PLAYING, PAUSED | |
| `setSelectTrack` | "READY" (for Smooth Streaming only), "PLAYING", "PAUSED" (for TEXT tracks only) | |
| `setSilentSubtitle` | "IDLE", "READY" (when using the synchronous prepare method), "PLAYING", "PAUSED" | guide: IDLE, READY, PLAYING, PAUSED |
| `setExternalSubtitlePath` | IDLE, READY, PLAYING, PAUSED | |
| `setSubtitlePosition` | "PLAYING", "PAUSED" | |
| `suspend` | "READY, "PLAYING", "PAUSED" (sic) | |
| `restore`, `restoreAsync` | "NONE", "PLAYING", "PAUSED" | guide: PLAYING, PAUSED (contradiction) |
| `setVideoStillMode`, `enableAudioStream`, `disableAudioStream` | IDLE, READY, PLAYING, PAUSED | |

Rules that follow:

- With `prepareAsync`, do track listing, jumps and `setSilentSubtitle` after `play()`; the
  reference guarantees them in READY only "when using the synchronous prepare method"
  [doc API] + [inference].
- `stop()`: "The AVPlay instance enters the IDLE state. The instance retains its configuration,
  such as the media URI, display area, and event methods. To replay the media, you can simply call
  the prepare() and play() methods again." [doc GUIDE]
- `prepare()` "can take a long time to execute. Do not call it from your application's UI thread"
  [doc GUIDE]. A web app has one thread: use `prepareAsync` [inference].
- "When the AVPlay instance starts preparing the media, the onbufferingstart() event handler is
  invoked, and the AVPlay instance enters the READY state." [doc GUIDE]

How failures are reported [doc API, WEBAPI]:

| Kind of call | Failure channel |
| --- | --- |
| Synchronous methods | throw a WebAPIException: TypeMismatchError, NotSupportedError, InvalidValuesError, InvalidStateError, InvalidAccessError, UnknownError |
| `prepareAsync`, `seekTo`, `jumpForward`, `jumpBackward`, `restoreAsync` | throw only TypeMismatchError; everything else arrives in `errorCallback(WebAPIError)` with `code`, `name`, `message` |
| During playback | listener `onerror(AVPlayError)`, and `onerrormsg(AVPlayError, json)` since 6.0 |

While an async seek or jump runs: "During this async operation, the other API would not be
allowed. So, the application needs to wait for one of both callbacks( SuccessCallback,
errorCallback) before any other API call." `pause()` throws InvalidAccessError "if this API
couldn't operate at the moment. (E.g. During the async operation such as seekTo, etc.)" [doc API]

## 4. Method reference

All signatures are from section 2.2 of the API reference page [doc API]. The module is "Since :
2.3"; a method without its own "Since" inherits that.

Inconsistencies inside the reference page itself: the top summary table lists
`AVPlayPlayerState getSubState();` but the interface listing omits it; the "Full WebIDL" at the
bottom omits `getVideoSize`, `getCodecInfo`, `getSubState`, `setSeamlessLooping` and
`onresourceconflicted`.

**Not in the reference at all** (do not call them): `setPreferTextLanguage`,
`setPreferAudioLanguage`, `setAudioStreamInfo`, `setVideoStreamInfo`, a `START_BITRATE` property
type (only `STARTBITRATE` inside `ADAPTIVE_INFO`), any low-latency property, any property for
arbitrary HTTP request headers, `createAVPlay`. Also absent but seen in community code:
`setBufferSize`, property `SET_BUFFER_SIZE` [community MOONFIN], and `getStreamingProperty` names
`DURATION`, `BUFFER_SIZE`, `START_FRAGMENT`, `CUSTOM_MESSAGE`, `CURRENT_BANDWITH`
[community SDF-PLAYER16].

### 4.1 Lifecycle

| Signature | Notes |
| --- | --- |
| `void open(DOMString url);` | "It can be an absolute local path or a remote URL from a network-based stream server." Relative local paths are not supported [doc GUIDE]. Throws TypeMismatchError, NotSupportedError, InvalidValuesError, InvalidStateError, UnknownError. |
| `void prepare();` | Synchronous. InvalidValuesError "if given URL through open() is invalid"; InvalidAccessError "if given URL through open() is valid, but not exist or not accessible due to Network Issue". |
| `void prepareAsync(optional SuccessCallback? successCallback, optional ErrorCallback? errorCallback);` | "This method is preferred over prepare because it returns immediately and does not block the application thread during preparation." With `PREBUFFER_MODE` the success callback fires when prebuffering is complete. Error types in the callback: NotSupportedError, InvalidValuesError, InvalidAccessError, InvalidStateError, UnknownError. |
| `void play();` | "Starts stream playback, or resumes stream playback after pause." Remark: "Adaptive streaming using TS container (for e.g. HLS) with audio sample rate changing across variants may cause audio loss." |
| `void pause();` | "If this method is called successfully, current time updates are stopped." |
| `void stop();` | "Stops the player. Call this function after the video finishes playing." Guide: "Failure to stop playback after the media has finished playing causes the media player window to show the final frame continuously." |
| `void close();` | "Destroys the player object." |
| `AVPlayPlayerState getState();` | Any state. |
| `AVPlayPlayerState getSubState();` | Since 9.0. "Retrieves the current player including Preloading state." |
| `DOMString getVersion();` | Any state. Format not documented. |

### 4.2 Position and seeking

| Signature | Notes |
| --- | --- |
| `unsigned long getDuration();` | Milliseconds. |
| `unsigned long getCurrentTime();` | Milliseconds. |
| `void seekTo(long milliseconds, optional SuccessCallback? successCallback, optional ErrorCallback? errorCallback);` | "For HTTP streaming, this method is successful even when the specified timestamp is invalid. The internal player automatically resets an out-of-range value to an in-range one." Live: "seek position must be within DVR range. DVR range could be retrieved using GET_LIVE_DURATION property". Error types: NotSupportedError, InvalidValuesError, InvalidStateError, UnknownError. |
| `void jumpForward(long milliseconds, optional SuccessCallback? successCallback, optional ErrorCallback? errorCallback);` | "Skips playback forward by a specific amount of time. The player state is unchanged." "Passing the optional callbacks is recommended. For best performance, ensure that the previous call to this API was successful." |
| `void jumpBackward(long milliseconds, optional SuccessCallback? successCallback, optional ErrorCallback? errorCallback);` | Same rules. |
| `void setSpeed(long playbackSpeed);` | See section 6. |

Seek limits:

- "The new time must be a positive value, which is less than the duration of the media."
  [doc GUIDE]
- Start position: "You can also set the start position for media playback by calling the seekTo()
  method when the AVPlay instance is in the IDLE state." (guide example: `open`, `seekTo(600000,
  successCallback, errorCallback)`, `prepare()`) [doc GUIDE].
- "The seekTo() method of the AVPlay API cannot be used to move to the video start time (0
  milliseconds) or end time. To move to the beginning of a video, you can stop and restart the
  video, or move to a position close to the beginning, such as 1000 milliseconds." [doc FAQ-MM]
- "Seek (jump) function is not supported if the index table is corrupted." [doc MEDIA-2026 and
  earlier years]
- The guide spells the method `jumpFoward` (sic) in one place; the real name is `jumpForward`.

### 4.3 Listener

`void setListener(AVPlayPlaybackCallback playbackCallback);` "To avoid missing necessary
information, the onbufferingstart, onbufferingprogress, onbufferingcomplete, onerror, onerrormsg,
onevent, and ondrmevent listeners must be set during the "IDLE" state." "All callback functions
are optional." [doc API]

```
[Callback=FunctionOnly, NoInterfaceObject] interface AVPlayPlaybackCallback {
  void onbufferingstart();
  void onbufferingprogress(unsigned long percent);
  void onbufferingcomplete();
  void oncurrentplaytime(unsigned long currentTime);
  void onstreamcompleted();
  void onevent(AVPlayEvent eventid, DOMString data);
  void onerror(AVPlayError eventid);
  void onerrormsg(AVPlayError eventid, DOMString errorMsg);
  void ondrmevent(AVPlayDrmType type, drmData data);
  void onsubtitlechange(DOMString duration, DOMString subtitles, DOMString type, AVPlaySubtitleAttribute[] attributes);
  void onresourceconflicted();
};
```

| Callback | Details |
| --- | --- |
| `onbufferingstart`, `onbufferingprogress(percent)`, `onbufferingcomplete` | Complete fires when the `PLAYER_BUFFER_FOR_PLAY` amount is buffered, or when the `setTimeoutForBuffering` time has passed "irrespective of buffering progress" [doc API]. |
| `oncurrentplaytime(currentTime)` | Milliseconds in every sample. Call interval not documented; Stremio interpolates between calls [community STREMIO]. |
| `onstreamcompleted` | The guide's listener calls `webapis.avplay.stop()` here [doc GUIDE]. |
| `onevent(eventid, data)` | See section 10. |
| `onerror(eventid)` | AVPlayError name as string, see section 10. |
| `onerrormsg(eventid, errorMsg)` | Since 6.0. "errorMsg : DOMString JSON string containing all media-related info with respect to the error scenario." |
| `onsubtitlechange(...)` | See section 5.7. |
| `onresourceconflicted()` | Since 10.0. "Callback method for resource conflict notifications." |

### 4.4 Tracks

`AVPlayStreamInfo[] getTotalTrackInfo();` and `AVPlayStreamInfo[] getCurrentStreamInfo();`

```
dictionary AVPlayStreamInfo { unsigned long index; AVPlayStreamType type; DOMString extra_info; };
enum AVPlayStreamType { "VIDEO", "AUDIO", "TEXT" };
```

`extra_info` formats given under `getTotalTrackInfo` [doc API]:

| Type | Format string |
| --- | --- |
| VIDEO | `"{"fourCC":"%s","Width":"%u","Height":"%u","Bit_rate":"%u"}"` |
| AUDIO | `"{"language":"%s","channels":"%d","sample_rate":"%d","bit_rate":"%d","fourCC":"%s"}"` |
| TEXT | `"{"track_num":"%d","track_lang":"%s","subtitle_type":"%d","fourCC":"%s"}"` |

- Examples under `getCurrentStreamInfo`: video `"{fourCC:"H264","Width":"1920","Height":"1080",
  "Bit_rate":" 477000"}"` (first key unquoted in the page), audio `"{"language":"en",
  "channels":"2","sample_rate":"44100","bit_rate":"96000","fourCC":"AACL"}"`, text
  `"{"track_num":"0","track_lang":"en","subtitle_type":"-1","fourCC":"TTML"}"`. "If the stream is
  invalid, the DOMString is null and the index value is -1." [doc API]
- All values are strings. Wrap `JSON.parse` in try/catch [inference].
- "Some of them are not constant value" for adaptive streaming; for HLS the language "is same as
  what represented on given manifest file" [doc API].
- Which fourCC strings appear for AC3, EAC3, DTS, SRT, ASS, mov_text: **not documented**.
- Stremio drops tracks whose codec matches `/^(DTS|TRUEHD|MLP|HDMV\/PGS|VOBSUB|DVBSUB)/` when it
  maps file metadata onto AVPlay's list [community STREMIO]. Reading: AVPlay does not list them,
  so image subtitles (PGS, VobSub, DVB) are not selectable [inference].

`void setSelectTrack(AVPlayStreamType trackType, long trackIndex);` "Switches audio or subtitle
tracks during playback." `trackType` is "AUDIO" or "TEXT"; `trackIndex` is the "AVPlayStreamInfo
index". 'The trackType "TEXT" is not supported for DASH streaming.' [doc API]

- Audio: only in PLAYING per the state list. FAQ: "When the media has multiple audio tracks, you
  must use the setSelectTrack() method to define the audio track to play. The method must be
  called when the AVPlay instance is in the playing state." [doc FAQ-MM]
- Stremio's code comments: "tizen 3 does not allow changing audio track when paused" and "tizen 5
  does, but it will only change getProp('selectedAudioTrackId') after playback starts"; it defers
  the call until playing [community STREMIO].
- Whether a seek is needed to make the new track audible, and how long the glitch is: **not
  confirmed**. A forum thread titled "Video temporarily freezes after switching audio track"
  exists but could not be read [community FORUM-14665, title only].
- Streaming FAQ: "Switching the audio quality or video resolution during playback is not
  supported. However, you can switch between audio tracks during playback." [doc FAQ-ST]

`void enableAudioStream();` / `void disableAudioStream();` "This API is available in TV since
Tizen 6.5" [doc API]. For multi-player setups, section 9.

### 4.5 Subtitles

| Signature | Notes |
| --- | --- |
| `void setSilentSubtitle(boolean onoff);` | "Enables or disables external subtitles." "onoff : Boolean value: true: Subtitles are hidden false: Subtitles are shown. The application does not receive any subtitle-related events." The last sentence is ambiguous in the page; samples call `setSilentSubtitle(true)` to switch subtitles off [community SDF-SUB20]. |
| `void setExternalSubtitlePath(DOMString filePath);` | "Only absolute local paths are supported. If the subtitle file is stored remotely, you must first download the file to local storage, and pass the absolute local path." |
| `void setSubtitlePosition(long position);` | "Adjusts external subtitle synchronization with the audio and video." Milliseconds; "a positive delay displays the subtitles later, while a negative delay displays the subtitles sooner." |

```
dictionary AVPlaySubtitleAttribute { DOMString attr_type; long start_pos; long stop_pos; };
```

Formats: the subtitles guide lists "SAMI (".smi") (in UTF-8 encoding), SMPTE-TT, DFXP (for Smooth
Streaming only)" [doc SUBS]; General Specifications lists SAMI (UTF-8), SubRip, SMPTE-TT, Closed
Caption for all years and WebVTT (out-of-band) from 2017 [doc GEN]. Whether SubRip applies to
`setExternalSubtitlePath`, to embedded tracks, or both is **not documented**. Embedded SRT / ASS
in MKV and mov_text in MP4 through AVPlay: **not confirmed** (Stremio relies on it on real TVs
and strips ASS position tags, which implies ASS text arrives raw) [community STREMIO].

### 4.6 Buffering and timeouts

| Signature | Notes |
| --- | --- |
| `void setTimeoutForBuffering(unsigned long seconds);` | "When the specified amount of time has passed, the onbufferingcomplete callback is invoked, irrespective of buffering progress. If not set using this method, the default buffer size is 32MB or 10 seconds of playable data, and 20 seconds time-out." "Depending on network conditions, 3 to 10 seconds is recommended." |
| `void setBufferingParam(AVPlayBufferOption option, AVPlayBufferSizeUnit unit, unsigned long amount);` | IDLE only. "The time buffer size must be at least 4 seconds." Since 6.0 a bad enum or number throws TypeMismatchError instead of InvalidValuesError. |

```
enum AVPlayBufferOption { "PLAYER_BUFFER_FOR_PLAY", "PLAYER_BUFFER_FOR_RESUME" };
enum AVPlayBufferSizeUnit { "PLAYER_BUFFER_SIZE_IN_SECOND" };
```

- `PLAYER_BUFFER_FOR_PLAY`: "Initial buffering scenario". `PLAYER_BUFFER_FOR_RESUME`:
  "Re-buffering which might be occured (sic) after initial buffering during the playback."
- '"PLAYER_BUFFER_SIZE_IN_BYTE" property has been deprecated from Tizen version 5.0' [doc API].
- Example: `webapis.avplay.setBufferingParam("PLAYER_BUFFER_FOR_PLAY",
  "PLAYER_BUFFER_SIZE_IN_SECOND", 5);` [doc API]
- Contradiction on defaults: the streaming FAQ says "By default, the AVPlay API implements a 10
  second or 15 MB buffer. ... While there is no maximum buffer size, it is not recommended to
  modify the default values." [doc FAQ-ST]
- There is no API to read the buffer level [inference from the interface listing].

### 4.7 Streaming properties

`void setStreamingProperty(AVPlayStreamingPropertyType propertyType, DOMString propertyParam);`
IDLE only. `DOMString getStreamingProperty(AVPlayStreamingPropertyType propertyType);` READY,
PLAYING, PAUSED [doc API].

```
enum AVPlayStreamingPropertyType {
  "COOKIE", "USER_AGENT", "PREBUFFER_MODE", "ADAPTIVE_INFO", "SET_MODE_4K", "LISTEN_SPARSE_TRACK",
  "IS_LIVE", "AVAILABLE_BITRATE", "GET_LIVE_DURATION", "CURRENT_BANDWIDTH", "USE_VIDEOMIXER",
  "SET_MIXEDFRAME", "PORTRAIT_MODE", "IN_APP_MULTIVIEW"
};
```

| Property | Direction | Value and notes [doc API unless tagged] |
| --- | --- | --- |
| `COOKIE` | set | "HTTP request cookie used to establish the session with the HTTP server." Value format not captured in these notes. |
| `USER_AGENT` | set | "HTTP user agent, used in the HTTP request header." The page's own example spells it differently: `setStreamingProperty("USERAGENT", "samsungsmooth-agent/1.1");`. Which spelling the firmware accepts is **not confirmed**; try `USER_AGENT` first. |
| `PREBUFFER_MODE` | set | "The second parameter indicates start-time for prebuffered content, in milliseconds." Example value `"5000"`. |
| `ADAPTIVE_INFO` | set | Parameters joined with `|`, for example `"BITRATES=5000~10000|STARTBITRATE=HIGHEST|SKIPBITRATE=LOWEST"`. See below. |
| `SET_MODE_4K` | set | `"TRUE"` or `"FALSE"`. See section 7. |
| `IN_APP_MULTIVIEW` | set | Since 7.0. `"VIDEO_VIEW_RESOURCE_MAIN"` or `"VIDEO_VIEW_RESOURCE_SUB"`. "Property to select the Scaler type, By Default MAIN Scaler selected." |
| `IS_LIVE` | get | "Whether the stream is LIVE or VOD. Applicable to all streaming types." Return format not documented; forum code compares with `"0"` [community FORUM-26050]. |
| `GET_LIVE_DURATION` | get | Since 2.4. "String describing the duration of live content." Used as `"start|end"` in the reference example (`.split('|')[0]`, `[1]`); milliseconds per community code [community MOONFIN]. |
| `AVAILABLE_BITRATE`, `CURRENT_BANDWIDTH` | get | Adaptive streaming only. |
| `LISTEN_SPARSE_TRACK` | set | Smooth Streaming only. |
| `USE_VIDEOMIXER`, `SET_MIXEDFRAME`, `PORTRAIT_MODE` | set | B2B products only. |

`ADAPTIVE_INFO` parameters:

| Parameter | API reference [doc API] | Adaptive guide [doc ABR] |
| --- | --- | --- |
| `BITRATES=` | "Use '~' to define a bandwidth range (5000 ~ 20000). You can also define a specific bandwidth for playback." | `BITRATES= 5000~50000`, `BITRATES=6000` |
| `STARTBITRATE=` | 'Valid values are "LOWEST", "HIGHEST", and "AVERAGE". You can also define a specific bandwidth for the start of playback.' | same |
| `SKIPBITRATE=` | "Defines the bandwidth to use after a skip operation." | "Bit rate to ignore during streaming" (contradiction) |
| `STARTFRAGMENT=` | "For live content playback, defines the start fragment number." | not listed |
| `FIXED_MAX_RESOLUTION=` | `max_widthXmax_height`, example `FIXED_MAX_RESOLUTION=7680X4320`; since Tizen 5.0 | "for 4K and 8K streaming only, if resolutions not defined in meta data" |
| `START_TIME=` | not listed | "Resume time for live streaming", "Time in milliseconds" |

Deprecations noted in the reference: `PROPERTY_HD_AUDIO` (2.4), `WIDEVINE` (4.0),
`SET_VR360_MODE` (5.0), `SET_MODE_4K` for Retail TV (5.0). The method text also says "Use the
CUSTOM_MESSAGE property for streaming engine or CP-specific settings", but `CUSTOM_MESSAGE` is
not in the enum and has no documented format [doc API].

### 4.8 Multitasking

| Signature | Notes [doc API] |
| --- | --- |
| `void suspend();` | "Pauses the player state when the application is sent to the background. Saves the current statistics for the ongoing playback session." |
| `void restore(optional DOMString? URL, optional unsigned long? resumeTime, optional boolean? bPrepare);` | Example: `webapis.avplay.restore(url, 0, false);` |
| `void restoreAsync(optional DOMString? URL, optional unsigned long? resumeTime, optional boolean? bPrepare, optional SuccessCallback? successCallback, optional ErrorCallback? errorCallback);` | No "Since" given. "This method is preferred over restore". "Application is required to make further calls to avplay on its success or failure callback happens." |

Parameters of `restore`, verbatim:

- `URL`: "Optional updated URL after suspend. If null, the stored URL is used."
- `resumeTime`: "(milliseconds) Optional. Position from which to resume playback. If 0, the stored
  position is used. For live streaming, this parameter is not meaningful. Do not pass 0 for this
  parameter. For DRM-encrypted content playback, if the DRM session has expired, to recreate the
  playback pipeline, pass 0 for this parameter."
- `bPrepare`: "Optional boolean. false (default): Player sets the resume behavior automatically.
  true: Player does not resume automatically. The application must invoke the prepare and play
  methods. For live streaming, this parameter is not meaningful. Do not pass true for this
  parameter."
- "For live streaming or DRM-encrypted content playback, you must check whether the streaming URL
  has changed or the DRM session or license has expired, and specify the new URL and DRM
  information as needed."

### 4.9 Other members

| Member | Since / product | Use here |
| --- | --- | --- |
| `void setVideoStillMode(DOMString mode);` | 4.0; TV, AV, B2B. `"true"` / `"false"` strings. "Still mode is for freezing last frame in display buffer." | Could hide the black flash between two streams; **not confirmed** on TV. |
| `void setLooping(boolean isLooping);` | 4.0; B2B (LFD) only | no |
| `void setSeamlessLooping();` | 10.0; IDLE; local files only | no |
| `void setDisplayRotation(DOMString displayRotation);` | 4.0. The FAQ still says AVPlay "does not support rotating or mirroring the video image" [doc FAQ-MM] | no |
| `void setVideoRoi(double x_ratio, double y_ratio, double w_ratio, double h_ratio);` | 6.0; B2B (LFD). "NotSupportedError, if this API is called from a TV device application." | no |
| `AVPlayVideoSeamlessInfo getVideoSeamlessInfo();` | 6.5 B2B; "Starting from 10.0, API is supported in TV and AV"; local content only on TV | no |
| `AVPlayVideoSize getVideoSize();`, `AVPlayCodecInfo getCodecInfo();` | 10.0. "For TV this API is supported for local content only." | no (HTTP content) |
| `setDrm`, `getUID`, `setSoundAnalysisListener`, `unsetSoundAnalysisListener` | | no |

## 5. Recipes (ES5)

Call order, film: `open` -> `setListener` -> `setDisplayRect` -> `setDisplayMethod` -> optional
IDLE-only settings (`setStreamingProperty`, `setBufferingParam`) -> `seekTo(resumeMs)` in IDLE ->
`prepareAsync` -> in the success callback `play()` -> in PLAYING: `getTotalTrackInfo`,
`setSelectTrack` -> ... -> `stop()` -> `close()`.

Call order, live: `open` -> `setListener` -> `setDisplayRect` -> `setDisplayMethod` -> optional
`setStreamingProperty('USER_AGENT', ...)` -> `setTimeoutForBuffering` -> `prepareAsync` ->
`play()`. No seek. On error, end of stream or stall: `stop()` -> `close()` -> start again.

The order `open`, display, listener, prepare is the documented one [doc GUIDE, API]; the
defensive parts (timeouts, generation counter, watchdog) are [inference] backed by community code.

### 5.1 Shared helpers

```js
var av = webapis.avplay;      // or webapis.avplaystore.getPlayer()
var gen = 0;                  // bumped on every teardown; stale callbacks compare against it

function applyRect(el) {      // el = the <object type="application/avplayer"> element
  var r = el.getBoundingClientRect();
  var k = 1920 / window.document.documentElement.clientWidth;      // guide formula
  av.setDisplayRect(Math.max(0, Math.round(r.left * k)), Math.max(0, Math.round(r.top * k)),
                    Math.round(r.width * k), Math.round(r.height * k));
}

function teardown() {         // stop() and close() are valid in every state
  gen++;
  resetSeek();                // 5.4
  clearSubtitle();            // 5.7
  try { av.stop(); } catch (e1) {}
  try { av.close(); } catch (e2) {}
}

function prepareWithTimeout(ms, ok, fail) {
  var g = gen, done = false;
  var t = setTimeout(function () { if (!done && g === gen) { done = true; fail('timeout'); } }, ms);
  av.prepareAsync(function () {
    if (done || g !== gen) { return; }
    done = true; clearTimeout(t); ok();
  }, function (err) {                       // WebAPIError: err.name, err.message
    if (done || g !== gen) { return; }
    done = true; clearTimeout(t); fail(err);
  });
}
```

Names the recipes use but do not define are supplied by the app: `objEl`, `currentUrl`, `isLive`,
`currentLiveUrl()`, `filmListener`, `saveResumePoint()`, `flushPendingPlayPause()`, `noop`.

The prepare timeout matters: a forum report describes `prepareAsync` calling neither callback for
some HLS live streams (fixed on the server side by removing renditions below 1280x720)
[community FORUM-26050].

### 5.2 Film at a resume position

```js
function startFilm(url, resumeMs, listener, objEl, ok, fail) {
  teardown();
  try {
    av.open(url);                                          // -> IDLE
    av.setListener(listener);                              // IDLE is the recommended state
    applyRect(objEl);
    av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX');
    if (resumeMs >= 1000) { av.seekTo(resumeMs); }         // IDLE seek = start position
    prepareWithTimeout(30000, function () {
      try { av.play(); ok(); } catch (e) { fail(e); }
    }, function (err) { teardown(); fail(err); });
  } catch (e) { teardown(); fail(e); }                     // synchronous WebAPIException
}
```

- IDLE seek is from the guide. Stremio does the same (`seekTo` right after `open`, then
  `prepareAsync`, then `play`) and retries the whole load up to 5 times after a prepare error
  [community STREMIO]. Moonfin clamps the IDLE seek to at least 1000 ms [community MOONFIN].
- Whether the callbacks of an IDLE `seekTo` fire before `prepare` is **not documented**; the
  guide's own example calls `prepare()` straight after it.
- Progressive resume needs HTTP Range support on the server [inference].

### 5.3 Live MPEG-TS and HLS

```js
function startLive(url, listener, objEl, ok, fail) {
  teardown();
  try {
    av.open(url);
    av.setListener(listener);
    applyRect(objEl);
    av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX');
    // av.setStreamingProperty('USER_AGENT', 'MyPlayer/1.0');          // IDLE only
    // av.setBufferingParam('PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', 4);
    // av.setBufferingParam('PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', 4);
    av.setTimeoutForBuffering(10);                         // seconds
    prepareWithTimeout(20000, function () {
      try { av.play(); ok(); } catch (e) { fail(e); }
    }, function (err) { teardown(); fail(err); });
  } catch (e) { teardown(); fail(e); }
}
```

Watchdog for an endless stream (all [inference]; the documentation describes no reconnect):

```js
var lastPos = -1, lastMove = 0, bufSince = 0, retries = 0;
var liveListener = {
  oncurrentplaytime: function (ms) {
    if (ms !== lastPos) { lastPos = ms; lastMove = Date.now(); retries = 0; }
  },
  onbufferingstart: function () { bufSince = Date.now(); },
  onbufferingcomplete: function () { bufSince = 0; lastMove = Date.now(); },
  onstreamcompleted: function () { reconnect('ended'); },
  onerror: function (name) { reconnect(name); }
};
setInterval(function () {
  var now = Date.now(), st = 'NONE';
  try { st = av.getState(); } catch (e) {}
  if (st === 'PLAYING' && lastMove && now - lastMove > 12000) { reconnect('stalled'); }
  if (bufSince && now - bufSince > 25000) { reconnect('buffering'); }
}, 2000);
function reconnect(why) {                                  // back off: 1 s, 2 s, 4 s ... max 15 s
  var delay = Math.min(15000, 1000 * Math.pow(2, retries++));
  lastMove = 0; bufSince = 0;
  teardown();
  setTimeout(function () { startLive(currentLiveUrl(), liveListener, objEl, noop, noop); }, delay);
}
```

HLS additions:

- After prepare: `av.getStreamingProperty('IS_LIVE')`; for a live window
  `av.getStreamingProperty('GET_LIVE_DURATION').split('|')` gives start and end, and "seekpoint
  must be between StartTime and Endtime" [doc API].
- Optional before prepare: `av.setStreamingProperty('ADAPTIVE_INFO', 'STARTBITRATE=HIGHEST')`.
  **not confirmed** as useful for single-variant playlists.

### 5.4 Seek and +/-10 s with overlapping requests

Rule: one seek at a time, nothing else until its callback [doc API]. Pattern below follows
Moonfin's queue (newest target wins, timeout for a seek that never answers, clamp away from the
end because "Seeking into the very last second races the stream completed event")
[community MOONFIN].

```js
var seekBusy = false, seekNext = null, seekTarget = null;

function resetSeek() { seekBusy = false; seekNext = null; seekTarget = null; }

function seekTo(ms) {
  var dur = 0;
  try { dur = av.getDuration(); } catch (e) {}
  ms = Math.max(1000, Math.floor(ms));                     // FAQ: 0 and the end are not reachable
  if (dur > 2000) { ms = Math.min(ms, dur - 1000); }
  seekTarget = ms;
  if (seekBusy) { seekNext = ms; return; }                 // coalesce
  runSeek(ms);
}

function runSeek(ms) {
  var g = gen, answered = false, guard;
  function finish() {
    if (answered || g !== gen) { return; }
    answered = true; clearTimeout(guard); seekBusy = false;
    clearSubtitle();
    if (seekNext !== null) { var n = seekNext; seekNext = null; runSeek(n); }
    else { seekTarget = null; flushPendingPlayPause(); }   // run a play()/pause() queued meanwhile
  }
  seekBusy = true;
  guard = setTimeout(finish, 10000);
  try { av.seekTo(ms, finish, finish); } catch (e) { finish(); }
}

function jump(deltaMs) {                                   // repeated presses add up
  var base = seekTarget !== null ? seekTarget : av.getCurrentTime();
  seekTo(base + deltaMs);
}
```

- `jumpForward(10000, ok, err)` / `jumpBackward(10000, ok, err)` do the same natively; the queue
  above makes three quick presses mean 30 s, which the native calls do not guarantee [inference].
- Queue `play()` and `pause()` while `seekBusy`; calling them during a seek is what "leave(s) the
  playhead stuck or throw(s) INVALID_OPERATION" [community MOONFIN].
- "Some firmware never fires buffering events after the seek flush and leaves the pipeline
  parked, so play is nudged back on shortly after" [community MOONFIN]: after a seek that started
  in PLAYING, re-check the state after about 250 ms and call `play()` if it reads READY or PAUSED.

### 5.5 Audio tracks

```js
function listTracks() {                                    // call in PLAYING or PAUSED
  var out = { audio: [], text: [] }, all = [], i, x;
  try { all = av.getTotalTrackInfo(); } catch (e) { return out; }
  for (i = 0; i < all.length; i++) {
    x = {};
    try { x = JSON.parse(all[i].extra_info) || {}; } catch (e2) {}
    if (all[i].type === 'AUDIO') {
      out.audio.push({ index: all[i].index, lang: x.language, codec: x.fourCC, ch: x.channels });
    } else if (all[i].type === 'TEXT') {
      out.text.push({ index: all[i].index, lang: x.track_lang, codec: x.fourCC });
    }
  }
  return out;
}

var pendingAudio = null;
function selectAudio(index) {
  if (av.getState() !== 'PLAYING') { pendingAudio = index; return; }   // apply on next PLAYING
  try { av.setSelectTrack('AUDIO', index); } catch (e) { /* InvalidStateError and others */ }
}
```

- Apply `pendingAudio` right after `play()` succeeds. Read back with `getCurrentStreamInfo()`.
- Expect a short freeze; if the new track stays silent, `seekTo(av.getCurrentTime())` as a
  fallback [inference], **not confirmed**.
- Default track choice: skip DTS on 2018+ models, see section 7.

### 5.6 Embedded subtitle tracks

- List: `listTracks().text`. Switch: `av.setSelectTrack('TEXT', index)` (PLAYING or PAUSED)
  [doc API, SUBS]. The guide's example: `setSelectTrack('TEXT',2)`.
- Off: `av.setSilentSubtitle(true)` and clear the overlay. On: `av.setSilentSubtitle(false)`.
  Stremio never calls it and just stops drawing [community STREMIO]; do both [inference].
- "If the video file contains internal subtitles, no additional configuration is needed"
  [doc SUBS].
- FAQ note of unclear scope: "To display internal subtitles, the user must switch on the "Caption"
  setting on the TV. On some TV models, the "Caption" setting is available only when the TV input
  source is the broadcast signal." [doc FAQ-MM]. Whether it affects `onsubtitlechange`:
  **not confirmed**.

### 5.7 Drawing subtitles from onsubtitlechange

Arguments [doc API]:

| Argument | Reference text |
| --- | --- |
| `duration` | "How long the subtitle data should show(unsigned long value in milliseonds (sic))"; typed `DOMString` in the signature |
| `subtitles` | "DOMString. The actual subtitle data. It can be of type text of type image." |
| `type` | "DOMString of unsigned int value. A value of '0' means subtitle data is of type text and '1' means subtitle data is of type Image" |
| `attributes` | 'array of AVPlaySubtitleAttribute "attr_type": "AttributeType:value"; "start_pos": start position as long; "stop_pos": stop position as long' |

- Contradiction: a 2018 Samsung sample declares five arguments, `function(duration, text, type,
  attriCount, attributes)` [community SDF-SUB18]; the 2020 sample and Stremio use only
  `(duration, text)` [community SDF-SUB20, STREMIO]. Read the first three positionally and
  treat the rest as optional.
- Markup in the text is **not documented**. Samsung samples assign it to `innerHTML` (2018) or
  `innerText` (2020); Stremio strips `/^\{(\\an[1-8])+\}/i` and assigns `innerHTML`.
  Assume `<br>`, `<i>`, `<b>`, `<font>` and ASS override blocks can appear [inference].
- There is no "clear" event: hide the text yourself after `duration` [community STREMIO].
- No example values for `attributes` exist in the documentation.

```js
var subEl = document.getElementById('subs');               // CSS: white-space: pre-line
var subTimer = null, subsOn = true;

function clearSubtitle() {
  if (subTimer) { clearTimeout(subTimer); subTimer = null; }
  if (subEl) { subEl.textContent = ''; }
}

function onsubtitlechange(duration, text, type) {
  var ms, plain;
  if (!subsOn || String(type) === '1') { return; }         // '1' = image data: ignore
  ms = parseInt(duration, 10) || 0;
  plain = String(text || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')                               // never inject stream text as HTML
    .replace(/\{\\[^}]*\}/g, '');                          // ASS override blocks such as {\an8}
  clearSubtitle();
  if (!plain) { return; }
  subEl.textContent = plain;
  if (ms > 0) { subTimer = setTimeout(clearSubtitle, ms); }
}
```

Clear on seek, stop, track change and when subtitles are switched off. On pause, stop the timer
and restart it with the remaining time on resume, as Stremio does [community STREMIO]. Whether
the text arrives entity-encoded is **not confirmed**.

### 5.8 External SRT

Recommendation: parse SRT in JavaScript and draw it with the same overlay. Reasons:

- The subtitles guide does not list SRT for external files (only SAMI, SMPTE-TT, DFXP) while
  General Specifications lists SubRip; which one applies is unclear [doc SUBS, GEN].
- Only SAMI has a documented encoding (UTF-8) [doc SUBS].
- The native path needs a local file: "Downloading the subtitle file to the "wgt-private-tmp"
  virtual root (the application's private volatile storage) is recommended." [doc SUBS], plus the
  download privilege, and "On 2015 different format of the URI is needed" [community SDF-SUB20].
- Stremio renders external subtitles in HTML on Tizen for the same reason [community STREMIO].
- Manual timing offset and frame-rate correction are trivial in JavaScript.

```js
function parseSrt(text) {
  var re = /(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/;
  var blocks = text.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n{2,}/);
  var cues = [], i, lines, m;
  function t(h, mi, s, f) { return ((+h * 60 + +mi) * 60 + +s) * 1000 + +(f + '00').substr(0, 3); }
  for (i = 0; i < blocks.length; i++) {
    lines = blocks[i].split('\n');
    if (lines.length && !re.test(lines[0])) { lines.shift(); }        // counter line
    m = lines.length ? re.exec(lines[0]) : null;
    if (!m) { continue; }
    cues.push({ start: t(m[1], m[2], m[3], m[4]), end: t(m[5], m[6], m[7], m[8]),
                text: lines.slice(1).join('\n').replace(/<[^>]+>/g, '') });
  }
  return cues;
}

function cueAt(cues, ms) {                                 // ms = play time + user offset
  var i;
  for (i = 0; i < cues.length; i++) {
    if (ms >= cues[i].start && ms < cues[i].end) { return cues[i].text; }
  }
  return '';
}
```

Drive it from `oncurrentplaytime` plus a 100 ms timer that extrapolates with `Date.now()` while
PLAYING. Fetch with XMLHttpRequest; files that are not UTF-8 need decoding (`TextDecoder` on the
2015 / 2016 WebKit engines: **not confirmed**).

Native alternative [doc SUBS, DL], if ever needed:

```js
var req = new tizen.DownloadRequest(subtitleUrl, 'wgt-private-tmp');
tizen.download.start(req, {
  oncompleted: function (id, fullPath) {
    av.setExternalSubtitlePath(fullPath);                  // guide: while in IDLE, before prepare
    // ... prepareAsync, play; av.setSubtitlePosition(ms) to shift timing
  },
  onfailed: function (id, error) {}
});
```

"wgt-private-tmp": "Files in this directory are removed when the application is terminated or the
Web runtime is restarted." [doc FILE]

### 5.9 Teardown

1. Stop timers (watchdog, subtitle, seek guard); bump the generation counter.
2. `av.stop()` then `av.close()` [community TOAST uses this order]. Stremio only calls `stop()`
   between streams [community STREMIO]; `close()` frees the decoder for other users [inference].
3. On `onstreamcompleted` always call `stop()` [doc GUIDE].
4. Screen saver: TOAST switches it with `webapis.appcommon.setScreenSaver(
   webapis.appcommon.AppCommonScreenSaverState.SCREEN_SAVER_OFF)` while playing and `..._ON` after
   [community TOAST]. Whether AVPlay blocks the screen saver by itself is **not confirmed**.

### 5.10 Hide and show (visibilitychange)

Official statements:

- "When the user switches from your application to another application or TV channel, JavaScript
  execution is paused, and your application must save its current state to RAM and hide in the
  background." "The visibilitychange event also fires when the application exits." [doc MULTI]
- "if you use the AVPlay API to play media content, do not call the pause() and play() methods
  when the application is hidden and resumed. Instead, call the suspend() method to save the
  playback state, and the restore() method to restore it" [doc FAQ-MM]
- "When the application is hidden during media playback, implement the same behavior as clicking
  the "Return" key during playback." [doc MULTI]
- After resume, check the network: `webapis.network.isConnectedToGateway()` [doc MULTI].
- Contradiction: the 2016 Samsung sample calls `pause(); suspend();` on hide and `restore();
  play();` on show [community SDF-MT].

```js
var held = null;
document.addEventListener('visibilitychange', function () {
  if (document.hidden) { onHide(); } else { onShow(); }
});

function onHide() {
  var st = 'NONE';
  try { st = av.getState(); } catch (e) {}
  if (st !== 'READY' && st !== 'PLAYING' && st !== 'PAUSED') { return; }
  held = { url: currentUrl, live: isLive, paused: st === 'PAUSED',
           posMs: isLive ? 0 : av.getCurrentTime() };
  saveResumePoint(held);                                   // the app may be killed while hidden
  resetSeek();
  if (isLive) { teardown(); return; }                      // live: reopen on show
  try { av.suspend(); } catch (e2) { teardown(); }
}

function onShow() {
  var h = held, g, done = false, t;
  if (!h) { return; }
  held = null;
  if (h.live) { startLive(currentLiveUrl(), liveListener, objEl, noop, noop); return; }
  function reopen() { startFilm(h.url, h.posMs, filmListener, objEl, noop, noop); }
  function ok() {
    if (done || g !== gen) { return; }
    done = true; clearTimeout(t);
    try { if (!h.paused && av.getState() === 'PAUSED') { av.play(); } } catch (e) { reopen(); }
  }
  function bad() { if (done || g !== gen) { return; } done = true; clearTimeout(t); reopen(); }
  g = gen;
  t = setTimeout(bad, 10000);
  try {
    if (typeof av.restoreAsync === 'function') { av.restoreAsync(h.url, h.posMs, false, ok, bad); }
    else { av.restore(h.url, h.posMs, false); ok(); }
  } catch (e) { bad(); }
}
```

- Live: the reference says of `resumeTime` "not meaningful. Do not pass 0" and of `bPrepare`
  "Do not pass true", without saying what to pass; a live URL may also have expired. Reopening is
  the simple, defensible choice and matches the guide's "same behavior as ... Return" [inference].
- State after `suspend()` is **not documented**; `restore` lists "NONE", "PLAYING", "PAUSED", so
  it probably reads NONE [inference]. The AVPlayStore sample only restores in those states
  [community SDF-STORE].
- Whether playback continues by itself after `restore(..., false)` is **not documented**.
- "A restore that can't reach its stream calls neither callback and leaves the player idle"
  [community MOONFIN], hence the timer. Moonfin passes `bPrepare = true` and then prepares itself.
- Timers do not run while hidden: "Be careful when using the time() method. When an application
  is in the hidden state, JavaScript execution is paused" [doc MULTI]. Reset watchdog clocks in
  `onShow`.
- Models without multitasking terminate the app instead of hiding it: "Th (sic) models which have
  low memory specifications might not support multitasking." [doc MULTI]. Save the resume point
  during playback, not only on hide.
- Moonfin also listens for `webkitvisibilitychange`, claiming "Tizen 4 only has the
  webkit-prefixed visibility API" [community MOONFIN]; **not confirmed**, harmless to add.
- HTML5 path for comparison: on 2018 to 2020 models a `<video>` element stopped playing after the
  app was hidden and shown; the fix was a new element and player instance [community RX1184].

## 6. Playback speed

What the documentation says:

- `void setSpeed(long playbackSpeed);` "Sets the current playback rate. Positive parameter values
  play the media forwards, while negative values cause the media to play in reverse. The range of
  valid playback rates depends on the streaming protocol. If the input parameter is out of range,
  the player returns the PLAYER_ERROR_INVALID_PARAMETER flag." Parameter: "playbackSpeed : -16x,
  -8x, -4x, -2x, 1x, 2x, 4x, 8x, 16x". "For the general HTTP and HTTPS, the supported playback
  rate is -8x ~ 8x. (Repeated seek)" [doc API]
- Trick play ranges [doc GUIDE]: Smooth Streaming -16x ~ +16x; HTTP(S) -8x ~ +8x; MPEG-DASH -16x ~
  +16x; HLS "Since 2017 models: -16x ~ +16x for content with EXT-X-I-FRAME-STREAM_INF tag only".
  "Widevine Modular(L1) and Trick Play are only supported to VOD streaming." [doc GEN]
- HTML5: "To control the playback rate (trick play) of the media, set the playbackRate property
  as a multiplier for the playback rate." Examples use 0.5 and 2.0 [doc VIDEO].
- Samsung's own .NET TV player documentation: "If you use the SetPlaybackRate() method to set the
  playback rate to a value that is not 1.0, sound is muted." [doc NET]. That is a different API
  on the same platform; applying it to AVPlay is [inference].
- The resource guideline names "Playback Speed Adjustment (which allows users to play content
  faster or slower than the default 1x speed)" as a feature that needs extra hardware memory
  [doc HW], and the checklist has "Check that playing video at an increased playback rate works
  properly." [doc CHECK]. So speed control exists as a platform concept; how a web app gets it
  with sound is not described anywhere found.

Community evidence:

| Path | Report |
| --- | --- |
| AVPlay `setSpeed` | "I tried to implement the player with AVPlay and there is no sound either. In addition, it only supports x1, x2, x4, x8 and x16 speeds - there are no intermediate values." (jellyfin-tizen collaborator, 2022) [community JF148] |
| AVPlay `setSpeed` with a float | Stremio calls `AVPlay.setSpeed(parseFloat(value))` inside try/catch; no evidence that fractions work [community STREMIO] |
| `<video>.playbackRate` | No sound above 1x on a 2016 KU model, NU7400 (Tizen 4), a 2021 Q80A, The Frame 2021, RU7100; "there is no `preservesPitch` option" [community JF117] |
| `<video>.playbackRate` | One user: sound kept after the upgrade to Tizen 8.0 (2024) [community JF117]; another: silent again on Tizen 9, "This issue was not there with Tizen OS 8" (2026) [community JF402] |
| `<video>.playbackRate` | One user had sound with strong pitch distortion at 2x (model not given) [community JF148] |
| Another app on the same RU7100 | A web-video app plays up to 4x with normal audio [community JF117]. It may use MSE; that MSE keeps audio at speed is [inference], **not confirmed** |

Verdict:

- 1.25x and 1.5x through AVPlay: no. Not documented, integer type, and the one hands-on report
  says there are no intermediate values.
- 2x through AVPlay: probably picture only (trick play by repeated seeking) on progressive HTTP;
  not available on HLS without an I-frame playlist; not meaningful on live.
- HTML5 `playbackRate`: accepted on every engine, audio muted on most reported firmware.
- Product decision [inference]: hide speed control on Tizen until a TV test proves sound at
  1.5x on that firmware; if offered, detect per firmware and label rates without sound.

## 7. 4K / UHD, HDR and codecs

Detection:

- `webapis.productinfo.isUdPanelSupported()` ("true : 4K or higher resolution supported"),
  `is8KPanelSupported()` (since 4.0), `isUHDAModel()` (since 3.0) [doc UHD, PRODINFO]. Then
  "Implement video playback using the AVPlay API" [doc UHD].
- HDR: "Not all Samsung TVs support HDR video. To determine whether the TV supports HDR content,
  use the isHdrTvSupport() method of the AVInfo API." [doc FAQ-MM]; `boolean isHdrTvSupport();`
  since 2.3 [doc AVINFO].

`SET_MODE_4K`:

- 'Forces the player to use the 4K UHD decoder. Its parameter can be the string "TRUE" or
  "FALSE".' "In the case of adaptive streaming which requires stream-change for different video
  resolution during the playback, Only if the given media URI such as mpd in MPEG-DASH or m3u8 in
  HLS through open() method doesn't describe entire required video resolutions, pass TRUE with
  this property in IDLE state." [doc API]
- '"SET_MODE_4K" property has been deprecated from Tizen version 5.0 for Retail TV. Property
  "ADAPTIVE_INFO" with attribute "FIXED_MAX_RESOLUTION=max_widthXmax_height" has been available
  since 5.0 as an alternative.' and 'calling setStreamingProperty with SET_MODE_4K with parameter
  "TRUE" is same as setting "ADAPTIVE_INFO" with attribute "FIXED_MAX_RESOLUTION=3840X2160".'
  [doc API]
- Contradiction: the streaming FAQ still says "To enable streaming 4K UHD video, use the
  setStreamingProperty() method to set the SET_MODE_4K property to TRUE." [doc FAQ-ST]. The 2016
  samples pass lower-case `"true"` [community SDF-MT, SDF-PLAYER16].
- For progressive MP4 / MKV the documentation states no requirement. Suggested rule [inference],
  **not confirmed**: UHD panel and 4K content on Tizen below 5.0: set `SET_MODE_4K` to `"TRUE"`
  in IDLE inside try/catch; Tizen 5.0 and later: set nothing for progressive files, and use
  `FIXED_MAX_RESOLUTION=3840X2160` only for HLS whose playlist hides its resolutions.

Limits from the media specifications [doc MEDIA-2015 to MEDIA-2026]:

- "HEVC: Supported only for MKV/MP4/TS containers." (every year)
- "MSE supports resolutions up to FHD; it does not support UHD." (most model groups, every year).
  4K therefore needs AVPlay or the native `<video src>` path, not hls.js / mpegts.js.
- HEVC maximum: UHD groups 3840x2160 or 4096x2160 at 60 fps (premium groups 120 fps from 2020);
  FHD groups 1920x1080 at 60 fps (for example 25TV_BASIC2 (FHD), 24TV_BASIC4 (FHD),
  23TV / 22TV / 21TV_BASIC1 (FHD), 20TV_BASIC2, 19TV_BASIC2, 18TV_STANDARD3, 17TV_STANDARD,
  16TV_STANDARD2, 15TV_STANDARD2). All 2026 groups are UHD.
- No scaling beyond the specification [doc FAQ-ST]: on an FHD-group TV pick the 1080p copy.
  jellyfin-web caps the bitrate at 20 Mbit/s when `isUdPanelSupported()` is false
  [community JFWEB].
- "Media with higher bit or frame rate than specifications can cause video or audio playback to
  stall." "Network streaming content playback can be choppy, depending on network status."
- DTS: 2015 and 2016 list "DTS (Core, LBR)"; 2017 "DTS (Core, LBR, HD_MA, HD_HRA)"; the 2018 to
  2022 and 2024 to 2026 pages say "The DTS Audio codec is not supported on <year> TVs. For smooth
  playback, if a DTS Audio track is part of your manifest, make sure other audio tracks can be
  selected."; the 2023 page says "not supported since 2023 TV models running Tizen 7.0".
  jellyfin-web disables DTS for Tizen 4.0 and later [community JFWEB].
- Audio from 2018: AC-3, AC-4, LPCM, ADPCM, AAC, HE-AAC, DD+ ("5.1 channel supported"), MP3,
  G.711, Opus, WMA (dropped on 24TV_BASIC4 and from 2025), MPEG-H (South Korea only). TrueHD is
  not in the lists; Stremio filters TRUEHD and MLP [community STREMIO].
- What happens when the only audio track is DTS (silent picture or an error): **not confirmed**.

HDR:

- No page found describes HDR10, HDR10+ or HLG signalling for AVPlay; there is no API switch in
  the reference. Only the 8K recommendation table mentions "Supported: HLG, HDR10, HDR10+"
  [doc ABR]. HDR is presumably taken from the stream itself [inference].
- jellyfin-web (HTML5 path): HDR10 and HDR10+ where HDR10 is supported ("HDR10+ videos can be
  safely played on all HDR10 capable devices, just without the dynamic metadata"), HLG where
  supported, and "Tizen TV does not support Dolby Vision at all, but it can safely play the HDR
  fallback." [community JFWEB]. Dolby Vision without an HDR10 / HLG base layer: expect wrong
  colours [inference], **not confirmed**.
- The panel can stay in HDR mode after an HDR `<video>` element is cleared; Moonfin loads a tiny
  SDR clip to reset it [community MOONFIN]. Whether AVPlay `close()` has the same effect is
  **not confirmed**.

## 8. Live MPEG-TS over HTTP and HLS

Endless `.ts` over HTTP, what is known:

| Question | Answer |
| --- | --- |
| Is it supported? | TS is a listed container and "HTTP" is "Yes" for all years [doc MEDIA-*, GEN]. An endless progressive TS is not mentioned anywhere: **not confirmed**, although community players are built on it (leads in section 16). |
| `getDuration()` | **not documented**. Expect 0 or a meaningless value [inference]. |
| `getCurrentTime()` | **not documented**. May start at the stream's own timestamp rather than 0 [inference]. Use it only to detect progress. |
| `GET_LIVE_DURATION` | Documented for live streaming engines; a live TS stream "keeps no range" [community MOONFIN]. |
| Seeking | Not possible on an endless stream [inference]. Hide seek and jump controls. |
| Stall or source drop | **not documented**. Candidates: `onerror` with `PLAYER_ERROR_CONNECTION_FAILED`, `onstreamcompleted` on a clean end of the HTTP body, or silence. Handle all three (5.3). |
| Reconnect | Nothing automatic is documented. Reopen from the app. |
| Speed, trick play | No. |
| UDP / RTP | "Samsung TVs do not support the UDP protocol." [doc FAQ-ST]; unicast RTP not supported on TV [doc FAQ-SP]. |

Buffer settings for live: defaults are 10 seconds of data (4.6). Lowering to the 4 s minimum
shortens the start delay but raises stall risk on weak Wi-Fi [inference].

HLS:

- Versions: v10 on 2024 to 2026, v7 on 2016 to 2023, v3 on 2015 [doc GEN].
- MPEG-TS segments: AES-128 and SAMPLE-AES yes; trick play, multiple audio, multiple subtitles
  and fMP4 segments since Tizen 3.0 [doc GEN].
- Tags [doc GEN]: since 2.4 EXT-X-MEDIA, EXT-X-BYTERANGE, EXT-X-I-FRAMES-ONLY,
  EXT-X-I-FRAME-STREAM-INF, EXT-X-SESSION-KEY; since 3.0 EXT-X-PROGRAM-DATE-TIME, EXT-X-MAP,
  EXT-X-DISCONTINUITY-SEQUENCE, EXT-X-DATERANGE; since 6.0 the low-latency tags (PART-INF,
  SERVER-CONTROL, PART, SKIP, RENDITION-REPORT); 7.0 PRELOAD-HINT; 8.0 EXT-X-BITRATE. Listed as
  not supported: EXT-X-START, EXT-X-PLAYLIST-TYPE, EXT-X-GAP, EXT-X-INDEPENDENT-SEGMENTS,
  EXT-X-DEFINE, EXT-X-SESSION-DATA, EXT-X-CONTENT-STEERING.
- A vendor blog disagrees for older sets: on Tizen 2.4 "No support for alternative audio tracks",
  "No support for discontinuity sequence"; on 2.3 "No support for session keys", "No byte-range
  request support"; and for 5.5 it lists no CMAF, no EXT-X-MAP, no start offsets
  [community DOLBY]. Where it conflicts with Samsung's table, test.
- Live seek: "The jumpForward(), jumpBackward(), and seekTo() methods ... have limited
  functionality in live streaming. If you want to use live seek, the streaming server must
  maintain past and future segments. The seekable range is limited to the segments maintained on
  the server." [doc ABR]
- "To retrieve the live stream duration, use the getStreamingProperty("GET_LIVE_DURATION") method
  instead of the getDuration() method." [doc FAQ-ST]
- "Adaptive streaming officially supports seamless switching only for resolution and bitrate
  changes. Seamless playback is not guaranteed when other stream properties (such as the frame
  rate) change mid-stream." [doc MEDIA-*]
- A 2020 forum report: seeking back in live HLS froze on one frame; unanswered
  [community FORUM-1239].
- Catch-up served as a finite HLS or TS URL behaves like a film [inference].

HTTP details:

- User agent: `USER_AGENT` property in IDLE (spelling issue in 4.7). The default user agent of
  AVPlay requests is **not documented**.
- Custom request headers (Referer, Authorization): no property exists in the reference;
  **not confirmed** that it is possible at all.
- Cookies: `COOKIE` property in IDLE [doc API, FAQ-ST].
- Redirects: **not confirmed**. Forum threads report failures when a URL redirects (titles and
  search excerpts only, not read in full) [community FORUM-4745]. If redirects fail on a TV,
  resolve the final URL in JavaScript first [inference].
- HTTPS on 2015 / 2016 models: "I've seen similar issues before when hitting an HTTPS endpoint on
  an older model like the 2015 or 2016, try hitting an http endpoint" (cipher support)
  [community FORUM-5325]. Plain HTTP is a documented protocol [doc GEN]; no mixed-content rule
  for AVPlay was found (its traffic does not pass through the web engine: "the Web Inspector
  detects only ordinary Web traffic. It does not detect network traffic from, for example, media
  playback using the AVPlay API." [doc FAQ-TE]).
- `PLAYER_ERROR_CONNECTION_FAILED`: "Make sure the URL is correct, the media server is accessible,
  and the connection uses the appropriate security settings and certificates." [doc FAQ-MM]

## 9. Multiple players at once

Documented:

- `AVPlayManagerObject getPlayer();` on `webapis.avplaystore`: "Creates a player instance that can
  be used for parallel pre-buffering. Up to 4 player instances can exist simultaneously."
  Exceeding it throws QUOTA_EXCEEDED_ERR "(Max player count reached)" [doc STORE]. This is about
  instances, not about pictures on screen.
- Pre-buffering a second stream and switching: `open` -> `setStreamingProperty("PREBUFFER_MODE",
  "5000")` -> `setDisplayRect` -> `prepare()`; later `Player1.stop(); Player2.play();` [doc API].
  Sequential, one picture.
- Two pictures, since Tizen 7.0, verbatim from the reference:

```js
player1 = webapis.avplaystore.getPlayer()
player2 = webapis.avplaystore.getPlayer();
player1.open(MainUrl);
player1.setListener(listener1);
player1.setDisplayRect(0, 0, 1920, 1080);
//player1.setStreamingProperty('IN_APP_MULTIVIEW','VIDEO_VIEW_RESOURCE_MAIN');
//By default it will use MAIN Video Resource
player1.prepare();
player1.play();

player2.open(SubURL);
player2.setListener(listener2);
player2.setDisplayRect(700, 0, 600, 400);
player2.disableAudioStream();
player2.setStreamingProperty('IN_APP_MULTIVIEW','VIDEO_VIEW_RESOURCE_SUB');
player2.prepare();
player2.play();
```

- `enableAudioStream()` moves the sound to the calling instance: "This Api disables audio stream
  of current active player instance and then enable Audio for the player instance for which
  enableAudioStream() has been called." TV since Tizen 6.5 [doc API].
- `onresourceconflicted()` since 10.0 [doc API].
- "Can I play media using a "video" element and an "AVPlay" instance at the same time? No. A video
  element and an AVPlay instance cannot play content simultaneously." [doc FAQ-MM]
- The mixer mode with two rectangles (`USE_VIDEOMIXER`, `SET_MIXEDFRAME`) is for B2B products
  only [doc API]; its guide lists only Signage as supported device and says "A maximum 2 videos
  can output on a single display." [doc SEAM]
- Dual decoding counts against the app memory limit ("UHD model 380 MB", "FHD model 300 MB")
  [doc HW].
- No table of decoder counts per model or year was found: **not documented**.

Community:

- Two `<video>` elements on Tizen 7.0: "When I play the video in the second tag, playback in the
  first tag stops. If I try to play both videos simultaneously, they experience frequent
  buffering." No solution given [community FORUM-35315].
- "Can we play 2 or more Videos in tizen avplay api" (2023): no answer [community FORUM-25658].
- Warning: a regenerated knowledge-hub article recommends `webapis.avplay.createAVPlay()`. That
  method does not exist in the API reference; ignore the article [community KH].

Recommendation for a small live preview plus a main picture [inference]:

1. Baseline for every model: one player. The preview is the main player shown in a small
   rectangle; going full screen is `setDisplayRect` plus the object element style, without
   reopening the stream (rectangle changes during playback are documented, 2.2; the checklist
   also tests small / full-screen switching [doc CHECK]). Starting a film stops the preview.
2. Optional upgrade on Tizen 7.0 and later: two `avplaystore` players with
   `IN_APP_MULTIVIEW`, audio disabled on the preview. Guard every call with try/catch, fall back
   to the baseline on any exception or on `onresourceconflicted`, and test the memory limit on a
   mid-range model. Whether mid-range models have the second scaler is **not confirmed**.
3. Never combine a `<video>` element with a playing AVPlay instance.

## 10. Errors and events

`onerror(eventid)` values, with the reference's meaning [doc API] and a suggested reaction
[inference]:

| Name (verbatim) | Meaning in the reference | Suggested reaction |
| --- | --- | --- |
| `PLAYER_ERROR_NONE` | "Operation has successfully completed; no error." | ignore |
| `PLAYER_ERROR_INVALID_PARAMETER` | "Unable to find the parameter" | programming error; log |
| `PLAYER_ERROR_NO_SUCH_FILE` | "Unable to find the specified media content" | show "not available"; no retry |
| `PLAYER_ERROR_INVALID_OPERATION` | "Invalid API Call at the moment" | teardown and reopen once |
| `PLAYER_ERROR_SEEK_FAILED` | "Failed to perform seek operation, or seek operation called during an invalid state" | keep playing; drop the seek |
| `PLAYER_ERROR_INVALID_STATE` | "AVPlay API method was called during an invalid state" | resync from `getState()` |
| `PLAYER_ERROR_NOT_SUPPORTED_FILE` | "Multimedia file type not supported" | try another copy / format |
| `PLAYER_ERROR_NOT_SUPPORTED_FORMAT` | "Multimedia file format not supported" | try another copy / format |
| `PLAYER_ERROR_INVALID_URI` | "Input URI is in an invalid format" | no retry |
| `PLAYER_ERROR_CONNECTION_FAILED` | "Failed multiple attempts to connect to the specified content server" | retry with backoff; check network |
| `PLAYER_ERROR_GENEREIC` (sic) | "Failed to create the display window" | teardown, reopen; check rectangle |

`onerrormsg` (since 6.0) examples from the reference:

```
"{"error_code": "PLAYER_ERROR_CONNECTION_FAILED","url": "http://www.xxxxx.m3u8","DownloadSpeed": "10MB/s", "http_request_header": "xxxxxxxx","http_response_header": "xxxxxxxx", "connect_error": {"curl": -23}}"
" {"error_code": "PLAYER_ERROR_NOT_SUPPORTED_FORMAT","codec": "h264","demux": "mp4demux", "resolution": "19201080","fps": "30", "detail_info": "decoder error"}"
```

Log it in full (it may contain the stream URL: strip credentials before any upload).

`onevent(eventid, data)` types [doc API]:

| Event | Meaning |
| --- | --- |
| `PLAYER_MSG_NONE` | "Notifies that a multimedia component message was not recognized by the player" |
| `PLAYER_MSG_RESOLUTION_CHANGED` | "During adaptive streaming playback, notifies that the video resolution has changed" |
| `PLAYER_MSG_BITRATE_CHANGE` | Bandwidth-specific URL changed; "The current bandwidth value is also sent." |
| `PLAYER_SPARSE_TRACK_DETECT` | Smooth Streaming |
| `PLAYER_STREAMING_EVENT` | "Posts required streaming data" |
| `PLAYER_MSG_HTTP_ERROR_CODE` | "Describes the detailed HTTP network situation information" |
| `PLAYER_MSG_DRM_CHALLENGE_DATA` | DRM |
| `PLAYER_MSG_CUE_TAG_INFO` | HLS cue tags |

WebAPIException constants [doc WEBAPI]: NOT_SUPPORTED_ERR = 9, INVALID_STATE_ERR = 11,
INVALID_ACCESS_ERR = 15, TYPE_MISMATCH_ERR = 17, SECURITY_ERR = 18, QUOTA_EXCEEDED_ERR = 22,
INVALID_VALUES_ERR = 26, UNKNOWN_ERR = 9999. Callbacks: `SuccessCallback: void onsuccess();`,
`ErrorCallback: void onerror(WebAPIError error);` with `code`, `name`, `message`.

Practical rules:

- Wrap every synchronous call in try/catch and log `e.name` with the state.
- Put a timer on every async call (`prepareAsync`, `seekTo`, `restoreAsync`): reports exist of
  callbacks that never arrive [community FORUM-26050, MOONFIN].
- A slow start is not an error: "black screen" answers in the FAQ point at slow networks; show a
  loading state [doc FAQ-MM].
- "error responses are extremely brief" and there is "no possibility to inspect the size of the
  buffer" [community DOLBY]. Keep your own event log per session.

## 11. Differences between Tizen versions

| Tizen (year) | AVPlay-relevant differences | Tag |
| --- | --- | --- |
| 2.3 (2015) | HLS v3. No `GET_LIVE_DURATION`. WebKit engine without ES6. Subtitle file URI needs a different format. HTTPS cipher problems reported. 15TV_STANDARD2 has no multitasking. DTS Core / LBR. | [doc GEN, ENG, FAQ-SP, MEDIA-2015] [community SDF-SUB20, FORUM-5325] |
| 2.4 (2016) | `GET_LIVE_DURATION` added. `PLAYER_MSG_FRAGMENT_INFO` and `PROPERTY_HD_AUDIO` deprecated. HLS: no multiple audio / subtitles and no trick play yet. ID3 timed metadata in HLS. | [doc API, GEN, FAQ-SP] |
| 3.0 (2017) | HLS multiple audio and subtitles, fMP4, trick play with I-frame playlists. WebVTT out-of-band. DTS incl. HD variants. Audio track cannot be changed while paused; pause state sometimes not reported. | [doc GEN, MEDIA-2017] [community STREMIO] |
| 4.0 (2018) | DTS removed. `setVideoStillMode`, `setDisplayRotation`. `WIDEVINE` property deprecated. `is8KPanelSupported`. XviD / DivX no longer assumed. | [doc API, MEDIA-2018] [community JFWEB] |
| 5.0 (2019) | `SET_MODE_4K` deprecated for Retail TV, `FIXED_MAX_RESOLUTION` added. Byte buffer unit deprecated. Audio switch while paused is accepted but only applies once playing. | [doc API] [community STREMIO] |
| 5.5 (2020) | AV1 assumed available by jellyfin-web. HTML5 `audioTracks` starts working. | [community JFWEB] |
| 6.0 (2021) | `onerrormsg`. TypeMismatchError for bad enums in `setBufferingParam` / `setDisplayMethod`. Low-latency HLS tags. | [doc API, GEN] |
| 6.5 (2022) | `enableAudioStream` / `disableAudioStream` on TV. More than 32 streams per file accepted (below 6.5 not). | [doc API] [community JFWEB] |
| 7.0 (2023) | `IN_APP_MULTIVIEW`. First model year with OS upgrades. | [doc API, GEN] |
| 8.0 (2024) | HLS v10. HTML5 `audioTracks` reported broken again. HTML5 `playbackRate` with sound reported once. | [doc GEN] [community JFWEB, JF117] |
| 9.0 (2025) | `getSubState`. WMV, VC-1, WMA dropped. HTML5 `playbackRate` silent again. | [doc API, MEDIA-2025] [community JF402] |
| 10.0 (2026) | `getVideoSize`, `getCodecInfo`, `setSeamlessLooping`, `onresourceconflicted`. RealMedia dropped. | [doc API, MEDIA-2026] |

- Version detection used by the community: `navigator.userAgent.match(/Tizen (\d+\.\d+)/i)`
  [community STREMIO, JFWEB]. Prefer `typeof av.method === 'function'` plus try/catch.
- Multitasking model groups: all 2015 to 2017 groups (except 15TV_STANDARD2 per the FAQ); 2018
  only 18TV_PREMIUM; 2019 PREMIUM and STANDARD; 2020 PREMIUM, STANDARD, BASIC1; 2021
  21TV_PREMIUM1-3; 2022 22TV_PREMIUM1-3 and STANDARD1; 2023 and 2024 most groups
  [doc MULTI, FAQ-SP]. Other groups terminate the app when it is hidden [inference].
- Unresolved firmware reports: audio with black picture on a 2021 model with HLS
  [community FORUM-40226]; `prepareAsync` hanging on HLS with low-resolution renditions
  [community FORUM-26050].

## 12. HTML5 video or AVPlay

| Need | HTML5 `<video src>` | MSE (hls.js, mpegts.js) | AVPlay |
| --- | --- | --- | --- |
| MPEG-TS live over HTTP | jellyfin-web treats `ts` as playable on Tizen; endless stream **not confirmed** | transmux in JavaScript, FHD at most [doc MEDIA-*], CPU cost [inference] | container supported; endless stream **not confirmed** but the common community choice |
| HLS live | native, "The native players on these devices support seeking live streams" [community JFWEB] | works from 2017 models in Samsung's reference app [community SDF-VOD]; FHD at most | native engine, v7 / v10 [doc GEN] |
| MP4 progressive | yes | no | yes |
| MKV progressive | yes [community JFWEB] | no | yes [doc MEDIA-*] |
| AC3 / EAC3 | yes [community JFWEB] | **not confirmed** | yes [doc MEDIA-*] |
| DTS | 2015 to 2017 only | no | 2015 to 2017 only [doc MEDIA-*] |
| Several audio tracks | `audioTracks` works only on Tizen 5.5 to below 8 [community JFWEB] | per stream | `setSelectTrack('AUDIO')` [doc API] |
| Embedded text subtitles | **not confirmed**; jellyfin extracts them on the server | no | `onsubtitlechange` [doc API] |
| Own HTML subtitle drawing | yes | yes | yes |
| Speed with sound | rate accepted, audio muted on most firmware [community JF117] | **not confirmed**, one positive lead | no (section 6) |
| 4K HDR | yes, native path | no, FHD limit [doc MEDIA-*] | yes [doc UHD] |
| Hide and resume | element may need recreating [community RX1184] | same | `suspend` / `restore` [doc API] |
| Two pictures | fails [community FORUM-35315] | fails | Tizen 7.0+ only [doc API] |

Choice: AVPlay for everything. It is the only path with documented audio track switching,
embedded subtitle delivery and multitasking calls, and it is what the guide prescribes for
"features not supported in HTML5, such as adaptive streaming, additional subtitle formats, and
4K UHD video" [doc GUIDE]. Keep the adapter behind an interface so an HTML5 / MSE player can be
tried for speed control later.

## 13. Emulator and simulator

Neither replaces a TV for playback work. The TV Simulator "does not actually run the Samsung TV
platform. The simulator is a WebKit-based application that simulates Samsung TV APIs using a
JavaScript backend."; "Some streaming protocols, such as HLS — These are simulated using dummy
videos."; "Some API functions return dummy values"; "Always perform your final application
testing on the TV Emulator or a TV." [doc SIM]. The TV Emulator lists "UHD resolution" among
unsupported features [doc EMU]. Use them to check call order and state handling only; codec
support, layering, timing, memory and every item of section 14 need hardware.

## 14. First checks on a real TV, by risk

1. Live `.ts` over plain HTTP: does `open` -> `prepareAsync` -> `play` work at all; values of
   `getDuration`, `getCurrentTime`, `IS_LIVE`, `GET_LIVE_DURATION`; one hour of playback; which
   callback fires when the server closes the stream or the network drops.
2. Layering: picture visible with an opaque page and the object element; with and without the
   object; overlays above the picture; rectangle maths; small rectangle to full screen and back
   during playback without reopening.
3. Zapping: 100 cycles of `stop` / `close` / `open` / `prepareAsync` / `play`; time per zap;
   leaks; effect of `setVideoStillMode("true")`.
4. MKV with several audio tracks (AAC, AC3, EAC3, DTS): real `extra_info` strings; is DTS listed;
   `setSelectTrack('AUDIO')` in PLAYING: delay, glitch, need for a seek; behaviour while paused.
5. Embedded subtitles: SRT and ASS in MKV, mov_text in MP4: are they listed as TEXT; exact
   `onsubtitlechange` payload (argument count, markup, line breaks, duration); effect of
   `setSilentSubtitle`; does the TV draw anything itself.
6. Resume: IDLE `seekTo` plus `prepareAsync` on MP4 and MKV; accuracy; seeks near start and end;
   rapid repeated jumps.
7. Hide / show: Home key, another app, standby, for film and live; `suspend` / `restoreAsync`
   results, state values, and the killed-while-hidden case.
8. Speed: `setSpeed(2)` on MP4 and MKV (sound?), `setSpeed(1.5)` (exception, rounding?),
   `<video>.playbackRate = 1.5` on the same firmware.
9. 4K HEVC HDR10 MKV over HTTP: plays without `SET_MODE_4K`; HDR mode switches on and off; same
   file on an FHD-group model: which error.
10. Two pictures: `avplaystore` plus `IN_APP_MULTIVIEW` on a Tizen 7.0+ mid-range model; error
    and memory behaviour on older models.
11. HTTP: 302 redirects, `USER_AGENT` vs `USERAGENT` (check server logs), HTTPS on the oldest
    supported model.
12. Errors: wrong URL, unsupported codec, cable pulled: `onerror` names and `onerrormsg` text.

## 15. Points not confirmed by an official source

- Layering rules of the video plane and the role of the object element (2.2).
- Need for the `internet` privilege and the multitasking metadata key (2.1).
- Everything about endless MPEG-TS over HTTP: duration, time base, stall and drop signalling (8).
- Redirect handling, default user agent, custom request headers, `USER_AGENT` spelling (4.7, 8).
- Fractional `setSpeed`, audio at 2x, HTML5 / MSE speed with sound per firmware (6).
- Embedded SRT / ASS / mov_text support, text markup, attribute contents, argument count of
  `onsubtitlechange`, exact `setSilentSubtitle` semantics, the "Caption" setting (4.5, 5.6, 5.7).
- SRT through `setExternalSubtitlePath` and its encoding (5.8).
- Audio switch glitches and whether a seek is needed (4.4, 5.5).
- State after `suspend()`, behaviour after `restore(..., false)`, correct live parameters (5.10).
- `SET_MODE_4K` for progressive files; HDR signalling; Dolby Vision; DTS-only files (7).
- Number of simultaneous decoders per model; `IN_APP_MULTIVIEW` on mid-range sets (9).
- Callbacks of an IDLE `seekTo`; interval of `oncurrentplaytime`; `IS_LIVE` and `getVersion`
  formats; fourCC strings (4, 5).
- All "suggested reaction" entries in section 10 and all recipes' defensive parts.

## 16. Sources

Official Samsung pages, fetched 2026-12-17. Base: `https://developer.samsung.com/smarttv/develop/`

| Key | URL |
| --- | --- |
| API | https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html |
| STORE | https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplaystore-api.html |
| WEBAPI | https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/webapi-api.html |
| AVINFO | https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avinfo-api.html |
| PRODINFO | https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/productinfo-api.html |
| GUIDE | https://developer.samsung.com/smarttv/develop/guides/multimedia/media-playback/using-avplay.html |
| VIDEO | https://developer.samsung.com/smarttv/develop/guides/multimedia/media-playback/using-video-elements.html |
| SUBS | https://developer.samsung.com/smarttv/develop/guides/multimedia/subtitles.html |
| UHD | https://developer.samsung.com/smarttv/develop/guides/multimedia/4k-8k-uhd-video.html |
| ABR | https://developer.samsung.com/smarttv/develop/guides/multimedia/adaptive-streaming.html |
| SEAM | https://developer.samsung.com/smarttv/develop/guides/multimedia/seamless-video-playback.html?device=signage |
| MULTI | https://developer.samsung.com/smarttv/develop/guides/fundamentals/multitasking.html |
| RES | https://developer.samsung.com/smarttv/develop/guides/fundamentals/managing-screen-resolution.html |
| DL | https://developer.samsung.com/smarttv/develop/guides/data-handling/downloading-data.html |
| FILE | https://developer.samsung.com/smarttv/develop/guides/data-handling/managing-file-operations.html |
| FAQ-MM | https://developer.samsung.com/smarttv/develop/faq/multimedia.html |
| FAQ-ST | https://developer.samsung.com/smarttv/develop/faq/multimedia-streaming.html |
| FAQ-SP | https://developer.samsung.com/smarttv/develop/faq/specifications-and-feature-support.html |
| FAQ-OT | https://developer.samsung.com/smarttv/develop/faq/other-features.html |
| FAQ-TE | https://developer.samsung.com/smarttv/develop/faq/application-testing.html |
| GEN | https://developer.samsung.com/smarttv/develop/specifications/general-specifications.html |
| ENG | https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html |
| MEDIA-yyyy | https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2026-tv-video-specifications.html (same pattern for 2015 to 2025) |
| HW | https://developer.samsung.com/smarttv/develop/ai-tv-platform-standards/hw-resource-management.html |
| CHECK | https://developer.samsung.com/smarttv/develop/development-checklist/video.html |
| EMU | https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-emulator/emulator-limitations.html |
| SIM | https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-simulator.html |
| NET | https://developer.samsung.com/smarttv/develop/tizen-net-tv/guides/multimedia.html |

Community sources (code read at the commit shown, issues read 2026-12-17):

| Key | URL | What |
| --- | --- | --- |
| STREMIO | https://github.com/Stremio/stremio-video (`src/TizenVideo/TizenVideo.js`, 4092c8d) | production AVPlay adapter |
| TOAST | https://github.com/Samsung/cordova-plugin-toast (`src/sectv-tizen/mediaProxy.js`, 89236a6) | Samsung's own wrapper, 2020 |
| MOONFIN | https://github.com/Moonfin-Client/Smart-TV (`src/platform/tizen/video.js`, ca4c194) | AVPlay adapter with seek queue and restore timeouts |
| SDF-MT | https://github.com/SamsungDForum/PlayerAVPlayMultitasking (f772cad) | Samsung sample, 2016 |
| SDF-PLAYER16 | https://github.com/SamsungDForum/PlayerAVPlay (2284004) | Samsung sample, 2016 |
| SDF-AV | https://github.com/SamsungDForum/SampleWebApps-PlayerAvplay (41c7128) | Samsung sample, 2020 |
| SDF-STORE | https://github.com/SamsungDForum/SampleWebApps-PlayerAvplayStore (44098b7) | Samsung sample, 2020 |
| SDF-SUB18 | https://github.com/SamsungDForum/PlayerAVPlaySubtitle (d99b20b) | Samsung sample, 2018 |
| SDF-SUB20 | https://github.com/SamsungDForum/SampleWebApps-PlayerAvplayWithSubtitles (0f61aa9) | Samsung sample, 2020 |
| SDF-VOD | https://github.com/SamsungDForum/tizen-tv-vod-ref-app (3ac166c) | Samsung MSE reference app, 2025 |
| JFWEB | https://github.com/jellyfin/jellyfin-web (`src/scripts/browserDeviceProfile.js`, `src/components/htmlMediaHelper.js`, master) | Tizen device profile for HTML5 video |
| JFTIZEN | https://github.com/jellyfin/jellyfin-tizen (`config.xml`, 31408c1) | packaging example |
| JF117 | https://github.com/jellyfin/jellyfin-tizen/issues/117 | no sound after speed increase |
| JF148 | https://github.com/jellyfin/jellyfin-tizen/issues/148#issuecomment-1295773339 | AVPlay speed attempt |
| JF402 | https://github.com/jellyfin/jellyfin-tizen/issues/402 | Tizen 9: audio only at 1x |
| RX1184 | https://github.com/canalplus/rx-player/issues/1184 | video element dead after hide, 2018 to 2020 models |
| DOLBY | https://optiview.dolby.com/resources/blog/playback/going-big-screen-exhaustive-list-of-samsung-tizens-avplay-limitations/ and https://optiview.dolby.com/resources/blog/playback/how-to-use-samsung-tizens-avplay/ | vendor view of AVPlay limits per year |
| KH | https://samsungtizenos.com/knowledge-hub/multiple-video-players-avplay-tizen-10637 | unreliable, see section 9 |

Samsung developer forum threads. The forum URLs returned 404 on 2026-12-17; the ones marked
"read" were read from web.archive.org snapshots.

| Key | URL | Status |
| --- | --- | --- |
| FORUM-1239 | https://forum.developer.samsung.com/t/live-hls-rewind-not-working-avplay-api/1239 | read |
| FORUM-5325 | https://forum.developer.samsung.com/t/unable-to-play-video-url-in-samsung-tizen-tv-2015-and-2016-model/5325 | read |
| FORUM-25658 | https://forum.developer.samsung.com/t/can-we-play-2-or-more-videos-in-tizen-avplay-api/25658 | read |
| FORUM-26050 | https://forum.developer.samsung.com/t/some-hls-livestreams-not-prepared-by-webapis-avplay-prepareasync/26050 | read |
| FORUM-30108 | https://forum.developer.samsung.com/t/avplay-player-cant-play-mp4-player-error-connection-failed/30108 | read |
| FORUM-35315 | https://forum.developer.samsung.com/t/issue-with-playing-multiple-video-in-browser-on-tizen-7-0/35315 | read |
| FORUM-40226 | https://forum.developer.samsung.com/t/subject-avplay-black-screen-audio-only-on-un50au7700gxzd-fw-2220-9/40226 | read |
| FORUM-40399 | https://forum.developer.samsung.com/t/av-player-playing-only-audio-no-video-for-mp4-files/40399 | read |
| FORUM-4745 | https://forum.developer.samsung.com/t/samsung-tizen-tv-avplay-is-not-playing-video-when-video-link-is-redirecting/4745 | not read (title and search excerpt only) |
| FORUM-14665 | https://forum.developer.samsung.com/t/video-temporarily-freezes-after-switching-audio-track/14665 | not read (title only) |

Leads that were found but not reviewed (worth reading before writing the adapter):

- Forum threads: `.../t/subtitles-issue-on-tizen-5-5-version/14463`,
  `.../t/avplay-gettotaltrackinfo-doesnt-work-properly-on-samsung-umu6102/5811`,
  `.../t/hls-stream-with-https-not-working-on-samsung-2015/6589`,
  `.../t/how-to-play-4k-video-without-avplay/23505`.
- Open-source Tizen players that use AVPlay for live TS and films; their adapters were cloned
  but not read: https://github.com/shayanline/OpenIPTV (`src/services/player.ts`,
  `src/services/playbackRecovery.ts`), https://github.com/Knikt/APL-TV (`app/js/player.js`),
  https://github.com/Kepler75/StremioK (`js/player-core.js`, `js/player-subs.js`),
  https://github.com/muratcode/iptv-player-tizen (`player/controller.js`, README),
  https://github.com/PatrickSt1991/tizen-jellyfin-avplay (`extras/avplayVideoPlayer.js`),
  https://github.com/jeancarlos/aerial-tizen (HEVC 4K through AVPlay).
- The rest of Moonfin's player (`src/pages/Player/Player.jsx`, `src/services/playback.js`) for
  its resume and track-switch handling.
- Old threads of developer.tizen.org now redirect to samsungtizenos.com, where they appear as
  regenerated articles; treat those as unreliable (section 9).
