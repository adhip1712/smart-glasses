import { useState } from 'react'

function ArrowIcon({ size = 18 }: { size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  )
}

function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <button className={`brand ${compact ? 'compact' : ''}`} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Minin home">
      <img src="/minin-wordmark.png" alt="Minin" />
    </button>
  )
}

const capabilities = [
  { no: '01', title: 'See', text: 'Context in view', type: 'eye' },
  { no: '02', title: 'Hear', text: 'Open-ear audio', type: 'wave' },
  { no: '03', title: 'Remember', text: 'Moments, captured', type: 'memory' },
  { no: '04', title: 'Translate', text: 'Language, live', type: 'language' },
  { no: '05', title: 'Guide', text: 'Directions, quietly', type: 'route' },
  { no: '06', title: 'Connect', text: 'People, present', type: 'connect' },
]

function TechnicalGlyph({ type }: { type: string }) {
  return (
    <svg className="tech-glyph" viewBox="0 0 120 70" fill="none">
      <path className="ghost" d="M10 57h100M20 61h80" />
      {type === 'eye' && <><path d="M18 38c17-21 67-21 84 0-17 21-67 21-84 0Z" /><circle cx="60" cy="38" r="12" /><circle cx="60" cy="38" r="3" /></>}
      {type === 'wave' && <><path d="M18 38h10l7-16 10 32 10-42 11 48 10-33 8 11h18" /><path className="ghost" d="M26 18v40M94 18v40" /></>}
      {type === 'memory' && <><rect x="31" y="13" width="58" height="48" rx="4" /><path d="M40 48 55 33l10 9 9-9 7 7M44 24h.1" /><path className="ghost" d="M24 20h7M24 28h7M89 20h7M89 28h7" /></>}
      {type === 'language' && <><path d="M19 20h43v30H41L29 59v-9H19V20ZM59 29h42v27H88v8l-11-8H59" /><path d="M29 31h23M29 39h16M69 40h22M69 48h15" /></>}
      {type === 'route' && <><circle cx="25" cy="51" r="5" /><circle cx="95" cy="20" r="5" /><path d="M30 51c18 0 11-24 29-24s13 20 31 1" /><path className="ghost" d="m88 23 7-3-2 8" /></>}
      {type === 'connect' && <><circle cx="34" cy="34" r="13" /><circle cx="86" cy="34" r="13" /><path d="M47 34h26M60 24v20" /><path className="ghost" d="M21 57c8-9 18-9 26 0M73 57c8-9 18-9 26 0" /></>}
    </svg>
  )
}

function StairDiagram() {
  const steps = [
    ['Context', 'Understand the moment'],
    ['Assist', 'Offer the next useful step'],
    ['Adapt', 'Learn what matters to you'],
    ['Connect', 'Make everything work together'],
  ]
  return (
    <div className="stair-wrap" aria-label="The EMS system: Context, Assist, Adapt, Connect">
      <div className="orbit orbit-one" />
      <div className="orbit orbit-two" />
      <div className="stair-label top"><span>MININ / EMS</span><b>Human, amplified.</b></div>
      <div className="staircase">
        {steps.map(([title, desc], index) => (
          <div className={`step step-${index + 1}`} key={title}>
            <span>0{index + 1}</span><strong>{title}</strong><small>{desc}</small>
          </div>
        ))}
      </div>
      <div className="diagram-note note-one">EVERYTHING<br />MADE SMART</div>
      <div className="diagram-note note-two">ONE SYSTEM<br />ALL AGES</div>
    </div>
  )
}

const cases = [
  { category: 'Everyday', id: 'FS–01', title: 'A calmer morning', text: 'A gentle plan for the day, read at a glance without reaching for a screen.', stat: '07:42', label: 'Next: 08:15 school run', art: 'morning' },
  { category: 'Family', id: 'FS–02', title: 'Close, from anywhere', text: 'Share what you see with family and get quiet guidance when you need it.', stat: 'MUM', label: 'Connected  •  Clear audio', art: 'family' },
  { category: 'Access', id: 'FS–03', title: 'More confidence outside', text: 'Spoken scene descriptions and directional cues designed around your pace.', stat: '24 M', label: 'Turn right at the crossing', art: 'access' },
  { category: 'Work', id: 'FS–04', title: 'Hands stay on the work', text: 'Instructions, calls and notes remain available without interrupting the task.', stat: 'STEP 04', label: 'Secure the left bracket', art: 'work' },
  { category: 'Travel', id: 'FS–05', title: 'The place, understood', text: 'Live translation and local context make unfamiliar places feel welcoming.', stat: 'こんにちは', label: 'Good afternoon', art: 'travel' },
  { category: 'Wellbeing', id: 'FS–06', title: 'A better daily rhythm', text: 'Mindful prompts based on light, movement and the shape of your day.', stat: '3.2 KM', label: 'A good day to walk', art: 'wellbeing' },
]

