from pathlib import Path
p = Path(__file__).resolve().parents[1] / "frontend" / "websiteResolver.ts"
s = p.read_text(encoding="utf-8")
old = """  const hasScheme = /^[a-z][a-z0-9+.-]*:\\/\\//i.test(value)
  const candidate = hasScheme ? value : `https://${value}`
"""
new = """  const hasScheme = /^[a-z][a-z0-9+.-]*:\\/\\//i.test(value)
  if (!hasScheme && !value.includes('.')) {
    const matches = KNOWN_HOSTS.filter(host => host.split('.')[0] === value.toLowerCase())
    if (matches.length === 1) value = matches[0]
    else return { ok: false, reason: 'I could not infer a unique website domain from that name.' }
  }
  const candidate = hasScheme ? value : `https://${value}`
"""
if old not in s:
    raise SystemExit("Expected website resolver insertion point not found; no change made.")
p.write_text(s.replace(old, new), encoding="utf-8")
print("Added conservative known-site TLD inference.")
