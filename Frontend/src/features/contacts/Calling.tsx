import { useEffect, useMemo, useRef, useState } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { PhoneContacts } from '../../services/phoneContacts'

type Contact = { name: string; phone: string }
type CallRequest = { recipient: string; channel: 'phone' | 'whatsapp' }

const CONTACTS_KEY = 'visionary_phone_contacts_v2'
const CALLING_CONTACTS_KEY = 'visionary_calling_contacts_v2'
const PHONE_CONTACTS_CLEARED_KEY = 'visionary_phone_contacts_cleared_v2'
const digits = (value: string) => value.replace(/[^0-9]/g, '')
const normalizedPhone = (value: string) => { let n = digits(value); if (n.startsWith('00')) n = n.slice(2); if (n.length === 11 && n.startsWith('0')) n = n.slice(1); if (n.length === 10) n = '91' + n; return n }
const internationalDigits = (value: string) => {
  let number = digits(value)
  if (number.length === 10) number = '91' + number
  else if (number.length === 11 && number.startsWith('0')) number = '91' + number.slice(1)
  return number
}
const PhoneDialer = registerPlugin<{ openDialer(options: { number?: string }): Promise<void> }>('PhoneDialer')

function localContacts(): Contact[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(CONTACTS_KEY) || '{}') as Record<string, string>
    const legacy = Object.entries(parsed).map(([name, phone]) => ({ name, phone: String(phone) }))
    const imported = JSON.parse(localStorage.getItem(CALLING_CONTACTS_KEY) || '[]') as Contact[]
    const unique = new Map<string, Contact>()
    legacy.concat(Array.isArray(imported) ? imported : []).forEach(contact => {
      if (contact?.name?.trim() && digits(contact.phone || '').length >= 10) unique.set(normalizedPhone(contact.phone), { ...contact, phone: normalizedPhone(contact.phone) })
    })
    return Array.from(unique.values())
  } catch {
    return []
  }
}

function findContact(contacts: Contact[], rawQuery: string): Contact | null {
  const query = rawQuery.trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  if (!query) return null
  const exact = contacts.find(contact =>
    contact.name.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') === query ||
    normalizedPhone(contact.phone) === normalizedPhone(rawQuery))
  if (exact) return exact
  const matches = contacts.filter(contact =>
    contact.name.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').includes(query))
  if (matches.length === 1) return matches[0]
  // Allow a single speech/transcription typo for longer contact names.
  const close = contacts.filter(contact => {
    const name = contact.name.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
    if (Math.abs(name.length - query.length) > 1 || query.length < 5) return false
    let i = 0, j = 0, edits = 0
    while (i < name.length && j < query.length) {
      if (name[i] === query[j]) { i++; j++; continue }
      if (++edits > 1) return false
      if (name.length > query.length) i++
      else if (name.length < query.length) j++
      else { i++; j++ }
    }
    return edits + (i < name.length || j < query.length ? 1 : 0) <= 1
  })
  return close.length === 1 ? close[0] : null
}

async function openAndroidDialer(number = '') {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    await PhoneDialer.openDialer({ number })
    return
  }
  window.location.href = number ? `tel:${number}` : 'tel:'
}

