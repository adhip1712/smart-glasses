export type WebsiteResolution = {
  ok: boolean
  url?: string
  hostname?: string
  correctedFrom?: string
  needsClarification?: boolean
  suggestions?: string[]
  reason?: string
}

const KNOWN_HOSTS = [
  'neal.fun', 'chess.com', 'geoguessr.com', 'google.com', 'youtube.com',
  'github.com', 'reddit.com', 'wikipedia.org', 'spotify.com', 'discord.com',
  'x.com', 'instagram.com', 'whatsapp.com', 'twitch.tv', 'gmail.com',
  'notion.so', 'canva.com', 'maps.google.com',
]

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return row[b.length]
}

function validHostname(hostname: string): boolean {
  if (hostname.length > 253 || !hostname.includes('.')) return false
  return hostname.split('.').every(label =>
    label.length > 0 && label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label),
  )
}

export function resolveWebsiteTarget(raw: string): WebsiteResolution {
  let value = raw.trim().replace(/^[“”"'\s]+|[“”"'\s]+$/g, '').replace(/[.,!?]+$/u, '')
  value = value.replace(/^(?:(?:please|can you|could you)\s+)?(?:open|launch|visit|go to|take me to)\s+/i, '')
  value = value.replace(/\s+(?:website|web site|site)$/i, '').trim()
  if (!value || value.length > 2048 || /\s/.test(value)) {
    return { ok: false, reason: 'The website address is empty or contains spaces.' }
  }

  // Voice dictation sometimes joins the command and host ("openchess.com").
  const joined = value.match(/^open((?:[a-z0-9-]+\.)+[a-z]{2,})(\/.*)?$/i)
  if (joined && KNOWN_HOSTS.includes(joined[1].toLowerCase())) value = joined[1] + (joined[2] || '')

  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
  if (!hasScheme && !value.includes('.')) {
    const matches = KNOWN_HOSTS.filter(host => host.split('.')[0] === value.toLowerCase())
    if (matches.length === 1) value = matches[0]
    else return { ok: false, reason: 'I could not infer a unique website domain from that name.' }
  }
  const candidate = hasScheme ? value : `https://${value}`
  let parsed: URL
  try { parsed = new URL(candidate) } catch {
    // Infer a TLD only for a known, unique site name; never append .com blindly.
    const shortName = value.toLowerCase().replace(/^www\./, '')
    const matches = KNOWN_HOSTS.filter(host => host.split('.')[0] === shortName)
    if (matches.length === 1) {
      parsed = new URL(`https://${matches[0]}/`)
    } else {
      return { ok: false, reason: 'That does not look like a valid website address.' }
    }
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || !validHostname(parsed.hostname)) {
    return { ok: false, reason: 'Only valid public HTTP or HTTPS website addresses can be opened.' }
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
  if (KNOWN_HOSTS.includes(host)) return { ok: true, url: parsed.toString(), hostname: parsed.hostname }

  const ranked = KNOWN_HOSTS
    .filter(item => item.split('.').slice(-1)[0] === host.split('.').slice(-1)[0])
    .map(item => ({ host: item, distance: distance(host, item) }))
    .filter(item => item.distance > 0 && item.distance <= (host.length > 9 ? 2 : 1))
    .sort((a, b) => a.distance - b.distance)

  if (ranked.length && (!ranked[1] || ranked[0].distance < ranked[1].distance)) {
    const corrected = new URL(parsed.toString())
    corrected.hostname = ranked[0].host
    return { ok: true, url: corrected.toString(), hostname: corrected.hostname, correctedFrom: parsed.hostname }
  }
  if (ranked.length > 1 && ranked[0].distance === ranked[1].distance) {
    return { ok: false, needsClarification: true, suggestions: ranked.filter(item => item.distance === ranked[0].distance).map(item => item.host), reason: 'More than one website matches that spelling.' }
  }
  return { ok: true, url: parsed.toString(), hostname: parsed.hostname }
}
