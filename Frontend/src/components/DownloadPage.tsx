import { useState } from 'react'

const installerUrl = '/downloads/VisionaryNexusCompanion-Setup.exe'
const checksumUrl = '/downloads/VisionaryNexusCompanion-Setup.exe.sha256'

export default function DownloadPage() {
  const [copied, setCopied] = useState(false)

  async function copyChecksum() {
    try {
      const response = await fetch(checksumUrl)
      if (!response.ok) throw new Error('Checksum unavailable')
      const value = (await response.text()).trim().split(/\s+/)[0]
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  return (
    <main className="min-h-screen bg-black px-5 py-12 text-white">
      <div className="mx-auto flex min-h-[75vh] max-w-3xl flex-col justify-center">
        <a href="/" className="mb-12 inline-flex w-fit items-center gap-2 text-xs tracking-[0.18em] text-white/55 transition hover:text-white">
          <span aria-hidden="true">←</span> VISIONARY NEXUS
        </a>

        <div className="rounded-3xl border border-white/15 bg-white/[0.035] p-7 shadow-[0_24px_90px_rgba(255,255,255,0.04)] sm:p-10">
          <p className="mb-4 text-[10px] tracking-[0.35em] text-white/45">WINDOWS DESKTOP COMPANION</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">Make your PC part of Visionary Nexus.</h1>
          <p className="mt-5 max-w-2xl text-sm leading-7 text-white/60">
            Install the Windows Companion to let Visionary Nexus interact with supported desktop apps and browser tabs.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3 text-[11px] text-white/50">
            <span className="rounded-full border border-white/15 px-3 py-1.5">Version 3.8.0</span>
            <span className="rounded-full border border-white/15 px-3 py-1.5">Windows 10 / 11</span>
            <span className="rounded-full border border-white/15 px-3 py-1.5">45.2 MB</span>
          </div>

          <a
            href={installerUrl}
            download="VisionaryNexusCompanion-Setup.exe"
            className="mt-9 flex w-full items-center justify-center gap-3 rounded-xl bg-white px-6 py-4 text-sm font-semibold tracking-wide text-black transition hover:bg-white/85 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-4 focus:ring-offset-black sm:w-fit"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Download for Windows
          </a>

          <div className="mt-10 border-t border-white/10 pt-7">
            <h2 className="text-xs font-semibold tracking-[0.18em] text-white/80">INSTALLATION</h2>
            <ol className="mt-4 space-y-3 text-sm leading-6 text-white/55">
              <li><span className="mr-3 text-white">01</span> Open the downloaded setup file.</li>
              <li><span className="mr-3 text-white">02</span> Follow the Windows installer prompts.</li>
              <li><span className="mr-3 text-white">03</span> Open Visionary Nexus. The Companion can start with Windows; you can change this in Settings.</li>
            </ol>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
            <p className="text-[11px] leading-5 text-white/35">Installer integrity · SHA-256</p>
            <button type="button" onClick={() => void copyChecksum()} className="text-[11px] text-white/65 underline decoration-white/25 underline-offset-4 hover:text-white">
              {copied ? 'Checksum copied' : 'Copy checksum'}
            </button>
          </div>
        </div>

        <p className="mt-6 text-center text-[10px] tracking-wide text-white/30">
          Visionary Nexus · Windows Companion
        </p>
      </div>
    </main>
  )
}
