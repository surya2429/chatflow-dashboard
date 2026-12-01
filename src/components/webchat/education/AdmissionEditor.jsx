/* The editor for Admissions: the two parent types, how many children can be chosen and the classes offered. */
import { NativeSelect } from '../../Select'
import { DEFAULT_MAX_CHILDREN, DEFAULT_STANDARDS, MAX_CHILDREN_LIMIT, maxChildrenOf, standardsOf } from './admission.js'
import AdmissionAnswer from './AdmissionAnswer'
import { Preview, TextInput, box, heading } from './editorKit'

export default function AdmissionEditor({ data: d, set, accent = '#0066ff' }) {
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px] items-start">
      <div className="space-y-3 min-w-0">
        <div className={box}>
          <p className={heading}>Parent type</p>
          <div className="grid sm:grid-cols-2 gap-2.5">
            <TextInput label="First choice" value={d.newParentLabel} onChange={(v) => set('newParentLabel', v)} placeholder="New parent" maxLength={24}/>
            <TextInput label="Second choice" value={d.existingParentLabel} onChange={(v) => set('existingParentLabel', v)} placeholder="Existing parent" maxLength={24}/>
          </div>
        </div>
        <div className={box}>
          <p className={heading}>Children</p>
          <div className="space-y-1">
            <span className="label block">Most children a parent can choose</span>
            <div className="w-32">
              <NativeSelect sm value={String(maxChildrenOf(d))} onChange={(e) => set('maxChildren', Number(e.target.value) || DEFAULT_MAX_CHILDREN)}>
                {Array.from({ length: MAX_CHILDREN_LIMIT }, (_, i) => <option key={i + 1} value={String(i + 1)}>{i + 1}</option>)}
              </NativeSelect>
            </div>
          </div>
          <TextInput label="Classes you take admissions for" area rows={3} value={d.standards} onChange={(v) => set('standards', v)} placeholder={DEFAULT_STANDARDS.join(', ')}
            hint={`Separate with commas. Left empty, the usual list is used. ${standardsOf(d).length} choices now.`} maxLength={600}/>
          <p className="text-[10.5px] text-slate-500">For each child the parent enters the name, picks a class and enters the date of birth.</p>
        </div>
        <div className={box}>
          <TextInput label="Submit button text" value={d.submitLabel} onChange={(v) => set('submitLabel', v)} placeholder="Submit" maxLength={28}/>
        </div>
      </div>
      <Preview><AdmissionAnswer accent={accent} data={d}/></Preview>
    </div>
  )
}
