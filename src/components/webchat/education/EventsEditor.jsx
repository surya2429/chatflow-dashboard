/* The editor for Events & Notifications: two lists (events, notifications), the selected item's form, and a preview. */
import { useState } from 'react'
import clsx from 'clsx'
import { Bell, CalendarDays } from 'lucide-react'
import { DOCUMENT_ACCEPT, MAX_IMAGE_MB, checkDocument, checkFile, uploadDocument } from '../../../lib/mediaApi'
import { formatDate, ymd } from './common.js'
import { eventProblems, newEvent, newNotice, noticeProblems, sampleContent } from './events.js'
import EventsAnswer from './EventsAnswer'
import { ActionPicker, EmptyList, Field, FileLink, ItemList, LinkField, Preview, Problems, Switch, TextInput, UploadButton, box, field, heading, useItems } from './editorKit'

const onlyPhotos = (file) => (file.type.startsWith('image/') ? checkFile(file) : `“${file.name}” is not a photo.`)

export default function EventsEditor({ data: d, set, accent = '#0066ff', flows = [], nodeId }) {
  const today = ymd(new Date())
  const [tab, setTab] = useState('events')
  const isEvents = tab === 'events'
  const items = d[tab] || []
  // one store per list: a picture or PDF that finishes uploading after the tab changed must still land in its own list
  const eventStore = useItems(d.events || [], (v) => set('events', v))
  const noticeStore = useItems(d.notices || [], (v) => set('notices', v))
  const { update, add, remove, move } = isEvents ? eventStore : noticeStore
  const [selected, setSelected] = useState({ events: null, notices: null })
  const sel = items.find((x) => x.id === selected[tab]) || items[0] || null
  const select = (id) => setSelected((s) => ({ ...s, [tab]: id }))
  const make = isEvents ? newEvent : newNotice
  const create = (item = make(isEvents ? {} : { date: today })) => { add(item); select(item.id) }
  const put = (key) => (value) => update(sel.id, { [key]: value })
  const samples = () => {
    const s = sampleContent(today)
    set('events', s.events.map(({ id, ...x }) => newEvent(x))); set('notices', s.notices.map(({ id, ...x }) => newNotice(x)))
  }
  const preview = sel
    ? { ...d, events: isEvents ? [{ ...sel, title: (sel.title || '').trim() || 'Event title' }] : [], notices: isEvents ? [] : [{ ...sel, title: (sel.title || '').trim() || 'Notification title' }] }
    : d
  const nothingYet = !(d.events || []).length && !(d.notices || []).length

  return (
    <div className="space-y-3">
      <div className={box}>
        <p className={heading}>Buttons</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="flex items-center gap-2.5">
            <Switch on={d.registerEnabled !== false} onChange={(v) => set('registerEnabled', v)} label="Show the Register button on events"/>
            <input className={clsx(field, d.registerEnabled === false && 'opacity-50')} disabled={d.registerEnabled === false} value={d.registerLabel || ''} placeholder="Register" maxLength={24} aria-label="Register button text" onChange={(e) => set('registerLabel', e.target.value)}/>
          </div>
          <input className={field} value={d.continueLabel || ''} placeholder="Continue" maxLength={28} aria-label="Continue link text" onChange={(e) => set('continueLabel', e.target.value)}/>
        </div>
      </div>

      <div role="tablist" className="inline-flex gap-1 p-1 rounded-xl bg-slate-100">
        {[['events', 'Events', CalendarDays], ['notices', 'Notifications', Bell]].map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={clsx('px-3.5 py-1.5 rounded-lg text-[11.5px] font-semibold flex items-center gap-1.5', tab === id ? 'bg-white text-primary shadow-sm' : 'text-slate-500')}><Icon size={13}/> {label} ({(d[id] || []).length})</button>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-[200px_minmax(0,1fr)_300px] items-start">
        {sel ? (
          <>
            <ItemList title={isEvents ? 'Events' : 'Notifications'} items={items} selectedId={sel.id} onSelect={select} onAdd={() => create()} onMove={move} onRemove={remove}
              onDuplicate={({ id, ...x }) => create(make({ ...x, title: `${x.title} (copy)` }))} name={(x) => (x.title || '').trim()} sub={(x) => formatDate(x.date) || 'No date'}
              problems={(x) => (isEvents ? eventProblems(x, today) : noticeProblems(x))}/>

            <div key={sel.id} className="space-y-3 min-w-0">
              <Problems list={isEvents ? eventProblems(sel, today) : noticeProblems(sel)}/>
              <div className={box}>
                <TextInput label="Title" value={sel.title} onChange={put('title')} placeholder={isEvents ? 'e.g. Open Day for new parents' : 'e.g. Admissions are open'} maxLength={100}/>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <Field label="Date"><input type="date" className={field} value={sel.date || ''} onChange={(e) => put('date')(e.target.value)}/></Field>
                  {isEvents
                    ? <TextInput label="Time" value={sel.time} onChange={put('time')} placeholder="e.g. 10 AM to 1 PM" maxLength={60}/>
                    : <div className="flex items-end gap-2.5 pb-1.5"><Switch on={!!sel.important} onChange={put('important')} label="Mark as important"/><span className="text-[11.5px] text-slate-600">Important (shown first)</span></div>}
                </div>
                {isEvents ? (
                  <>
                    <TextInput label="Venue / branch" value={sel.venue} onChange={put('venue')} placeholder="e.g. Whitefield Campus auditorium" maxLength={100}/>
                    <TextInput label="Description" value={sel.description} onChange={put('description')} area maxLength={500}/>
                    <div className="space-y-1.5">
                      <LinkField label="Picture (optional)" value={sel.image} onChange={put('image')} placeholder="Upload a photo below, or paste a link"/>
                      <UploadButton label="Upload picture" hint={`Up to ${MAX_IMAGE_MB} MB`} accept="image/jpeg,image/png,image/webp,image/gif" multiple={false} check={onlyPhotos} onAdd={put('image')}/>
                    </div>
                  </>
                ) : (
                  <>
                    <TextInput label="Message" value={sel.text} onChange={put('text')} area rows={4} maxLength={800}/>
                    <LinkField label="“Read more” link (optional)" value={sel.linkUrl} onChange={put('linkUrl')}/>
                  </>
                )}
                <FileLink label="Attachment: circular or brochure (optional)" value={sel.fileUrl} onChange={put('fileUrl')} accept={DOCUMENT_ACCEPT} upload={uploadDocument} check={checkDocument}/>
              </div>
              {isEvents && d.registerEnabled !== false && (
                <div className={box}>
                  <ActionPicker label={`When “${(d.registerLabel || '').trim() || 'Register'}” is tapped`} url={sel.registerUrl} jump={sel.registerJump} flows={flows} nodeId={nodeId}
                    onChange={({ url, jump }) => update(sel.id, { registerUrl: url, registerJump: jump })}/>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="lg:col-span-2">
            <EmptyList icon={isEvents ? CalendarDays : Bell} title={isEvents ? 'No events yet' : 'No notifications yet'}
              note={nothingYet ? 'Until you add one, visitors see samples.' : `Visitors see “No ${isEvents ? 'upcoming events' : 'notifications'} right now”.`}
              addLabel={isEvents ? 'Add an event' : 'Add a notification'} onAdd={() => create()} onSamples={nothingYet ? samples : undefined}/>
          </div>
        )}
        <Preview><EventsAnswer key={`${tab}-${sel?.id}`} accent={accent} data={preview} focusTab={tab}/></Preview>
      </div>
    </div>
  )
}
