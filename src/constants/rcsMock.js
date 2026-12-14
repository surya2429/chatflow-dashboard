// Demo data for the RCS channel screens, until they read the real conversations the server stores.
// Messages use the same shape the server sends (backend/src/rcs/message.ts).
import { subDays, format } from 'date-fns'

export const RCS_BRAND = { name: 'Acme Store', verified: true }

const reply = (text) => ({ type: 'reply', text })
const url = (text, u) => ({ type: 'url', text, url: u })

/* reach: 'rcs' = the last check said RCS works; 'sms_only' = no RCS on that phone; 'unknown' = never checked */
export const INIT_CONTACTS = [
  { id: 'c1', name: 'Ananya Rao',    phone: '+91 98765 43210', reach: 'rcs',      optedOut: false, tags: ['vip'],       promoLast28d: 1, lastSeen: '2 min ago' },
  { id: 'c2', name: 'Karthik Iyer',  phone: '+91 91234 56780', reach: 'rcs',      optedOut: false, tags: ['new'],       promoLast28d: 0, lastSeen: '18 min ago' },
  { id: 'c3', name: 'Meera Nair',    phone: '+91 99887 76655', reach: 'sms_only', optedOut: false, tags: ['festival'],  promoLast28d: 0, lastSeen: '2 days ago' },
  { id: 'c4', name: 'Rohit Sharma',  phone: '+91 90000 11122', reach: 'rcs',      optedOut: true,  tags: [],            promoLast28d: 2, lastSeen: '5 days ago' },
  { id: 'c5', name: 'Sana Khan',     phone: '+91 98450 12345', reach: 'rcs',      optedOut: false, tags: ['vip'],       promoLast28d: 2, lastSeen: '1 day ago' },
  { id: 'c6', name: 'Vikram Singh',  phone: '+91 97000 45454', reach: 'unknown',  optedOut: false, tags: ['festival'],  promoLast28d: 0, lastSeen: '—' },
  { id: 'c7', name: 'Divya Menon',   phone: '+91 96321 54870', reach: 'rcs',      optedOut: false, tags: ['new'],       promoLast28d: 0, lastSeen: '3 hr ago' },
  { id: 'c8', name: 'Arjun Das',     phone: '+91 95555 00101', reach: 'sms_only', optedOut: false, tags: [],            promoLast28d: 1, lastSeen: '1 week ago' },
]

export const INIT_CONVERSATIONS = [
  {
    id: 'v1', contactId: 'c1', status: 'open', unread: 2, via: 'rcs',
    messages: [
      { id: 'm1', from: 'brand', status: 'read', at: '10:02', draft: { kind: 'card', card: { title: 'Diwali Sale is live', description: 'Up to 40% off on festive collections. Ends Sunday.', imageUrl: '', mediaHeight: 'MEDIUM', suggestions: [url('Shop now', 'https://shop.example/diwali'), reply('Talk to us')] } } },
      { id: 'm2', from: 'customer', at: '10:05', draft: { kind: 'text', text: 'Talk to us', suggestions: [] }, tap: true },
      { id: 'm3', from: 'customer', at: '10:06', draft: { kind: 'text', text: 'Is the blue kurta still in stock in size M?', suggestions: [] } },
    ],
  },
  {
    id: 'v2', contactId: 'c2', status: 'open', unread: 0, via: 'rcs',
    messages: [
      { id: 'm4', from: 'customer', at: '09:40', draft: { kind: 'text', text: 'Where is my order #4821?', suggestions: [] } },
      { id: 'm5', from: 'brand', status: 'delivered', at: '09:41', draft: { kind: 'text', text: 'Hi Karthik! It left our warehouse today and arrives tomorrow.', suggestions: [url('Track order', 'https://shop.example/track/4821'), reply('Thanks')] } },
    ],
  },
  {
    id: 'v3', contactId: 'c3', status: 'open', unread: 0, via: 'sms',
    messages: [{ id: 'm6', from: 'brand', status: 'sent', at: 'Yesterday', draft: { kind: 'text', text: 'Acme: Your festive offer is ready. Shop here: https://shop.example/diwali', suggestions: [] }, sms: true }],
  },
  {
    id: 'v4', contactId: 'c4', status: 'closed', unread: 0, via: 'rcs',
    messages: [
      { id: 'm7', from: 'customer', at: '5 days ago', draft: { kind: 'text', text: 'STOP', suggestions: [] } },
    ],
  },
]

