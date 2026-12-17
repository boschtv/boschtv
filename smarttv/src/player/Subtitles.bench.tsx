/**
 * Benches of the subtitles over a picture: #bench/subtitles?case=bottom|top|italic|two|online|both
 * (`offset` in ms and `scale` for `online`). A fake engine holds the cues; the picture is a bright
 * gradient, the hardest thing for white letters to stay readable on.
 */
import { SubCue, SubtitleCues } from '../core/SubtitleCues'
import { MutableStateFlow, SharedFlow } from '../kit/flow'
import type { Benches } from '../workbench'
import type { Cue, Engine } from './engine/Engine'
import { OnlineSubs, Subtitles } from './Subtitles'

const CASES: Record<string, Cue[]> = {
  bottom: [{ text: 'A line at the bottom, like most of them', top: false }],
  top: [{ text: 'A sign, placed at the top', top: true }],
  italic: [{ text: '<i>Said over the phone,</i> <b>shouted</b> and <u>underlined</u>', top: false }],
  two: [{ text: 'First of two lines\nand the second line of the same cue', top: false }],
  both: [{ text: 'At the top', top: true }, { text: 'At the bottom', top: false }],
}

export const benches: Benches = {
  subtitles: (params) => {
    const which = params.get('case') ?? 'bottom'
    const position = { ms: Number(params.get('position') ?? 10_000) }
    const cues = new MutableStateFlow<Cue[]>(CASES[which] ?? [])
    const engine = { cues, renderedFirstFrame: new SharedFlow<void>(), get currentPosition() { return position.ms } } as unknown as Engine
    const online =
      which === 'online'
        ? new OnlineSubs(new SubtitleCues([new SubCue(9_000, 11_000, 'Line A'), new SubCue(12_000, 14_000, '<i>Line B</i> from the file')]), Number(params.get('scale') ?? 1), 'nl', 'bench')
        : null
    return (
      <div data-testid="picture" style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', background: 'linear-gradient(135deg, #f5f1e0, #b8d8ff 50%, #ffffff)' }}>
        <Subtitles player={engine} online={online} offsetMs={Number(params.get('offset') ?? 0)} />
      </div>
    )
  },
}
