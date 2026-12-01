/* Look shared by the Education visitor screens: they follow the widget's brand colour and light / dark theme. */
export const tone = (dark) => ({
  ink: dark ? '#e2e8f0' : '#1e293b',
  soft: dark ? '#94a3b8' : '#64748b',
  surface: dark ? '#111c30' : '#ffffff',
  fill: dark ? '#0b1424' : '#f4f6f9',
  line: dark ? '#22304a' : '#e6ebf2',
})

export const card = (t) => ({ background: t.surface, border: `1.5px solid ${t.line}` })

export function MainButton({ accent, children, className = '', ...props }) {
  return <button type="button" {...props} className={`w-full py-2.5 rounded-xl text-[12px] font-bold text-white disabled:opacity-40 transition-transform active:scale-[0.98] ${className}`} style={{ background: accent }}>{children}</button>
}

export function TextButton({ color, children, ...props }) {
  return <button type="button" {...props} className="w-full py-1.5 text-[11.5px] font-semibold hover:underline" style={{ color }}>{children}</button>
}

/* An external link opens in a new tab AND the answer is recorded, so the flow carries on either way; otherwise the
   answer can name the question to jump to. */
export function takeAction({ onSubmit, answer, url, jump }) {
  if (!onSubmit) return
  if (url) window.open(url, '_blank', 'noopener,noreferrer')
  onSubmit(answer, !url && jump?.flowId && jump?.nodeId ? { jump: { flowId: jump.flowId, nodeId: jump.nodeId } } : undefined)
}
