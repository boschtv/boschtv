/**
 * Benches of the subtitles over a picture: #bench/subtitles?case=bottom|top|italic|two|online|both
 * (`offset` in ms and `scale` for `online`). A fake engine holds the cues; the picture is a bright
 * gradient, the hardest thing for white letters to stay readable on.
 *
 * The demo provider's "Subtitle test" film, line by line: `case=l1` ... `case=l7` (`lang=nl` for the
 * Dutch track) shows the same seven lines its subtitle tracks have, over the film's own test pattern at
 * the moment the line is on screen (`picture=gradient` for the gradient instead). In Chrome a page cannot
 * read the subtitle tracks inside the film file, so this is how they are compared with the Android app.
 */
import { SubCue, SubtitleCues } from '../core/SubtitleCues'
import { MutableStateFlow, SharedFlow } from '../kit/flow'
import type { Benches } from '../workbench'
import type { Cue, Engine } from './engine/Engine'
import { assTop } from './engine/Cues'
import { OnlineSubs, Subtitles } from './Subtitles'

const CASES: Record<string, Cue[]> = {
  bottom: [{ text: 'A line at the bottom, like most of them', top: false }],
  top: [{ text: 'A sign, placed at the top', top: true }],
  italic: [{ text: '<i>Said over the phone,</i> <b>shouted</b> and <u>underlined</u>', top: false }],
  two: [{ text: 'First of two lines\nand the second line of the same cue', top: false }],
  both: [{ text: 'At the top', top: true }, { text: 'At the bottom', top: false }],
}

/** The seven lines of the test film (scratchpad media/en.srt and nl.srt), and the second each starts at. */
export const FILM: Record<string, string[]> = {
  en: [
    'A plain line of subtitles',
    'The first line of two\nand the second line below it',
    'This is one long line of subtitles that the player has to break by itself because it does not fit on a single line of the screen at this size',
    '<i>Italic words</i>, <b>bold words</b> and <u>underlined words</u>',
    '<font color="#ffff00">Yellow words</font> and white words',
    '{\\an8}A line at the top of the picture',
    '- Who is there?\n- Nobody.',
  ],
  nl: [
    'Een gewone regel ondertitels',
    'De eerste regel van twee\nen de tweede regel eronder',
    'Dit is een lange regel ondertitels die de speler zelf moet afbreken omdat hij bij deze grootte niet op een enkele regel van het scherm past',
    '<i>Schuine woorden</i>, <b>vette woorden</b> en <u>onderstreepte woorden</u>',
    '<font color="#ffff00">Gele woorden</font> en witte woorden',
    '{\\an8}Een regel bovenaan in beeld',
    '- Wie is daar?\n- Niemand.',
  ],
}
export const STARTS = [2, 10, 18, 26, 34, 42, 50]
const FILM_URL = 'http://127.0.0.1:8189/testmedia/subtitle-test.mkv'

export const benches: Benches = {
  subtitles: (params) => {
    const which = params.get('case') ?? 'bottom'
    const position = { ms: Number(params.get('position') ?? 10_000) }
    const film = /^l([1-7])$/.exec(which)
    let cues: Cue[] = CASES[which] ?? []
    let at = 0
    if (film) {
      const n = Number(film[1]) - 1
      const text = (FILM[params.get('lang') ?? 'en'] ?? FILM.en)[n]
      cues = [{ text, top: assTop(text) }]
      at = STARTS[n] + 3
    }
    const flow = new MutableStateFlow<Cue[]>(cues)
    const engine = { cues: flow, renderedFirstFrame: new SharedFlow<void>(), get currentPosition() { return position.ms } } as unknown as Engine
    const online =
      which === 'online'
        ? new OnlineSubs(new SubtitleCues([new SubCue(9_000, 11_000, 'Line A'), new SubCue(12_000, 14_000, '<i>Line B</i> from the file')]), Number(params.get('scale') ?? 1), 'nl', 'bench')
        : null
    const pattern = film !== null && params.get('picture') !== 'gradient'
    return (
      <div data-testid="picture" style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', background: pattern ? '#000' : 'linear-gradient(135deg, #f5f1e0, #b8d8ff 50%, #ffffff)' }}>
        {pattern && (
          <video
            src={FILM_URL}
            muted
            preload="auto"
            style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' }}
            onLoadedMetadata={(e) => { e.currentTarget.currentTime = Number(params.get('t') ?? at) }}
          />
        )}
        <Subtitles player={engine} online={online} offsetMs={Number(params.get('offset') ?? 0)} />
      </div>
    )
  },
}
