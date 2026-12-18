/**
 * Where an engine draws its picture: Media3's PlayerView without controls. The screen gives it a place
 * and size with [className] or [style] (full screen, or the small preview under a page); everything the
 * page draws after it lies on top. The box itself is black, so the space around a fitted picture is too.
 */
import { useEffect, useRef, type CSSProperties } from 'react'
import type { Engine, PictureMode } from './Engine'
import css from './VideoSurface.module.css'

export function VideoSurface(props: { engine: Engine; mode?: PictureMode; className?: string; style?: CSSProperties; testId?: string }): JSX.Element {
  const { engine, mode = 'fit' } = props
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    engine.setDisplay(ref.current)
    const resized = () => engine.relayout()
    window.addEventListener('resize', resized)
    return () => {
      window.removeEventListener('resize', resized)
      engine.setDisplay(null)
    }
  }, [engine])
  useEffect(() => {
    engine.setPictureSize(mode)
  }, [engine, mode])
  // The box may have moved or changed size with this render (preview to full screen and back).
  useEffect(() => {
    engine.relayout()
  })
  return <div ref={ref} className={css.surface + (props.className ? ' ' + props.className : '')} style={props.style} data-testid={props.testId} />
}
