# The provider the tests log in to

`serve.py` is the repository's demo provider (`tools/demo-provider`, see its README for the channels and
films) plus one generated film, "Subtitle test", with an English and a Dutch subtitle track. Every test in
`e2e/` and every page of the workbench (`#bench/...`) logs in to it at `http://127.0.0.1:8189`.

    python3 tools/provider/serve.py        # port 8189

`npm run e2e` starts it by itself when nothing answers on that port. It needs Python 3 and ffmpeg with
libx264. The first start makes the demo provider's test videos (about 190 MB in
`tools/demo-provider/.cache/`) and the subtitle film (`tools/provider/.cache/`); both folders are ignored
by git and can be deleted at any time.

To put the Android app next to the web app, log the Android emulator in to the same provider:
server `http://10.0.2.2:8189`, any user, any password.

The subtitle film shows, every minute: a plain line, two lines, one long line, italic, bold and underlined
words, yellow words, a line at the top, and two speakers (`en.srt`, `nl.srt`). `#bench/subtitles?case=l1`
to `l7` shows each of them over the same frame.
