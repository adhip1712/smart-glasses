const windowsInstaller = 'https://github.com/adhip1712/smart-glasses/releases/download/v1.0.8/Minin-Setup.exe'
const androidInstaller = 'https://github.com/adhip1712/smart-glasses/releases/download/android-v1.0.3/app-release.apk'

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function DownloadPage() {
  return (
    <main className="min-h-screen bg-[#080d0a] px-5 py-12 text-white">
      <div className="mx-auto flex min-h-[75vh] max-w-4xl flex-col justify-center">
        <a href="/" className="mb-12 inline-flex w-fit items-center gap-2 text-xs tracking-[0.2em] text-white/55 transition hover:text-white">
          <span aria-hidden="true">←</span> MININ
        </a>

        <div className="mb-8">
          <p className="mb-4 text-[10px] tracking-[0.35em] text-emerald-200/55">OFFICIAL DOWNLOADS</p>
          <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">Get Minin.</h1>
          <p className="mt-5 max-w-2xl text-sm leading-7 text-white/60">
            Choose your device to install Minin. The Windows automation runtime is built into the desktop app;
            no separate Companion installer is required.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <section className="rounded-3xl border border-white/15 bg-white/[0.035] p-7 shadow-[0_24px_90px_rgba(255,255,255,0.04)] sm:p-9">
            <p className="text-[10px] tracking-[0.25em] text-white/45">WINDOWS DESKTOP</p>
            <h2 className="mt-3 text-2xl font-semibold">Minin for Windows</h2>
            <p className="mt-3 min-h-14 text-sm leading-6 text-white/55">Windows 10 and 11 · x64 · Version 1.0.8</p>
            <a href={windowsInstaller} className="mt-7 flex w-full items-center justify-center gap-3 rounded-xl bg-white px-5 py-4 text-sm font-semibold text-black transition hover:bg-emerald-100 focus:outline-none focus:ring-2 focus:ring-emerald-200">
              <DownloadIcon /> Download for Windows
            </a>
          </section>

          <section className="rounded-3xl border border-emerald-200/20 bg-emerald-200/[0.035] p-7 shadow-[0_24px_90px_rgba(110,231,183,0.05)] sm:p-9">
            <p className="text-[10px] tracking-[0.25em] text-emerald-100/55">ANDROID</p>
            <h2 className="mt-3 text-2xl font-semibold">Minin for Android</h2>
            <p className="mt-3 min-h-14 text-sm leading-6 text-white/55">Android · APK · Version 1.0.3</p>
            <a href={androidInstaller} className="mt-7 flex w-full items-center justify-center gap-3 rounded-xl bg-emerald-100 px-5 py-4 text-sm font-semibold text-[#07110b] transition hover:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-200">
              <DownloadIcon /> Download APK
            </a>
          </section>
        </div>

        <div className="mt-8 rounded-2xl border border-white/10 px-6 py-5 text-xs leading-6 text-white/45">
          <p className="font-semibold tracking-[0.16em] text-white/75">INSTALLATION</p>
          <p className="mt-2">Windows: open Minin-Setup.exe and follow the installer.</p>
          <p>Android: download the APK, open it, and approve installation when Android asks. Only install APKs you trust.</p>
          <p className="mt-3">Minin Windows automation is included in the desktop installer. Do not install the retired Windows Companion.</p>
        </div>

        <p className="mt-7 text-center text-[10px] tracking-[0.18em] text-white/25">MININ · OFFICIAL APP DOWNLOADS</p>
      </div>
    </main>
  )
}
