/* The editor for School Showcase: the schools / campuses on the left, the selected one's sections in the middle, and
   what a visitor will see on the right. It edits the popup's draft; the popup's Save changes decides whether it sticks. */
import { useState } from 'react'
import clsx from 'clsx'
import { GraduationCap, Trash2 } from 'lucide-react'
import { NativeSelect } from '../../Select'
import { DOCUMENT_ACCEPT, MAX_IMAGE_MB, MAX_VIDEO_MB, MAX_DOCUMENT_MB, checkDocument, checkFile, uploadDocument } from '../../../lib/mediaApi'
import { DOCUMENT_KINDS, newId } from './common.js'
import { DEFAULT_SCHOOLS, MAX_DOCUMENTS, MAX_PHOTOS, MAX_VIDEOS, SCHOOL_TYPES, newDocument, newSchool, placeOf, schoolProblems } from './showcase.js'
import SchoolShowcaseAnswer from './SchoolShowcaseAnswer'
import { ActionPicker, EmptyList, Field, FileLink, ItemList, LinkField, MediaList, Preview, Problems, Switch, TextInput, UploadButton, box, field, heading, useItems } from './editorKit'

const TABS = [['details', 'Details'], ['photos', 'Photos'], ['videos', 'Videos'], ['documents', 'Documents'], ['buttons', 'Buttons']]
const copyOf = ({ id, ...s }) => newSchool({ ...s, branch: `${s.branch} (copy)`.trim(), photos: [...(s.photos || [])], videos: [...(s.videos || [])], documents: (s.documents || []).map((d) => ({ ...d, id: newId('doc') })) })
const onlyPhotos = (file) => (file.type.startsWith('image/') ? checkFile(file) : `“${file.name}” is not a photo.`)
const onlyVideos = (file) => (file.type.startsWith('video/') ? checkFile(file) : `“${file.name}” is not a video.`)

