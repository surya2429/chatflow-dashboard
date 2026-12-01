/* A ready-made school chatbot: a main menu leading to the three Education question types, a campus visit booking,
   school FAQs and a counsellor handover. Everything in it is sample content for the merchant to replace. Pure. */
import { sampleContent } from './events.js'
import { DEFAULT_SCHOOLS } from './showcase.js'

const FAQS = [
  { id: 'faq_timing', q: 'What are the school timings?', a: 'Classes run Monday to Friday, 8:30 AM to 3:00 PM.' },
  { id: 'faq_age', q: 'What is the age for admission?', a: 'A child should be 3 years old for Nursery and 6 years old for Class 1 at the start of the academic year.' },
  { id: 'faq_docs', q: 'Which documents are needed?', a: 'Birth certificate, previous report card, transfer certificate, photographs and the parent’s ID proof.' },
  { id: 'faq_transport', q: 'Is transport available?', a: 'School buses cover most nearby areas. Our team will confirm the route for your address.' },
  { id: 'faq_fees', q: 'How can I see the fee structure?', a: 'Open “Our schools”, choose a campus and look under Documents.' },
]

/** The whole flow, ready to add to a bot. `flowId` is what its jump buttons point to; `today` ('YYYY-MM-DD') dates the
    sample events and notices. */
export function buildSchoolBot(flowId, today) {
  const nodes = [], edges = []
  const add = (id, type, x, y, data) => { nodes.push({ id, type, x, y, data }); return id }
  const ask = (id, questionType, x, y, name, question, extra = {}) => add(id, `ask_${questionType}`, x, y, { name, questionType, question, saveAs: id, ...extra })
  const say = (id, x, y, name, message) => add(id, 'send_text', x, y, { name, message })
  const link = (from, to, port = 0) => edges.push({ id: `se${edges.length + 1}`, fromId: from, fromPort: port, toId: to })
  const chain = (...ids) => ids.slice(1).forEach((id, i) => link(ids[i], id))
  const choices = (...labels) => labels.map((label, i) => ({ id: String(i + 1), label }))
  const jump = (nodeId) => ({ flowId, nodeId })
  const content = sampleContent(today)

  add('start', 'start', 40, 520, { name: 'School Chatbot Start', trigger: 'keyword', keywords: 'hi, hello, menu, school, admission', pageUrl: '', idleSeconds: 30 })
  add('menu', 'quick_replies', 320, 520, {
    name: 'Main Menu', message: 'Hello! 👋 Welcome to Greenwood High. How can we help you today?',
    buttons: choices('🏫 Our schools', '📅 Events & notifications', '📝 Admissions', '🗓️ Campus visit', '❓ FAQs', '💬 Talk to a counsellor'),
  })

  ask('schools', 'school_showcase', 640, 60, 'School Showcase', 'Here are our schools. Choose one to see photos, videos and brochures:', {
    schools: DEFAULT_SCHOOLS.map((s) => ({ ...s, photos: [...s.photos], videos: [...s.videos], documents: s.documents.map((d) => ({ ...d })), enquiryJump: jump('admission'), visitJump: jump('visit_slot') })),
  })
  ask('events', 'school_events', 640, 260, 'Events & Notifications', 'Here is what is coming up, and our latest notifications:', {
    events: content.events.map((e) => ({ ...e, registerJump: jump('event_contact') })), notices: content.notices,
  })
  ask('event_contact', 'prechat', 920, 260, 'Event Registration', 'Great! Who is registering?')
  say('event_done', 1200, 260, 'Registration Noted', 'Thank you. We have noted your registration and will send you the details.')

  ask('admission', 'school_admission', 640, 480, 'Admissions', 'Let’s start your admission enquiry:')
  ask('parent_name', 'short', 920, 480, 'Parent Name', 'May we have your name?')
  ask('parent_phone', 'phone', 1200, 480, 'Parent Mobile', 'Which mobile number can our admissions team reach you on?')
  ask('parent_otp', 'otp', 1480, 480, 'Verify Mobile', 'Enter the 4-digit code we just sent you', { otpConfig: { channel: 'sms', testMode: true, allowSkip: true } })
  say('admission_done', 1760, 480, 'Enquiry Received', 'Thank you! Our admissions team will contact you shortly with the next steps.')

  ask('visit_slot', 'appt', 640, 720, 'Visit Date & Time', 'Pick a date and time for your campus visit:')
  ask('visit_contact', 'prechat', 920, 720, 'Visitor Details', 'Who should we expect?')
  say('visit_done', 1200, 720, 'Visit Requested', 'Thank you! We have your visit request and will confirm the slot with you.')

  ask('faq', 'faq', 640, 900, 'School FAQs', 'Here are the questions parents ask most:', { faqItems: FAQS.map((f) => ({ ...f })), doneLabel: 'That answers it', skipLabel: 'Continue' })

  ask('counsellor_contact', 'prechat', 640, 1080, 'Callback Details', 'Share your details and a counsellor will join you:')
  add('handover', 'live_chat', 920, 1080, { name: 'Counsellor Handover', note: 'A parent asked to talk to an admissions counsellor.' })

  add('to_next', 'jump', 2040, 520, { name: 'Anything Else?', targetNodeId: 'next' })
  add('next', 'quick_replies', 2320, 520, { name: 'Next Step', message: 'Can we help with anything else?', buttons: choices('Main menu', 'Talk to a counsellor', 'End chat') })
  add('to_menu', 'jump', 2600, 420, { name: 'Back to Main Menu', targetNodeId: 'menu' })
  add('bye', 'end', 2600, 640, { name: 'Goodbye', endMessage: 'Thank you for chatting with us. Have a great day! 👋' })

  link('start', 'menu')
  ;['schools', 'events', 'admission', 'visit_slot', 'faq', 'counsellor_contact'].forEach((target, port) => link('menu', target, port))
  link('schools', 'to_next')
  link('events', 'to_next')
  chain('event_contact', 'event_done', 'to_next')
  chain('admission', 'parent_name', 'parent_phone', 'parent_otp', 'admission_done', 'to_next')
  chain('visit_slot', 'visit_contact', 'visit_done', 'to_next')
  link('faq', 'to_next')
  link('counsellor_contact', 'handover')
  link('next', 'to_menu', 0); link('next', 'counsellor_contact', 1); link('next', 'bye', 2)

  return { id: flowId, kind: 'subflow', name: 'School Chatbot', active: true, graph: { nodes, edges }, stats: { triggered: 0, completed: 0 } }
}