export default function Calling({ initialRequest = null, onRequestConsumed }: {
  initialRequest?: CallRequest | null
  onRequestConsumed?: () => void
}) {
  const [contacts, setContacts] = useState<Contact[]>(localContacts)
  const [recipient, setRecipient] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [channel, setChannel] = useState<'phone' | 'whatsapp'>('phone')
  const [notice, setNotice] = useState('Choose a saved contact or import contacts from your Android phone.')
  const [loadingContacts, setLoadingContacts] = useState(false)
  const [phoneContactCount, setPhoneContactCount] = useState(0)
  const lastAutoDialKey = useRef('')
  const isNativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'

  useEffect(() => {
    const refreshContacts = () => setContacts(localContacts())
    window.addEventListener('visionary-contacts-updated', refreshContacts)
    localStorage.removeItem('visionary_whatsapp_contacts')
    localStorage.removeItem('visionary_calling_contacts')
    if (isNativeAndroid && localStorage.getItem(PHONE_CONTACTS_CLEARED_KEY) !== '1') {
      PhoneContacts.importContacts({ all: true }).then(result => {
        const list = (result.contacts || []).map(item => ({ name: String(item.name || '').trim(), phone: normalizedPhone(String(item.phone || '')) })).filter(item => item.name && item.phone.length >= 10 && item.phone.length <= 15)
        const unique = new Map<string, Contact>()
        list.forEach(item => unique.set(normalizedPhone(item.phone), item))
        const phoneList = [...unique.values()]
        setContacts(phoneList)
        localStorage.setItem(CALLING_CONTACTS_KEY, JSON.stringify(phoneList))
        const map: Record<string, string> = {}
        phoneList.forEach(item => { map[item.name] = item.phone })
        localStorage.setItem(CONTACTS_KEY, JSON.stringify(map))
        window.dispatchEvent(new Event('visionary-contacts-updated'))
        setPhoneContactCount(phoneList.length)
        setNotice('Showing only contacts saved directly to this phone or SIM. Online-account contacts are excluded.')
      }).catch(error => { console.error('Phone contact sync failed', error); setNotice('Allow Contacts permission for Visionary Nexus in Android Settings to show this phone contacts.') })
    } else if (isNativeAndroid) {
      setNotice('Phone contacts are cleared for Visionary Nexus on this device. Use Import contacts from Android to load them again.')
    }
    return () => window.removeEventListener('visionary-contacts-updated', refreshContacts)
  }, [isNativeAndroid])

useEffect(() => {
    if (!initialRequest) return
    setRecipient(initialRequest.recipient)
    setChannel(initialRequest.channel)
    setNotice(`${initialRequest.channel === 'whatsapp' ? 'WhatsApp' : 'Phone'} call requested for ${initialRequest.recipient}.`)
    onRequestConsumed?.()
  }, [initialRequest?.recipient, initialRequest?.channel])

  const match = useMemo(() => findContact(contacts, recipient), [contacts, recipient])
  const visibleContacts = useMemo(() => contacts.filter(contact => contact.name.toLowerCase().includes(searchQuery.toLowerCase()) || contact.phone.includes(searchQuery)), [contacts, searchQuery])

  // An AI/voice call request should open the actual Android dialler immediately.
  // ACTION_DIAL only prepares the call screen; the user still presses Call.
  useEffect(() => {
    if (!initialRequest || initialRequest.channel !== 'phone') return
    const key = `${initialRequest.channel}:${initialRequest.recipient.toLowerCase()}`
    if (lastAutoDialKey.current === key) return
    lastAutoDialKey.current = key
    const resolved = findContact(contacts, initialRequest.recipient)
    setNotice(resolved
      ? `Opening the phone dialler for ${resolved.name}. Review the number and tap Call.`
      : `No Visionary Nexus match for ${initialRequest.recipient}. Opening the phone dialler so you can choose the contact or enter the number.`)
    void openAndroidDialer(resolved ? `+${internationalDigits(resolved.phone)}` : '').catch(error => {
      console.error('Could not open Android dialler', error)
      setNotice('Android could not open the phone dialler. Use the Open phone dialler button below.')
    })
  }, [initialRequest?.recipient, initialRequest?.channel, contacts])

  const importPhoneContacts = async () => {
    if (!isNativeAndroid) {
      setNotice('Phone contact import is available in the installed Visionary Nexus Android app.')
      return
    }
    setLoadingContacts(true)
    try {
      localStorage.removeItem(PHONE_CONTACTS_CLEARED_KEY)
      const result = await PhoneContacts.importContacts({ all: true })
      const imported: Contact[] = (result.contacts || []).map(item => ({ name: String(item.name || '').trim(), phone: normalizedPhone(String(item.phone || '')) })).filter(item => item.name && item.phone.length >= 10 && item.phone.length <= 15)
      const unique = new Map<string, Contact>()
      imported.forEach(item => unique.set(normalizedPhone(item.phone), item))
      const list = [...unique.values()]
      setContacts(list)
      localStorage.setItem(CALLING_CONTACTS_KEY, JSON.stringify(list))
      const whatsappMap: Record<string, string> = {}
      list.forEach(item => { whatsappMap[item.name] = normalizedPhone(item.phone) })
      localStorage.setItem(CONTACTS_KEY, JSON.stringify(whatsappMap))
      window.dispatchEvent(new Event('visionary-contacts-updated'))
      setPhoneContactCount(list.length)
      setNotice(list.length
        ? `Loaded ${list.length} phone contacts. They are stored locally on this device.`
        : 'No contacts are saved directly to this phone or SIM. Online-account contacts are intentionally excluded.')
    } catch (error) {
      console.error('Android contacts import failed', error)
      setNotice('Could not read local phone/SIM contacts. Check the Contacts permission in Android Settings and try again.')
    } finally {
      setLoadingContacts(false)
    }
  }

  const deleteAllContacts = () => {
    if (!contacts.length) return
    if (!window.confirm('Delete all ' + contacts.length + ' contacts from Visionary Nexus on this phone? This will not delete contacts from Android or Google Contacts.')) return
    localStorage.setItem(PHONE_CONTACTS_CLEARED_KEY, '1')
    localStorage.removeItem(CONTACTS_KEY)
    localStorage.removeItem(CALLING_CONTACTS_KEY)
    setContacts([])
    setPhoneContactCount(0)
    window.dispatchEvent(new Event('visionary-contacts-updated'))
    setNotice('All Visionary Nexus contacts were cleared from this device. Android address-book contacts were not changed.')
  }

  const prepareCall = () => {
    if (channel === 'phone') {
      setNotice(match
        ? `Opening the phone dialler for ${match.name}. Review the number and tap Call.`
        : 'Opening the phone dialler. Choose a contact or enter a number; no call will be placed automatically.')
      void openAndroidDialer(match ? `+${internationalDigits(match.phone)}` : '').catch(error => {
        console.error(error)
        setNotice('Could not open the Android phone dialler.')
      })
      return
    }
    if (!match) {
      setNotice('No matching contact. Import phone contacts or select a saved contact first.')
      return
    }
    const phone = internationalDigits(match.phone)
    setNotice(`Opening ${match.name} in WhatsApp. Use WhatsApp's voice-call button to start the call.`)
    window.location.assign('https://wa.me/' + phone)
  }

  return (
    <section className="contacts-layout vn-figma-communications vn-figma-calling vn-contacts-reference">
      <section className="contact-list panel">
        <div className="panel-title contacts-heading-card"><div><small>YOUR PEOPLE</small><h2>Contacts</h2></div><span>{contacts.length}</span></div>
        <label className="search-box"><span aria-hidden="true">SEARCH</span><input value={searchQuery} onChange={event => setSearchQuery(event.target.value)} placeholder="Search people" aria-label="Search contacts" /></label>
        <div className="contact-rows">
          {visibleContacts.map(contact => (
            <button type="button" className={match?.phone === contact.phone ? 'active' : ''} key={contact.phone} onClick={() => { setRecipient(contact.name); setChannel('phone') }}>
              <span className="avatar">{contact.name.split(/\s+/).map(part => part[0]).join('').slice(0,2).toUpperCase()}</span>
              <span><b>{contact.name}</b><small>{contact.phone}</small></span><i className="online" />
            </button>
          ))}
          {visibleContacts.length === 0 && <p className="empty-contacts">No matching contacts. Import contacts from your Android phone.</p>}
        </div>
        <div className="contact-import-actions">
          <button type="button" onClick={importPhoneContacts} disabled={!isNativeAndroid || loadingContacts}>{loadingContacts ? 'Reading contacts...' : 'Import from Android'}</button>
          <button type="button" onClick={deleteAllContacts} disabled={!contacts.length}>Delete all</button>
        </div>
        {phoneContactCount > 0 && <p className="contact-count">{phoneContactCount} phone contacts imported</p>}
      </section>
      <section className="contact-detail panel">
        {match ? <>
          <div className="large-avatar">{match.name.split(/\s+/).map(part => part[0]).join('').slice(0,2).toUpperCase()}</div>
          <small>Saved contact</small><h2>{match.name}</h2><p><i className="online" /> {match.phone}</p>
          <div className="contact-actions">
            <button type="button" onClick={() => { setChannel('phone'); void openAndroidDialer('+' + internationalDigits(match.phone)) }}><span>Phone</span><span>Call</span></button>
            <button type="button" onClick={() => { setChannel('whatsapp'); window.location.assign('https://wa.me/' + internationalDigits(match.phone)) }}><span>WA</span><span>WhatsApp</span></button>
            <button type="button" onClick={() => { setRecipient(match.phone); setChannel('phone') }}><span>+</span><span>Use number</span></button>
          </div>
          <div className="contact-info"><div><span>Phone number</span><b>{match.phone}</b></div><div><span>Preferred contact</span><b>{channel === 'whatsapp' ? 'WhatsApp' : 'Phone'}</b></div><div><span>Contact storage</span><b>On this device</b></div></div>
        </> : <div className="contact-empty-state"><div className="large-avatar">M</div><small>YOUR PEOPLE</small><h2>Select a contact</h2><p>Choose someone from your saved contacts to view their details and prepare a call.</p></div>}
        <div className="contact-call-controls">
          <label htmlFor="calling-channel">Call using</label>
          <select id="calling-channel" value={channel} onChange={event => setChannel(event.target.value as 'phone' | 'whatsapp')}>
            <option value="phone">Normal phone call</option><option value="whatsapp">WhatsApp voice call</option>
          </select>
          <button type="button" onClick={prepareCall} disabled={channel === 'whatsapp' && !match}>{channel === 'whatsapp' ? 'Open WhatsApp' : 'Open phone dialler'}</button>
        </div>
        <p role="status" className="contact-notice">{notice}</p>
        <p className="privacy-note">Calls are never placed automatically. Review the recipient and confirm the call in your phone app. Imported contacts stay on this device.</p>
      </section>
    </section>
  )
}