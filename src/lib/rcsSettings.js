// RCS channel settings (Settings > RCS). Saved in this browser per bot until the server applies them to real sends;
// shortcut: move to a signed-in server store when campaigns send through the server (same as the Bot Pause settings).
import { useEffect, useState } from 'react'
import { DEFAULT_STOP_REPLY } from '../../backend/src/rcs/message'

export const DEFAULT_RCS_SETTINGS = {
  brandName: 'Acme Store',
  smsFallback: true,            // phones without RCS get the plain-text version by SMS
  startHoursOn: true,           // Google: a business may start a chat in India only between 7 am and 10 pm
  startFrom: 7,
  startTo: 22,
  frequencyCap: 2,              // promotional messages one person may get from us in 28 days (Google starts new agents at 2)
  defaultTraffic: 'PROMOTION',
  stopReply: DEFAULT_STOP_REPLY,
  showTyping: true,             // typing dots and read receipts, so a person sees their message was read
}

export function normalizeRcsSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const d = DEFAULT_RCS_SETTINGS
  const hour = (v, f) => (Number.isInteger(v) && v >= 0 && v <= 24 ? v : f)
  const from = hour(r.startFrom, d.startFrom), to = hour(r.startTo, d.startTo)
  return {
    brandName: typeof r.brandName === 'string' && r.brandName.trim() ? r.brandName.trim().slice(0, 100) : d.brandName,
    smsFallback: typeof r.smsFallback === 'boolean' ? r.smsFallback : d.smsFallback,
    startHoursOn: typeof r.startHoursOn === 'boolean' ? r.startHoursOn : d.startHoursOn,
    startFrom: from < to ? from : d.startFrom, startTo: from < to ? to : d.startTo,
    frequencyCap: Number.isInteger(r.frequencyCap) && r.frequencyCap >= 1 && r.frequencyCap <= 30 ? r.frequencyCap : d.frequencyCap,
    defaultTraffic: ['PROMOTION', 'TRANSACTION', 'SERVICEREQUEST', 'AUTHENTICATION', 'ACKNOWLEDGEMENT'].includes(r.defaultTraffic) ? r.defaultTraffic : d.defaultTraffic,
    stopReply: typeof r.stopReply === 'string' && r.stopReply.trim() ? r.stopReply.trim().slice(0, 500) : d.stopReply,
    showTyping: typeof r.showTyping === 'boolean' ? r.showTyping : d.showTyping,
  }
}

const key = (botId) => `rcs_settings:${botId}`
const read = (botId) => { try { return normalizeRcsSettings(JSON.parse(localStorage.getItem(key(botId)))) } catch { return normalizeRcsSettings(null) } }

export function useRcsSettings(botId) {
  const [settings, setSettings] = useState(() => read(botId))
  useEffect(() => { setSettings(read(botId)) }, [botId])
  const save = (patch) => {
    const next = normalizeRcsSettings({ ...settings, ...patch })
    setSettings(next)
    try { localStorage.setItem(key(botId), JSON.stringify(next)) } catch { /* private mode: it lasts until the tab closes */ }
  }
  return [settings, save]
}
