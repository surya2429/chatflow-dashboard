// BotPauseSettings.jsx — Settings > Bot Pause & Takeover: what the bot does on a WhatsApp number the business also uses
// on the Business app (Coexistence). The rules themselves are in backend/src/whatsapp/botPause.ts.
// shortcut: saved in this browser, because the bot config API is public and the exclude list holds phone numbers;
// move to a signed-in server store when the server starts applying these.
import { useState } from 'react'
import clsx from 'clsx'
import { DEFAULT_SETTINGS, MAX_EXCLUDED, NOT_UNDERSTOOD_LIMIT, normalizeSettings } from '../../../backend/src/whatsapp/botPause'
import { Collapsible, Switch } from './LeadNotificationSettings'
import { NativeSelect } from '../Select'
import { useApp } from '../../context/AppContext'

const storageKey = (botId) => `wa_bot_pause:${botId}`
function load(botId) {
  try { return normalizeSettings(JSON.parse(localStorage.getItem(storageKey(botId)))) } catch { return DEFAULT_SETTINGS }
}

const DURATIONS = [[15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [240, '4 hours'], [1440, '24 hours']]
const splitList = (text) => text.split(/[\n,;]/).map((x) => x.trim()).filter(Boolean)

function Row({ on, onChange, title, hint, children }) {
  return (
    <div className="py-2.5 first:pt-0 last:pb-0">
      <div className="flex items-start gap-2.5">
        <Switch on={on} onChange={onChange} label={title}/>
        <div className="min-w-0">
          <p className="text-[12px] font-semibold text-slate-700 leading-tight">{title}</p>
          {hint && <p className="text-[10.5px] text-slate-400 leading-snug mt-0.5">{hint}</p>}
        </div>
      </div>
      {on && children && <div className="mt-2 pl-[44px]">{children}</div>}
    </div>
  )
}

/* A box that is checked and saved when you leave it, so typing is never interrupted. */
function Box({ label, value, onCommit, rows, suffix, type = 'text', className }) {
  // remounted after each save, so the box shows what was really kept
  const [rev, setRev] = useState(0)
  const key = `${rev}:${value}`
  const props = {
    defaultValue: value, 'aria-label': label, className: clsx('input', className),
    onBlur: (e) => { onCommit(e.target.value); setRev((r) => r + 1) },
  }
  return (
    <label className="block">
      <span className="block text-[10.5px] font-semibold text-slate-500 mb-1">{label}</span>
      <span className="flex items-center gap-2">
        {rows ? <textarea key={key} rows={rows} {...props} style={{ height: 'auto' }}/> : <input key={key} type={type} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} {...props}/>}
        {suffix && <span className="text-[11px] text-slate-500 flex-shrink-0">{suffix}</span>}
      </span>
    </label>
  )
}