function Documents({ school, update }) {
  const docs = school.documents || []
  const edit = (change) => update(school.id, (s) => ({ documents: change(s.documents || []) }))
  const set = (id, patch) => edit((list) => list.map((d) => (d.id === id ? { ...d, ...patch } : d)))
  const room = MAX_DOCUMENTS - docs.length
  return (
    <div className="space-y-2.5">
      {docs.map((d, i) => (
        <div key={d.id} className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
          <div className="flex items-start gap-2">
            <input className={field} value={d.title} onChange={(e) => set(d.id, { title: e.target.value })} placeholder="Title, e.g. School brochure 2027" maxLength={60} aria-label={`Document ${i + 1} title`}/>
            <div className="w-40 flex-shrink-0">
              <NativeSelect sm value={d.kind} onChange={(e) => set(d.id, { kind: e.target.value })}>
                {DOCUMENT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </NativeSelect>
            </div>
            <button type="button" onClick={() => edit((list) => list.filter((x) => x.id !== d.id))} aria-label={`Remove document ${i + 1}`} className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 flex-shrink-0"><Trash2 size={13}/></button>
          </div>
          <FileLink value={d.url} onChange={(url) => set(d.id, { url })} accept={DOCUMENT_ACCEPT} upload={uploadDocument}/>
        </div>
      ))}
      <UploadButton label="Upload brochures or documents" hint={`PDF only, up to ${MAX_DOCUMENT_MB} MB each`} accept={DOCUMENT_ACCEPT} upload={uploadDocument} check={checkDocument} room={room}
        onAdd={(url, file) => edit((list) => [...list, newDocument({ title: file.name.replace(/\.pdf$/i, '').slice(0, 60), url })])}/>
      <button type="button" disabled={room <= 0} onClick={() => edit((list) => [...list, newDocument()])} className="text-[11px] font-semibold text-primary hover:underline disabled:opacity-40">+ Add a document by link</button>
      <p className="text-[10px] text-slate-400">{docs.length}/{MAX_DOCUMENTS}. Anyone who has a file’s link can open it, so upload only material meant for the public.</p>
    </div>
  )
}

export default function SchoolShowcaseEditor({ data: d, set, accent = '#0066ff', flows = [], nodeId }) {
  const schools = d.schools || []
  const { update, add, remove, move } = useItems(schools, (v) => set('schools', v))
  const [selId, setSelId] = useState(schools[0]?.id || null)
  const [tab, setTab] = useState('details')
  const sel = schools.find((s) => s.id === selId) || schools[0] || null
  const create = (school = newSchool()) => { add(school); setSelId(school.id); setTab('details') }
  const put = (key) => (value) => update(sel.id, { [key]: value })
  const appendTo = (key) => (url) => update(sel.id, (s) => ({ [key]: [...(s[key] || []), url] }))
  const dropFrom = (key) => (index) => update(sel.id, (s) => ({ [key]: (s[key] || []).filter((_, i) => i !== index) }))

  return (
    <div className="space-y-3">
      <div className={box}>
        <p className={heading}>Buttons on every school’s page</p>
        <div className="grid sm:grid-cols-3 gap-3">
          {[['enquiry', 'Admission enquiry'], ['visit', 'Campus visit']].map(([key, fallback]) => (
            <div key={key} className="flex items-center gap-2.5">
              <Switch on={d[`${key}Enabled`] !== false} onChange={(v) => set(`${key}Enabled`, v)} label={`Show the ${fallback} button`}/>
              <input className={clsx(field, d[`${key}Enabled`] === false && 'opacity-50')} disabled={d[`${key}Enabled`] === false} value={d[`${key}Label`] || ''} placeholder={fallback} maxLength={28} aria-label={`${fallback} button text`} onChange={(e) => set(`${key}Label`, e.target.value)}/>
            </div>
          ))}
          <input className={field} value={d.continueLabel || ''} placeholder="Continue" maxLength={28} aria-label="Continue link text" onChange={(e) => set('continueLabel', e.target.value)}/>
        </div>
      </div>

      {!sel ? (
        <EmptyList icon={GraduationCap} title="No schools yet" note="Until you add one, visitors see sample schools." addLabel="Add your first school"
          onAdd={() => create()} onSamples={() => { const samples = DEFAULT_SCHOOLS.map(({ id, ...s }) => newSchool(s)); set('schools', samples); setSelId(samples[0].id) }}/>
      ) : (
        <div className="grid gap-3 lg:grid-cols-[200px_minmax(0,1fr)_300px] items-start">
          <ItemList title="Schools" items={schools} selectedId={sel.id} onSelect={setSelId} onAdd={() => create()} onMove={move}
            onDuplicate={(s) => create(copyOf(s))} onRemove={remove} name={(s) => (s.name || '').trim()} sub={(s) => placeOf(s) || 'No branch or city yet'} problems={(s) => schoolProblems(s, d)}/>

          <div className="space-y-3 min-w-0">
            <Problems list={schoolProblems(sel, d)}/>
            <div role="tablist" className="flex gap-1 border-b border-slate-200 overflow-x-auto">
              {TABS.map(([id, label]) => {
                const count = Array.isArray(sel[id]) ? sel[id].length : 0
                return <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                  className={clsx('px-3 py-2 text-[11.5px] font-semibold whitespace-nowrap border-b-2 -mb-px', tab === id ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700')}>{label}{count > 0 && ` (${count})`}</button>
              })}
            </div>

            <div key={`${sel.id}-${tab}`} className={box}>
              {tab === 'details' && (
                <>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <TextInput label="School or college name" value={sel.name} onChange={put('name')} placeholder="e.g. Greenwood High" maxLength={80}/>
                    <div className="space-y-1"><span className="label block">Type</span>
                      <NativeSelect sm value={sel.type} onChange={(e) => put('type')(e.target.value)}>{SCHOOL_TYPES.map((x) => <option key={x} value={x}>{x}</option>)}</NativeSelect></div>
                    <TextInput label="Branch / campus" value={sel.branch} onChange={put('branch')} placeholder="e.g. Whitefield Campus" maxLength={60}/>
                    <TextInput label="City" value={sel.city} onChange={put('city')} placeholder="e.g. Bengaluru" hint="Visitors can filter by city." maxLength={40}/>
                    <TextInput label="Board / affiliation" value={sel.board} onChange={put('board')} placeholder="e.g. CBSE" maxLength={60}/>
                    <TextInput label="Timings" value={sel.timings} onChange={put('timings')} placeholder="e.g. Mon to Fri, 8:30 AM to 3 PM" maxLength={80}/>
                    <TextInput label="Phone" value={sel.phone} onChange={put('phone')} placeholder="+91 98765 43210" inputMode="tel" maxLength={20}/>
                    <TextInput label="Email" value={sel.email} onChange={put('email')} placeholder="admissions@school.com" inputMode="email" maxLength={100}/>
                  </div>
                  <TextInput label="Address" value={sel.address} onChange={put('address')} area rows={2} maxLength={200}/>
                  <LinkField label="Google Maps link (optional)" value={sel.mapUrl} onChange={put('mapUrl')} placeholder="Left empty, the address is searched on the map"/>
                  <TextInput label="Classes and courses" value={sel.classes} onChange={put('classes')} placeholder="e.g. Nursery to Class 12, Science, Commerce" hint="Separate with commas." maxLength={300}/>
                  <TextInput label="Facilities" value={sel.facilities} onChange={put('facilities')} placeholder="e.g. Library, Labs, Transport" hint="Separate with commas." maxLength={300}/>
                  <TextInput label="About" value={sel.about} onChange={put('about')} area maxLength={600}/>
                  <LinkField label="Website (optional)" value={sel.website} onChange={put('website')}/>
                </>
              )}
              {tab === 'photos' && <MediaList kind="photo" items={sel.photos || []} max={MAX_PHOTOS} add={appendTo('photos')} removeAt={dropFrom('photos')} accept="image/jpeg,image/png,image/webp,image/gif" check={onlyPhotos} hint={`JPG, PNG, WebP or GIF, up to ${MAX_IMAGE_MB} MB. The first photo is the cover.`}/>}
              {tab === 'videos' && <MediaList kind="video" items={sel.videos || []} max={MAX_VIDEOS} add={appendTo('videos')} removeAt={dropFrom('videos')} accept="video/mp4,video/webm" check={onlyVideos} hint={`MP4 or WebM, up to ${MAX_VIDEO_MB} MB`}/>}
              {tab === 'documents' && <Documents school={sel} update={update}/>}
              {tab === 'buttons' && (
                <>
                  {d.enquiryEnabled !== false && <ActionPicker label={`When “${(d.enquiryLabel || '').trim() || 'Admission enquiry'}” is tapped`} url={sel.enquiryUrl} jump={sel.enquiryJump} flows={flows} nodeId={nodeId} onChange={({ url, jump }) => update(sel.id, { enquiryUrl: url, enquiryJump: jump })}/>}
                  {d.visitEnabled !== false && <ActionPicker label={`When “${(d.visitLabel || '').trim() || 'Campus visit'}” is tapped`} url={sel.visitUrl} jump={sel.visitJump} flows={flows} nodeId={nodeId} onChange={({ url, jump }) => update(sel.id, { visitUrl: url, visitJump: jump })}/>}
                  {d.enquiryEnabled === false && d.visitEnabled === false && <Field label="Buttons">Both buttons are switched off above.</Field>}
                </>
              )}
            </div>
          </div>

          <Preview><SchoolShowcaseAnswer key={sel.id} accent={accent} data={{ ...d, schools: [{ ...sel, name: (sel.name || '').trim() || 'School name' }] }}/></Preview>
        </div>
      )}
    </div>
  )
}