export const INIT_CAMPAIGNS = [
  { id: 'k1', name: 'Diwali sale', traffic: 'PROMOTION', status: 'sent', when: '2 days ago', sent: 4820, rcs: 4106, sms: 714, delivered: 4511, read: 3302, taps: 891, replies: 240, stopped: 12,
    draft: { kind: 'carousel', width: 'MEDIUM', cards: [
      { title: 'Festive kurtas', description: 'From ₹799', imageUrl: '', mediaHeight: 'MEDIUM', suggestions: [url('View', 'https://shop.example/kurtas')] },
      { title: 'Sarees', description: 'From ₹1,299', imageUrl: '', mediaHeight: 'MEDIUM', suggestions: [url('View', 'https://shop.example/sarees')] },
    ] } },
  { id: 'k2', name: 'Order shipped', traffic: 'TRANSACTION', status: 'sent', when: 'Yesterday', sent: 1260, rcs: 1102, sms: 158, delivered: 1244, read: 1015, taps: 402, replies: 31, stopped: 0,
    draft: { kind: 'text', text: 'Your order is on the way.', suggestions: [url('Track order', 'https://shop.example/track')] } },
  { id: 'k3', name: 'New arrivals', traffic: 'PROMOTION', status: 'scheduled', when: 'Tomorrow, 10:00 am', sent: 0, rcs: 0, sms: 0, delivered: 0, read: 0, taps: 0, replies: 0, stopped: 0,
    draft: { kind: 'card', card: { title: 'New arrivals', description: 'Fresh styles for the season.', imageUrl: '', mediaHeight: 'MEDIUM', suggestions: [url('Browse', 'https://shop.example/new')] } } },
]

/* trigger: 'keyword' (words in the customer's message), 'button' (they tapped a button), 'first' (their first message), 'any' */
export const INIT_RULES = [
  { id: 'r1', name: 'Pricing questions', active: true, trigger: 'keyword', words: ['price', 'cost', 'how much'], hits: 214,
    draft: { kind: 'text', text: 'Our prices start at ₹799. Want to see the full list?', suggestions: [url('See prices', 'https://shop.example/prices'), reply('Talk to us')] } },
  { id: 'r2', name: 'Welcome', active: true, trigger: 'first', words: [], hits: 892,
    draft: { kind: 'text', text: 'Hi! 👋 Thanks for messaging Acme. How can we help?', suggestions: [reply('Track my order'), reply('Offers'), reply('Talk to us')] } },
  { id: 'r3', name: 'Track my order button', active: true, trigger: 'button', words: ['Track my order'], hits: 301,
    draft: { kind: 'text', text: 'Share your order number and we will check it right away.', suggestions: [] } },
  { id: 'r4', name: 'Store location', active: false, trigger: 'keyword', words: ['address', 'where', 'location'], hits: 58,
    draft: { kind: 'text', text: 'Visit us at MG Road, Hyderabad. Open 10 am to 9 pm.', suggestions: [{ type: 'location', text: 'Show on map', lat: 17.385, lng: 78.4867, label: 'Acme Store' }] } },
]

const rand = (a, b) => Math.floor(a + Math.random() * (b - a))
export function makeSeries(n) {
  return Array.from({ length: n }, (_, i) => {
    const d = subDays(new Date(), n - 1 - i)
    const sent = rand(500, 1400)
    return { day: format(d, 'MMM d'), sent, delivered: Math.round(sent * 0.94), read: Math.round(sent * 0.68), replies: Math.round(sent * 0.06) }
  })
}