function Panel({ botId }) {
  const [s, setS] = useState(() => load(botId))
  const [open, setOpen] = useState('pause')
  const [custom, setCustom] = useState(() => s.pauseMinutes !== null && !DURATIONS.some(([m]) => m === s.pauseMinutes))
  const [dropped, setDropped] = useState(0)

  const save = (change) => {
    const next = normalizeSettings({ ...s, ...change })
    setS(next)
    try { localStorage.setItem(storageKey(botId), JSON.stringify(next)) } catch { /* private mode: it just won't persist */ }
    return next
  }
  const flag = (group, key) => ({ on: s[group][key], onChange: (v) => save({ [group]: { ...s[group], [key]: v } }) })
  const plain = (key) => ({ on: s[key], onChange: (v) => save({ [key]: v }) })
  const number = (label, key, suffix) => <Box type="number" label={label} value={s[key]} suffix={suffix} className="!w-24" onCommit={(v) => save({ [key]: v })}/>

  const card = (id, title, summary, children) => (
    <Collapsible open={open === id} onToggle={() => setOpen((o) => (o === id ? '' : id))}
      header={<span className="flex-1 min-w-0">
        <span className="block text-[12.5px] font-semibold text-slate-800">{title}</span>
        <span className="block text-[10.5px] text-slate-400 truncate">{summary}</span>
      </span>}>
      <div className="divide-y divide-surface-border">{children}</div>
    </Collapsible>
  )
  const count = (group) => `${Object.values(s[group]).filter(Boolean).length} of ${Object.keys(s[group]).length} on`
  const duration = s.pauseMinutes === null ? 'never' : custom ? 'custom' : String(s.pauseMinutes)
  const durationText = s.pauseMinutes === null ? 'Until someone resumes it' : DURATIONS.find(([m]) => m === s.pauseMinutes)?.[1] || `${s.pauseMinutes} minutes`

  return (
    <div className="max-w-[720px] space-y-2.5">
      <div>
        <h2 className="text-[14px] font-bold text-slate-900">Bot pause & takeover</h2>
        <p className="text-[11px] text-slate-500 mt-0.5">Decide when the bot steps back so your team can talk, and when it returns. A pause applies to one customer’s chat only. Changes save automatically.</p>
      </div>
      <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-700 leading-relaxed">
        No chat is paused yet. This starts once your number is connected through WhatsApp Coexistence. For now your choices are saved in this browser.
      </p>
      <div className="rounded-xl border border-surface-border px-3.5 py-2.5">
        <Row {...plain('botOff')} title="Turn the bot off for this number" hint="No automatic replies to anyone. Order updates, OTPs and broadcasts still send."/>
      </div>

      {card('pause', 'When does the bot pause?', count('pauseOn'), <>
        <Row {...flag('pauseOn', 'phoneReply')} title="I reply from the WhatsApp Business app" hint="Also from a linked device. Only a sent message counts: reading or typing cannot be detected."/>
        <Row {...flag('pauseOn', 'dashboardReply')} title="A teammate replies or takes over in the inbox"/>
        <Row {...flag('pauseOn', 'businessStarts')} title="I message a customer first" hint="The bot stays out when they answer. The pause time starts from their answer."/>
        <Row {...flag('pauseOn', 'asksForPerson')} title="The customer asks for a person">
          <Box label="Words that count (separate with commas)" value={s.personWords.join(', ')} onCommit={(v) => save({ personWords: splitList(v) })}/>
        </Row>
        <Row {...flag('pauseOn', 'media')} title="The customer sends a voice note, photo or file"/>
        <Row {...flag('pauseOn', 'notUnderstood')} title={`The bot does not understand ${NOT_UNDERSTOOD_LIMIT} times in a row`}/>
        <Row {...flag('pauseOn', 'reaction')} title="I only react from my phone (👍)"/>
      </>)}

      {card('time', 'How long does it stay paused?', durationText, <>
        <div className="pb-2.5 space-y-2">
          <div className="w-full sm:w-64">
            <NativeSelect sm aria-label="Pause length" value={duration}
              onChange={(e) => {
                const v = e.target.value
                setCustom(v === 'custom')
                if (v === 'never') save({ pauseMinutes: null })
                else if (v !== 'custom') save({ pauseMinutes: Number(v) })
                else if (s.pauseMinutes === null) save({ pauseMinutes: 60 })
              }}>
              {DURATIONS.map(([m, l]) => <option key={m} value={String(m)}>{l}</option>)}
              <option value="custom">Custom</option>
              <option value="never">Until I resume it</option>
            </NativeSelect>
          </div>
          {duration === 'custom' && number('Custom length', 'pauseMinutes', 'minutes (up to 7 days)')}
        </div>
        <Row {...plain('restartOnTeamReply')} title="Each new reply from my team restarts the timer"/>
        <Row {...plain('restartOnCustomerMessage')} title="A new customer message also restarts the timer" hint="With this on, a customer who keeps writing keeps the bot paused."/>
      </>)}

      {card('resume', 'What brings the bot back?', count('resumeOn'), <>
        <Row {...flag('resumeOn', 'timerEnds')} title="The pause time ends"/>
        <Row {...flag('resumeOn', 'resolved')} title="The chat is marked resolved"/>
        <Row {...flag('resumeOn', 'customerWord')} title="The customer types a word" hint="The whole message must be the word. Greetings like “hi” are ignored.">
          <Box label="Words (separate with commas)" value={s.resumeWords.join(', ')} onCommit={(v) => save({ resumeWords: splitList(v) })}/>
        </Row>
        <Row {...flag('resumeOn', 'phoneKeyword')} title="I send a keyword from my phone" hint="The customer sees this message too.">
          <Box label="Keyword" value={s.phoneKeyword} className="!w-40" onCommit={(v) => save({ phoneKeyword: v })}/>
        </Row>
        <Row {...flag('resumeOn', 'teamSilent')} title="My team has not answered a waiting customer">
          {number('Bring the bot back after', 'teamSilentMinutes', 'minutes')}
        </Row>
        <div className="py-2.5">
          <span className="block text-[10.5px] font-semibold text-slate-500 mb-1">When it comes back</span>
          <div className="w-full sm:w-96">
            <NativeSelect sm aria-label="When it comes back" value={s.onResume} onChange={(e) => save({ onResume: e.target.value })}>
              <option value="main_menu">Wait for the customer, then show the main menu</option>
              <option value="continue">Continue from the step where it stopped</option>
            </NativeSelect>
          </div>
        </div>
        <Row on={s.resumeMessage.on} onChange={(on) => save({ resumeMessage: { ...s.resumeMessage, on } })} title="Tell the customer the assistant is back">
          <Box label="Message" rows={2} value={s.resumeMessage.text} onCommit={(text) => save({ resumeMessage: { ...s.resumeMessage, text } })}/>
        </Row>
      </>)}

      {card('who', 'Which chats does the bot answer?', 'Business hours, exclude list, reply delay', <>
        <Row {...plain('onlyOutsideHours')} title="Only outside business hours" hint="Your team answers during the day. Needs saved business hours, which is not available yet."/>
        <Row {...plain('firstMessageOnly')} title="Only a customer’s first message" hint="After that it waits for your team, until the chat is resolved."/>
        <Row {...plain('excludeOn')} title="Never reply to numbers on my exclude list" hint="Staff, vendors, family.">
          <Box label={`One number per line, with country code (up to ${MAX_EXCLUDED}). ${s.excluded.length} added.`} rows={4} value={s.excluded.join('\n')}
            onCommit={(v) => { const list = splitList(v); const next = save({ excluded: list }); setDropped(list.length - next.excluded.length) }}/>
          {dropped > 0 && <p role="alert" className="mt-1 text-[10.5px] text-amber-600">{dropped} {dropped === 1 ? 'entry was' : 'entries were'} left out: repeated, or not a phone number.</p>}
        </Row>
        <Row {...plain('skipPhoneContacts')} title="Never reply to people saved in my phone contacts" hint="Needs contact sync, which is not available yet."/>
        <Row on={s.replyDelaySeconds > 0} onChange={(on) => save({ replyDelaySeconds: on ? 10 : 0 })} title="Wait before replying, so I can answer first">
          {number('Wait', 'replyDelaySeconds', 'seconds (5 to 60)')}
        </Row>
      </>)}

      {card('other', 'Other automatic messages while paused', `${Object.values(s.hold).filter(Boolean).length} held`, <>
        <p className="pb-2.5 text-[10.5px] text-slate-500">Switched on means the message is held while that chat is paused. Order updates and OTPs always send, and STOP is always honoured.</p>
        <Row {...flag('hold', 'follow_up')} title="Hold follow-up messages"/>
        <Row {...flag('hold', 'away')} title="Hold the away message"/>
        <Row {...flag('hold', 'keyword_reply')} title="Hold keyword auto-replies"/>
        <Row {...flag('hold', 'campaign_ack')} title="Hold the campaign reply acknowledgement"/>
        <Row {...flag('hold', 'broadcast')} title="Hold broadcast campaigns" hint="Off: broadcasts still reach paused chats."/>
      </>)}

      {card('alerts', 'Alerts', [s.alerts.onPause && 'when paused', s.alerts.onWaiting && 'when a customer waits'].filter(Boolean).join(', ') || 'Off', <>
        <Row {...flag('alerts', 'onPause')} title="Tell me when the bot pauses"/>
        <Row {...flag('alerts', 'onWaiting')} title="Tell me when a paused customer is waiting">
          <Box type="number" label="After" className="!w-24" suffix="minutes" value={s.alerts.waitingMinutes} onCommit={(waitingMinutes) => save({ alerts: { ...s.alerts, waitingMinutes } })}/>
        </Row>
      </>)}
    </div>
  )
}

export default function BotPauseSettings() {
  const { activeBot } = useApp()
  const botId = activeBot?.id || 'default'
  return <Panel key={botId} botId={botId}/> // each bot has its own settings
}
