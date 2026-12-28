import { useState } from 'react'
import type { HouseholdSetup } from '../../data/household/Setup'
import { useLifecycleEventEffect } from '../../kit/activity'
import { useBackHandler } from '../../kit/focus/back'
import { useFocusRequester } from '../../kit/focus/react'
import { useFlow, useLaunched } from '../../kit/hooks'
import { Pill } from '../Components'
import { Field } from '../Login'
import { setupPage } from './setupPage'
import css from './Household.module.css'

/** The question at login and in Settings, for the remote. [heading]: the text style of the title. */
export function SetupSteps(p: { setup: HouseholdSetup; heading: string; window?: boolean }): JSX.Element | null {
  const view = useFlow(p.setup.view)
  const page = setupPage(view, p.setup)
  const first = useFocusRequester()
  const go = useFocusRequester()
  const [typed, setTyped] = useState('')
  const asks = view.at === 'recovery'
  // The remote starts on the expected answer of every step, and of every person that is asked about.
  const step = view.at === 'who' ? 'who ' + view.who.id : view.at
  useLaunched(async (s) => {
    await s.delay(100)
    first.requestFocus()
  }, [step])
  // Back from another app: nothing else on screen can take the remote.
  useLifecycleEventEffect('ON_RESUME', () => {
    if (p.window) first.requestFocus()
  })
  // Back from the code goes back to the question.
  useBackHandler(asks, () => p.setup.again())
  if (page === null) return null
  const send = () => {
    if (typed.trim() !== '') p.setup.enter(typed)
  }
  return (
    <div className={css.steps}>
      <span className={p.heading + ' lines ' + css.text}>{page.title}</span>
      {page.text ? <span className={'text-bodyMedium lines ' + css.soft}>{page.text}</span> : null}
      {page.code ? <span className={'text-displayMedium ' + css.code}>{page.code}</span> : null}
      {page.ask ? (
        <>
          <Field value={typed} onChange={setTyped} hint={page.title} width={480} last onDone={send} focus={{ requester: first, down: go }} />
          {page.ask.problem !== null ? <span className={'text-bodyMedium lines ' + css.accentSoft}>{page.ask.problem}</span> : null}
        </>
      ) : null}
      {page.choices.length > 0 ? (
        <div className={page.stacked ? css.stacked : css.choices}>
          {page.choices.map((it, i) => (
            <Pill
              key={i + it.text}
              text={it.text}
              onClick={page.ask && i === 0 ? send : it.run}
              selected
              primary={i === 0}
              {...(i === 0 ? { focus: { requester: page.ask ? go : first } } : {})}
              height={40}
            />
          ))}
        </div>
      ) : null}
      {page.note ? <span className={'text-bodyMedium lines ' + css.muted}>{page.note}</span> : null}
    </div>
  )
}
