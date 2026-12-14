// RCS channel settings (Settings > RCS), kept on the server so every send follows them (backend/src/rcs/settings.ts).
import { useEffect, useRef, useState } from 'react'
import { DEFAULT_RCS_SETTINGS, normalizeRcsSettings } from '../../backend/src/rcs/settings'
import { rcsApi } from './rcsApi'

export { DEFAULT_RCS_SETTINGS, normalizeRcsSettings }

/**
 * [settings, save, info]. `settings` is the defaults until the server answers (info.loading), and save(patch) updates the screen at once
 * and the server behind it; if the server refuses, the screen goes back and info.error says why.
 */
export function useRcsSettings(botId) {
  const [state, setState] = useState({ settings: DEFAULT_RCS_SETTINGS, smsAvailable: false, loading: true, error: '' })
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])   // set again on mount: StrictMode runs the cleanup once before the real mount
  useEffect(() => {
    rcsApi.settings().then((r) => alive.current && setState({ settings: normalizeRcsSettings(r.settings), smsAvailable: r.smsAvailable, loading: false, error: '' }))
      .catch((e) => alive.current && setState((s) => ({ ...s, loading: false, error: e.message })))
  }, [botId])

  const save = (patch) => {
    const before = state.settings
    setState((s) => ({ ...s, settings: normalizeRcsSettings({ ...s.settings, ...patch }), error: '' }))
    rcsApi.saveSettings(patch).then((r) => alive.current && setState((s) => ({ ...s, settings: normalizeRcsSettings(r.settings), smsAvailable: r.smsAvailable })))
      .catch((e) => alive.current && setState((s) => ({ ...s, settings: before, error: e.message })))
  }
  return [state.settings, save, { loading: state.loading, error: state.error, smsAvailable: state.smsAvailable }]
}