const filters = ['All fields', 'Everyday', 'Family', 'Access', 'Work', 'Travel', 'Wellbeing']

export default function MininLanding({ enterDashboard }: { enterDashboard: () => void }) {
  const [filter, setFilter] = useState('All fields')
  const shown = filter === 'All fields' ? cases : cases.filter((item) => item.category === filter)

  return (
    <main className="landing">
      <header className="site-header">
        <Logo />
        <nav className="nav-links" aria-label="Primary navigation">
          <a href="#system">The system</a><a href="#fields">In the world</a><a href="#principles">Principles</a>
        </nav>
        <button className="button button-primary header-cta" onClick={enterDashboard}>Visit website <ArrowIcon size={16} /></button>
      </header>

      <section className="hero" id="system">
        <div className="hero-grid" />
        <div className="hero-copy">
          <div className="eyebrow"><span className="live-dot" /> Smart glasses, made human <span>MMXXV</span></div>
          <h1>Everything<br /><em>made smart.</em></h1>
          <p className="hero-intro">Minin is a pair of thoughtful glasses that sees, hears and helps — so technology can step back, and life can come forward.</p>
          <div className="hero-actions">
            <button className="button button-primary" onClick={enterDashboard}>Explore Minin EMS <ArrowIcon /></button>
            <a className="text-link" href="#fields">See it in the world <span>↓</span></a>
          </div>
          <div className="hero-meta">
            <div><span>Designed for</span><strong>Everyone, 8–88+</strong></div>
            <div><span>Built around</span><strong>Privacy by design</strong></div>
          </div>
        </div>
        <StairDiagram />
      </section>

      <section className="capabilities" aria-label="Minin capabilities">
        {capabilities.map((item) => (
          <article className="capability" key={item.title}>
            <div className="cap-index">{item.no}</div><TechnicalGlyph type={item.type} />
            <div><h3>{item.title}</h3><p>{item.text}</p></div>
          </article>
        ))}
      </section>

      <section className="field-section" id="fields">
        <div className="section-heading">
          <div><div className="eyebrow">Field studies <span>06 / ongoing</span></div><h2>Made for real life.<br /><em>All of it.</em></h2></div>
          <p>Not another screen to manage. A capable companion shaped around ordinary moments, different needs, and every generation.</p>
        </div>
        <div className="filter-row" role="tablist" aria-label="Filter field studies">
          {filters.map((item) => (
            <button key={item} role="tab" aria-selected={filter === item} className={filter === item ? 'active' : ''} onClick={() => setFilter(item)}>
              {item}{item === 'All fields' && <span>{cases.length}</span>}
            </button>
          ))}
        </div>
        <div className="case-grid">
          {shown.map((item) => (
            <article className="case-card" key={item.id}>
              <div className="case-top"><span>{item.id}</span><span>{item.category}</span></div>
              <div className={`case-art ${item.art}`}><div className="crosshair" /><strong>{item.stat}</strong><span>{item.label}</span></div>
              <div className="case-body"><h3>{item.title}</h3><p>{item.text}</p><button onClick={enterDashboard}>Open in EMS <ArrowIcon size={16} /></button></div>
            </article>
          ))}
        </div>
      </section>

      <section className="principles" id="principles">
        <div className="principle-mark">M</div>
        <div><div className="eyebrow">Our measure</div><h2>Useful, understandable,<br />and quietly there.</h2></div>
        <div className="principle-list">
          <div><span>01</span><p>Technology should feel calm enough to trust.</p></div>
          <div><span>02</span><p>One considered product should welcome every age.</p></div>
          <div><span>03</span><p>Your view of the world always belongs to you.</p></div>
        </div>
      </section>

      <footer>
        <Logo compact /><p>Everything Made Smart.</p>
        <button onClick={enterDashboard}>Enter EMS dashboard <ArrowIcon /></button><span>© Minin 2025</span>
      </footer>
    </main>
  )
}
