import { useFlow } from '../kit/hooks'
import { haptic } from '../platform/phone'
import { useContainer } from '../ui/Components'
import { openNotice } from '../ui/Alerts'
import { noticeTime, useNotifications, type SwitchedOn } from '../ui/Notifications'
import { t } from '../ui/Texts'
import { PageBar, Scroller, SheetLine, Empty } from './parts'
import css from './Notifications.module.css'

/** The alerts and reminders that are on, each with its switch, and what came in over the last days: the TV's panel (ui/Notifications.tsx) as a page. */
export function NotificationsPage(): JSX.Element {
  const c = useContainer()
  const { ready, alerts, reminders, came } = useNotifications()
  const any = useFlow(c.notices.list).length > 0
  const line = (it: SwitchedOn, icon: 'Notifications' | 'Bedtime') => (
    <SheetLine
      key={it.key}
      icon={icon}
      label={it.text}
      detail={it.detail}
      on={it.on}
      onTap={() => {
        haptic('tick')
        it.toggle()
      }}
      testId="switched-on"
    />
  )
  const none = alerts.length === 0 && reminders.length === 0
  return (
    <Scroller>
      <PageBar title={t('notifications')} />
      <div className={css.page} data-testid="notifications">
        {ready && none && came.length === 0 ? <Empty icon="Notifications" text={t('notifications_phone_none')} /> : null}
        {none ? null : (
          <>
            <h2 className={css.title}>{t('notifications_on')}</h2>
            <div className={css.panel}>
              {alerts.map((it) => line(it, 'Notifications'))}
              {reminders.map((it) => line(it, 'Bedtime'))}
            </div>
          </>
        )}
        {came.length > 0 ? (
          <>
            <div className={css.head}>
              <h2 className={css.title}>{t('notifications_recent')}</h2>
              {any ? <button className={css.clear} onClick={() => void c.notices.clear()}>{t('notifications_clear')}</button> : null}
            </div>
            <div className={css.panel}>
              {came.map(({ notice: n, channel }, i) => (
                // A goal or card: a tap plays it again; anything else goes to its channel.
                <SheetLine
                  key={n.at + '/' + i}
                  icon={n.moment !== null ? 'Replay' : 'LiveTv'}
                  label={n.title}
                  detail={[n.line, noticeTime(n.at)].filter((x) => x.trim() !== '').join(' · ')}
                  on={channel === null ? false : null}
                  onTap={() => channel !== null && openNotice(n.event, n.moment, channel)}
                  testId="notice"
                />
              ))}
            </div>
          </>
        ) : null}
      </div>
    </Scroller>
  )
}
