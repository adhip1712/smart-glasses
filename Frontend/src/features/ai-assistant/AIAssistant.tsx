import React, {
  useEffect,
  useRef,
  useState,
} from "react"

import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { apiFetch } from "../../services/api"
import { speakText, stopSpeaking } from "../../services/speech"
import { readMusicPreferenceConfig, resolveMusicServiceFromCommand } from "../../services/preferences"
import { parseMusicCommand } from "../../services/voiceMusic"
import { runUniversalAgentWorkflow } from "../../services/universalAgent"
import { executeAiWindowsAgent, executeUniversalAppCommand, executeWindowsUiCommand, getUniversalAppContext, rememberSuccessfulAppAction, setPreferredApp, type AppCategory } from "../../../../UniversalAppControl/frontend"

// =========================================================
// BROWSER SPEECH RECOGNITION TYPES
// =========================================================

declare global {
  interface Window {
    SpeechRecognition: any
    webkitSpeechRecognition: any
  }
}

// =========================================================
// TYPES
// =========================================================

type Message = {
  id: number
  role: "user" | "ai" | "assistant"
  content: string
}

type MessageDisplayMode = "compact" | "full" | "partial"

const getMessagePreview = (content: string, limit: number) => {
  const plain = content
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\x60{1,3}/g, "")
    .replace(/[#>*_~|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (plain.length <= limit) return plain
  return plain.slice(0, limit).trimEnd() + "…"
}

type ChatTab = {
  id: number
  title: string
}

type MusicTrack = {
  id?: string
  name?: string
  artist?: string
  album?: string
  duration?: number
  image?: string
  audio?: string
  url?: string
  genre?: string
  score?: number
  videoId?: string
  provider?: string
}

type MusicSearchResult = {
  tracks: MusicTrack[]
  needsConfirmation: boolean
  notice?: string
}

type YouTubeConnectionState =
  | "NOT_CONFIGURED"
  | "READY"
  | "ERROR"

type NavigationResult = {
  success?: boolean
  destination?: string
  distance_km?: number
  duration_minutes?: number
  steps?: Array<{
    instruction?: string
    type?: string
    modifier?: string
    distance_meters?: number
  }>
  message?: string
}

// =========================================================
// API
// =========================================================

// =========================================================
// COMPONENT
// =========================================================

const AIAssistant: React.FC<{ onNavigate?: (destination: string) => void }> = ({ onNavigate }) => {
  // =======================================================
  // CHAT STATE
  // =======================================================

  const [tabs, setTabs] = useState<ChatTab[]>([])
  const [activeTab, setActiveTab] = useState<number | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [messageDisplayModes, setMessageDisplayModes] = useState<Record<number, MessageDisplayMode>>({})
  const [input, setInput] = useState("")
  const [isThinking, setIsThinking] = useState(false)
  const [isListening, setIsListening] = useState(false)
  const [tabsLoading, setTabsLoading] = useState(true)
  // Keep a pending Sticky Notes request out of normal topic routing until its text is supplied.
  const [awaitingStickyNoteText, setAwaitingStickyNoteText] = useState(false)

  // =======================================================
  // MUSIC STATE
  // =======================================================

  const [musicPlaying, setMusicPlaying] = useState(false)
  const [youtubeConfigured, setYoutubeConfigured] = useState(false)
  const [musicProvider, setMusicProvider] = useState("none")
  const [youtubeStatus, setYoutubeStatus] =
    useState<YouTubeConnectionState>("NOT_CONFIGURED")
  const [youtubeError, setYoutubeError] = useState("")
  const [youtubePlayerReady, setYoutubePlayerReady] = useState(false)
  const [currentTrack, setCurrentTrack] =
    useState<MusicTrack | null>(null)

  const [musicTracks, setMusicTracks] =
    useState<MusicTrack[]>([])

  const [musicCurrentIndex, setMusicCurrentIndex] =
    useState(-1)

  // =======================================================
  // REFS
  // =======================================================

  const inputRef = useRef<HTMLTextAreaElement>(null)
  const focusInputIfVisible = () => {
    const input = inputRef.current
    if (input && input.getClientRects().length > 0) input.focus()
  }
  const [speechStatus, setSpeechStatus] = useState("Voice not tested")

  // Browser speech uses the laptop's selected audio output and preserves all
  // existing backend APIs. The test button provides a user-gesture unlock.
  const speakResponse = (value: string) => {
    const spokenText = value
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[#*_>|~]/g, " ")
      .replace(new RegExp(String.fromCharCode(96), "g"), " ")
      .replace(/\s+/g, " ")
      .trim()

    if (!spokenText) return
    // Keep the on-screen answer complete, but make spoken answers brief.
    const sentences = spokenText.match(/[^.!?]+[.!?]?/g) || [spokenText]
    const conciseSpeech = sentences.slice(0, 2).join(" ").trim().slice(0, 240)
    setSpeechStatus("Starting voice…")
    speakText(conciseSpeech, {
      onStart: () => setSpeechStatus("Speaking"),
      onEnd: () => setSpeechStatus("Voice ready"),
      onError: error => setSpeechStatus(`Speech error: ${error}`),
    })
  }
  const audioRef =
    useRef<HTMLAudioElement | null>(null)

  const youtubePlayerRef =
    useRef<any>(null)

  const youtubeApiReadyRef =
    useRef<Promise<void> | null>(null)

  const youtubePlayerContainerId =
    "visionary-youtube-player"

  const musicTracksRef =
    useRef<MusicTrack[]>([])

  const musicCurrentIndexRef =
    useRef(-1)

  // =======================================================
  // SHORT TITLE
  // =======================================================

  const createShortTitle = (text: string) => {
    const cleaned = text
      .replace(/\s+/g, " ")
      .trim()

    if (!cleaned) {
      return "New Chat"
    }

    if (cleaned.length <= 30) {
      return cleaned
    }

    return cleaned.slice(0, 27).trimEnd() + "..."
  }

  // Infer broad topics locally so unrelated prompts open separate chats.
  // Short follow-ups such as "how?", "why?" and "explain" intentionally
  // return null and stay in the current conversation.
  const inferTopic = (value: string): string | null => {
    const text = value.toLowerCase().replace(/[^a-z0-9+*/×÷.-]+/g, " ").trim()
    if (!text || /^(how|why|what do you mean|explain|tell me more|continue|and then|example|give an example|can you explain|what about)\??$/.test(text)) {
      return null
    }

    const rules: Array<[string, RegExp]> = [
      ["math", /\b(math|mathematics|calculate|calculation|equation|algebra|geometry|fraction|percentage|multiply|multiplication|divide|addition|subtract|square root|\d+\s*[x×*÷/]\s*\d+|\d+\s*[+\-]\s*\d+)\b/i],
      ["ai", /\b(ai|artificial intelligence|machine learning|neural network|large language model|chatgpt|llm)\b/i],
      ["coding", /\b(code|coding|programming|python|javascript|typescript|react|fastapi|api|debug|bug|compiler|database|sql|github|git)\b/i],
      ["weather", /\b(weather|temperature|forecast|rain|humidity)\b/i],
      ["navigation", /\b(navigate|navigation|directions|route|map|distance|how do i get to|take me to)\b/i],
      ["music", /\b(music|song|singer|album|playlist|apple music|youtube music|play track)\b/i],
      ["science", /\b(science|physics|chemistry|biology|force|energy|atom|molecule|electricity|gravity|photosynthesis)\b/i],
      ["history", /\b(history|historical|revolution|empire|maratha|peshwa|renaissance|french revolution|gandhi|independence)\b/i],
      ["geography", /\b(geography|country|capital|continent|river|mountain|climate|population|map)\b/i],
      ["english", /\b(english|grammar|essay|poem|poetry|literature|synonym|antonym|pronunciation|meaning of)\b/i],
      ["school", /\b(homework|exam|textbook|class 8|grade 8|worksheet|question paper|mcq|syllabus)\b/i],
      ["sports", /\b(football|soccer|cricket|basketball|tennis|player|team|match|boots)\b/i],
      ["travel", /\b(travel|trip|hotel|flight|scuba|diving|tourism|vacation|dam(an|a)n|diu)\b/i],
      ["food", /\b(food|recipe|cook|cooking|restaurant|lunch|dinner|breakfast|ingredients)\b/i],
    ]

    for (const [topic, pattern] of rules) {
      if (pattern.test(text)) return topic
    }

    if (/^\d+(?:\s*[x×*÷/+\-]\s*\d+)+$/.test(text)) return "math"
    if (/^(what is|who is|where is|when did|define)\s+.+/.test(text)) {
      const subject = text.replace(/^(what is|who is|where is|when did|define)\s+/, "").split(" ").slice(0, 3).join(" ")
      return subject || null
    }
    return null
  }

  const firstUserPrompt = (items: Message[]) =>
    items.find(item => item.role === "user")?.content || ""

  // ReactMarkdown does not render LaTeX math by itself. Convert common
  // math commands to readable Unicode before Markdown parsing, while leaving
  // fenced code examples untouched.
  const formatAssistantMath = (content: string): string =>
    content
      .split(/(```[\s\S]*?```)/g)
      .map((part, index) => {
        if (index % 2 === 1) return part

        return part
          .replace(/\\times\b/g, "\u00D7")
          .replace(/\\div\b/g, "\u00F7")
          .replace(/\\cdot\b/g, "\u00B7")
          .replace(/\\pm\b/g, "\u00B1")
          .replace(/\\leq?\b/g, "\u2264")
          .replace(/\\geq?\b/g, "\u2265")
          .replace(/\\neq\b/g, "\u2260")
          .replace(/\\approx\b/g, "\u2248")
          .replace(/\\infty\b/g, "\u221E")
          .replace(/\\sqrt\s*\{([^{}]+)\}/g, "\u221A($1)")
          .replace(/\\left\b/g, "")
          .replace(/\\right\b/g, "")
          .replace(/\\[([]/g, "")
          .replace(/\\[)\]]/g, "")
          .replace(/\$([^$\n]+)\$/g, "$1")
      })
      .join("")

  // =======================================================
  // LOAD TABS
  // =======================================================

  const loadTabs = async () => {
    try {
      setTabsLoading(true)

      const response = await apiFetch(
        `/api/conversations`
      )

      if (!response.ok) {
        throw new Error(
          `Failed to load conversations: ${response.status}`
        )
      }

      const data = await response.json()

      const conversations = Array.isArray(data)
        ? data
        : data.conversations || []

      const loadedTabs: ChatTab[] =
        conversations.map((conversation: any) => ({
          id: conversation.id,
          title: conversation.title || "New Chat",
        }))

      setTabs(loadedTabs)

      const savedTab =
        localStorage.getItem("visionary_active_tab")

      const savedTabId =
        savedTab ? Number(savedTab) : null

      const savedExists =
        savedTabId !== null &&
        loadedTabs.some(
          tab => tab.id === savedTabId
        )

      if (savedExists) {
        setActiveTab(savedTabId)
        await loadMessages(savedTabId!)
      } else if (loadedTabs.length > 0) {
        const firstTab = loadedTabs[0]

        setActiveTab(firstTab.id)

        localStorage.setItem(
          "visionary_active_tab",
          String(firstTab.id)
        )

        await loadMessages(firstTab.id)
      } else {
        await createNewTab()
      }
    } catch (error) {
      console.error(
        "Failed to load tabs:",
        error
      )
      const reason = error instanceof Error ? error.message : "Check your sign-in and backend connection."
      addLocalMessage("I couldn't load your chats. " + reason)
    } finally {
      setTabsLoading(false)
    }
  }

  // =======================================================
  // CREATE NEW TAB
  // =======================================================

  const createNewTab = async () => {
    try {
      const response = await apiFetch(
        `/api/conversations`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title: "New Chat",
          }),
        }
      )

      if (!response.ok) {
        throw new Error(
          `Failed to create chat: ${response.status}`
        )
      }

      const data = await response.json()

      if (data.success === false) {
        throw new Error(
          data.message ||
          "Failed to create chat"
        )
      }

      const newTab: ChatTab = {
        id: data.id,
        title: data.title || "New Chat",
      }

      setTabs(previous => [
        ...previous,
        newTab,
      ])

      setActiveTab(newTab.id)

      localStorage.setItem(
        "visionary_active_tab",
        String(newTab.id)
      )

      setMessages([])

      setTimeout(() => {
        focusInputIfVisible()
      }, 100)

      return newTab.id
    } catch (error) {
      console.error(
        "Failed to create chat:",
        error
      )
      const reason = error instanceof Error ? error.message : "Check your sign-in and backend connection."
      addLocalMessage("I couldn't create a new chat. " + reason)

      return null
    }
  }

  // =======================================================
  // LOAD MESSAGES
  // =======================================================

  const loadMessages = async (
    conversationId: number
  ) => {
    try {
      const response = await apiFetch(
        `/api/conversations/${conversationId}/messages`
      )

      if (!response.ok) {
        throw new Error(
          `Failed to load messages: ${response.status}`
        )
      }

      const data = await response.json()

      const rawMessages = Array.isArray(data)
        ? data
        : data.messages || []

      const loadedMessages: Message[] =
        rawMessages.map((message: any) => ({
          id: message.id,
          role:
            message.role === "assistant" ||
            message.role === "ai"
              ? "ai"
              : "user",
          content: message.content,
        }))

      setMessages(loadedMessages)
    } catch (error) {
      console.error(
        "Failed to load messages:",
        error
      )

      setMessages([])
    }
  }

  // =======================================================
  // SWITCH TAB
  // =======================================================

  const switchTab = async (
    conversationId: number
  ) => {
    if (conversationId === activeTab) {
      return
    }

    setActiveTab(conversationId)

    localStorage.setItem(
      "visionary_active_tab",
      String(conversationId)
    )

    setMessages([])

    await loadMessages(conversationId)

    setTimeout(() => {
      focusInputIfVisible()
    }, 100)
  }

  // =======================================================
  // DELETE TAB
  // =======================================================

  const deleteTab = async (
    conversationId: number
  ) => {
    try {
      const response = await apiFetch(
        `/api/conversations/${conversationId}`,
        {
          method: "DELETE",
        }
      )

      const data = await response.json()

      if (!response.ok || !data.success) {
        throw new Error(
          data.message ||
          "Failed to delete chat"
        )
      }

      const deletedIndex = tabs.findIndex(
        tab => tab.id === conversationId
      )

      const remainingTabs = tabs.filter(
        tab => tab.id !== conversationId
      )

      setTabs(remainingTabs)

      if (conversationId === activeTab) {
        if (remainingTabs.length > 0) {
          const newIndex = Math.min(
            deletedIndex,
            remainingTabs.length - 1
          )

          const newActiveTab =
            remainingTabs[
              Math.max(0, newIndex)
            ]

          setActiveTab(newActiveTab.id)

          localStorage.setItem(
            "visionary_active_tab",
            String(newActiveTab.id)
          )

          await loadMessages(
            newActiveTab.id
          )
        } else {
          setActiveTab(null)
          setMessages([])

          localStorage.removeItem(
            "visionary_active_tab"
          )

          await createNewTab()
        }
      }
    } catch (error) {
      console.error(
        "Failed to delete tab:",
        error
      )
    }
  }

  // =======================================================
  // TAB COMMANDS
  // =======================================================

  const handleTabCommand = (
    command: string
  ): boolean => {
    let text = command
      .trim()
      .toLowerCase()
      .replace(/[?.!,]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()

    if (!text) {
      return false
    }

    text = text
      .replace(/^can you\s+/, "")
      .replace(/^can u\s+/, "")
      .replace(/^could you\s+/, "")
      .replace(/^could u\s+/, "")
      .replace(/^please\s+/, "")
      .trim()

    // -------------------------------------------------------
    // DELETE
    // -------------------------------------------------------

    if (
      text === "delete tab" ||
      text === "delete this tab" ||
      text === "delete current tab" ||
      text === "delete chat" ||
      text === "delete this chat" ||
      text === "delete current chat" ||
      text === "remove tab" ||
      text === "remove this tab" ||
      text === "remove current tab" ||
      text === "remove chat" ||
      text === "remove this chat" ||
      text === "remove current chat" ||
      text === "close tab" ||
      text === "close this tab" ||
      text === "close chat" ||
      text === "close this chat"
    ) {
      if (activeTab !== null) {
        void deleteTab(activeTab)
      }

      return true
    }

    // -------------------------------------------------------
    // NEW CHAT
    // -------------------------------------------------------

    if (
      text === "new chat" ||
      text === "new tab" ||
      text === "create new chat" ||
      text === "create new tab" ||
      text === "start new chat" ||
      text === "start a new chat"
    ) {
      void createNewTab()
      return true
    }

    // -------------------------------------------------------
    // NEXT TAB
    // -------------------------------------------------------

    if (
      text === "next tab" ||
      text === "next chat" ||
      text === "go to next tab" ||
      text === "switch to next tab"
    ) {
      if (tabs.length === 0) {
        return true
      }

      const currentIndex =
        tabs.findIndex(
          tab => tab.id === activeTab
        )

      const nextIndex =
        currentIndex === -1
          ? 0
          : (currentIndex + 1) % tabs.length

      void switchTab(
        tabs[nextIndex].id
      )

      return true
    }

    // -------------------------------------------------------
    // PREVIOUS TAB
    // -------------------------------------------------------

    if (
      text === "previous tab" ||
      text === "previous chat" ||
      text === "last tab" ||
      text === "go to previous tab" ||
      text === "switch to previous tab"
    ) {
      if (tabs.length === 0) {
        return true
      }

      const currentIndex =
        tabs.findIndex(
          tab => tab.id === activeTab
        )

      const previousIndex =
        currentIndex <= 0
          ? tabs.length - 1
          : currentIndex - 1

      void switchTab(
        tabs[previousIndex].id
      )

      return true
    }

    // -------------------------------------------------------
    // NUMBERED TAB
    // -------------------------------------------------------

    const numberMatch = text.match(
      /^(?:switch to|go to|open)\s+(?:chat|tab)\s+(\d+)$/
    )

    if (numberMatch) {
      const number = Number(
        numberMatch[1]
      )

      const target =
        tabs[number - 1]

      if (target) {
        void switchTab(target.id)
      }

      return true
    }

    // -------------------------------------------------------
    // SHORT NUMBER
    // -------------------------------------------------------

    const shortNumberMatch = text.match(
      /^(?:chat|tab)\s+(\d+)$/
    )

    if (shortNumberMatch) {
      const number = Number(
        shortNumberMatch[1]
      )

      const target =
        tabs[number - 1]

      if (target) {
        void switchTab(target.id)
      }

      return true
    }

    // -------------------------------------------------------
    // TITLE SEARCH
    // -------------------------------------------------------

    let search = text

    search = search.replace(
      /^switch\s+to\s+/,
      ""
    )

    search = search.replace(
      /^go\s+to\s+/,
      ""
    )

    search = search.replace(
      /^open\s+/,
      ""
    )

    search = search.replace(
      /^the\s+/,
      ""
    )

    search = search.replace(
      /^tab\s+/,
      ""
    )

    search = search.replace(
      /^chat\s+/,
      ""
    )

    search = search.replace(
      /\s+(?:tab|chat)$/,
      ""
    )

    search = search.trim()

    const isSwitchCommand =
      text.startsWith("switch ") ||
      text.startsWith("go ") ||
      text.startsWith("open ")

    if (
      isSwitchCommand &&
      search
    ) {
      let target: ChatTab | undefined

      target = tabs.find(
        tab =>
          tab.title
            .toLowerCase()
            .trim() === search
      )

      if (!target) {
        target = tabs.find(
          tab =>
            tab.title
              .toLowerCase()
              .includes(search)
        )
      }

      if (!target) {
        target = tabs.find(
          tab =>
            search.includes(
              tab.title
                .toLowerCase()
                .replace(/\.{3}$/, "")
                .trim()
            )
        )
      }

      if (target) {
        void switchTab(target.id)
      }

      return true
    }

    return false
  }

  // =======================================================
  // LOCAL MESSAGE
  // =======================================================

  const addLocalMessage = (
    content: string
  ) => {
    setMessages(previous => [
      ...previous,
      {
        id:
          Date.now() +
          Math.random(),
        role: "ai",
        content,
      },
    ])
    // Local Windows/website actions were previously silent because only
    // generated chat replies passed through speakResponse.
    speakResponse(content)
  }

  // =======================================================
  // AUDIO SETUP
  // =======================================================

  const setupAudio = () => {
    if (audioRef.current) {
      return audioRef.current
    }

    const audio = new Audio()

    audio.preload = "auto"

    audio.onplay = () => {
      setMusicPlaying(true)
    }

    audio.onpause = () => {
      setMusicPlaying(false)
    }

    audio.onended = () => {
      const endedTrack = musicTracksRef.current[musicCurrentIndexRef.current]
      setMusicPlaying(false)

      // iTunes only supplies a preview clip. Do not silently skip to another
      // song when that preview ends, because it looks like playback was cut off.
      if (endedTrack?.provider === "apple-itunes") {
        addLocalMessage("The Apple catalogue preview has ended. Full-length playback is not available from this preview source.")
        return
      }

      void playNextTrack()
    }

    audio.onerror = () => {
      setMusicPlaying(false)

      console.error(
        "Music playback error."
      )
    }

    audioRef.current = audio

    return audio
  }

  // =======================================================
  // YOUTUBE STATUS
  // =======================================================

  const getYoutubeStatusLabel = () => {
    if (youtubeStatus === "ERROR") {
      return youtubeError || "Music provider unavailable."
    }
    if (musicProvider === "audius") return "Audius · free full-track streaming"
    if (musicProvider === "apple-itunes") return "Apple catalogue · preview clips"
    if (musicProvider === "navidrome") return "Navidrome · full-track library"
    if (musicProvider === "mock") return "Demo music mode"
    if (musicProvider === "youtube" && youtubeStatus === "READY") return "YouTube playback ready"
    return "Music provider not configured"
  }

  const loadYouTubeIframeApi = async () => {
    if (typeof window === "undefined") {
      throw new Error("YouTube playback is only available in the browser.")
    }

    if ((window as any).YT && (window as any).YT.Player) {
      return
    }

    if (!youtubeApiReadyRef.current) {
      youtubeApiReadyRef.current = new Promise<void>((resolve, reject) => {
        const existingScript = document.querySelector(
          "script[src*='youtube.com/iframe_api']"
        ) as HTMLScriptElement | null

        if (existingScript) {
          existingScript.addEventListener("load", () => resolve(), { once: true })
          existingScript.addEventListener("error", () => reject(new Error("Could not load the YouTube IFrame API.")), { once: true })
          return
        }

        const script = document.createElement("script")
        script.src = "https://www.youtube.com/iframe_api"
        script.async = true
        ;(window as any).onYouTubeIframeAPIReady = () => resolve()
        script.onerror = () => reject(new Error("Could not load the YouTube IFrame API."))
        document.head.appendChild(script)
      })
    }

    await youtubeApiReadyRef.current
  }

  const ensureYoutubePlayer = async () => {
    await loadYouTubeIframeApi()

    if (youtubePlayerRef.current) {
      return youtubePlayerRef.current
    }

    let playerHost = document.getElementById(youtubePlayerContainerId) as HTMLDivElement | null

    if (!playerHost) {
      playerHost = document.createElement("div")
      playerHost.id = youtubePlayerContainerId
      // YouTube's IFrame player requires a viewport of at least 200x200.
      // A display:none / 0x0 player can stop playback shortly after starting.
      // Keep it off-screen but valid-sized so audio can continue normally.
      playerHost.style.position = "fixed"
      playerHost.style.left = "-10000px"
      playerHost.style.top = "0"
      playerHost.style.width = "200px"
      playerHost.style.height = "200px"
      playerHost.style.opacity = "0"
      playerHost.style.pointerEvents = "none"
      document.body.appendChild(playerHost)
    }

    youtubePlayerRef.current = new (window as any).YT.Player(playerHost.id, {
      height: "200",
      width: "200",
      playerVars: {
        playsinline: 1,
        rel: 0,
      },
      events: {
        onReady: () => {
          setYoutubeConfigured(true)
          setYoutubeStatus("READY")
          setYoutubePlayerReady(true)
        },
        onStateChange: (event: any) => {
          const state = event.data
          const YT = (window as any).YT

          if (state === YT.PlayerState.PLAYING) {
            setMusicPlaying(true)
          } else if (
            state === YT.PlayerState.PAUSED ||
            state === YT.PlayerState.ENDED ||
            state === YT.PlayerState.UNSTARTED
          ) {
            setMusicPlaying(false)
          }
        },
        onError: () => {
          setMusicPlaying(false)
          setYoutubeStatus("ERROR")
          setYoutubeError("The selected YouTube video cannot be played in the embedded player.")
        },
      },
    })

    return youtubePlayerRef.current
  }

  const checkYoutubeConfig = async () => {
    try {
      const response = await apiFetch(`/api/music/config`)
      const data = await response.json()

      if (!response.ok || !data.success || !data.configured) {
        setYoutubeConfigured(false)
        setMusicProvider("none")
        setYoutubeStatus("NOT_CONFIGURED")
        setYoutubeError(data.message || "Music provider is not configured.")
        return
      }

      const provider = String(data.provider || "none").toLowerCase()
      setMusicProvider(provider)
      setYoutubeConfigured(provider === "youtube")
      setYoutubeStatus("READY")
      setYoutubeError("")
    } catch (error) {
      console.error("YOUTUBE CONFIG CHECK FAILED:", error)
      setYoutubeConfigured(false)
      setYoutubeStatus("ERROR")
      setYoutubeError("Unable to check the YouTube music configuration.")
    }
  }

  const playYoutubeTrack = async (
    track: MusicTrack,
    index: number,
    tracks: MusicTrack[]
  ) => {
    if (!track.videoId) {
      throw new Error("This YouTube result is not playable in the embedded player.")
    }

    const player = await ensureYoutubePlayer()

    if (!player || !player.loadVideoById) {
      throw new Error("YouTube playback is not available in this browser.")
    }

    updateMusicQueue(tracks, index)
    setCurrentTrack(track)
    setMusicPlaying(false)

    try {
      player.loadVideoById(track.videoId)
      addLocalMessage(
        `Loading **${track.name || "Unknown track"}** by **${track.artist || "Unknown artist"}** on YouTube.`
      )

      window.setTimeout(() => {
        try {
          player.playVideo()
        } catch {
          // Let the browser handle gesture-based playback rules.
        }
      }, 200)
    } catch (error) {
      console.error("YOUTUBE PLAY FAILED:", error)
      throw new Error("YouTube playback requires a user gesture. Click the page and try again.")
    }
  }

  // =======================================================
  // SEARCH MUSIC
  // =======================================================

  const searchMusic = async (
    query: string
  ): Promise<MusicSearchResult> => {
    const response = await apiFetch(
      `/api/music/search`,
      {
        method: "POST",
        headers: {
          "Content-Type":
            "application/json",
        },
        body: JSON.stringify({
          query,
        }),
      }
    )

    const data = await response.json()

    if (!response.ok) {
      throw new Error(
        data.message ||
        data.detail ||
        "Music search failed."
      )
    }

    if (data.success === false) {
      throw new Error(
        data.message ||
        "Music search failed."
      )
    }

    return {
      tracks: Array.isArray(data.tracks) ? data.tracks : [],
      needsConfirmation: Boolean(data.needs_confirmation),
      notice: typeof data.notice === "string" ? data.notice : undefined,
    }
  }

  // =======================================================
  // UPDATE MUSIC QUEUE
  // =======================================================

  const updateMusicQueue = (
    tracks: MusicTrack[],
    index: number
  ) => {
    musicTracksRef.current = tracks

    musicCurrentIndexRef.current =
      index

    setMusicTracks(tracks)

    setMusicCurrentIndex(index)
  }

  // =======================================================
  // PLAY TRACK
  // =======================================================

  const playTrack = async (
    track: MusicTrack,
    index: number,
    tracks: MusicTrack[],
    prefix = "Playing"
  ) => {
    if (!track.audio) {
      throw new Error(
        "This track does not have a playable preview."
      )
    }

    const audio = setupAudio()

    audio.pause()

    try {
      audio.currentTime = 0
    } catch {
      // Ignore
    }

    audio.src = track.audio

    audio.load()

    updateMusicQueue(
      tracks,
      index
    )

    setCurrentTrack(track)

    try {
      await audio.play()
    } catch (error) {
      console.error(
        "Audio play error:",
        error
      )

      throw new Error(
        "The browser blocked audio playback. Click the page once and try again."
      )
    }

    addLocalMessage(
      `${prefix} **${
        track.name ||
        "Unknown track"
      }** by **${
        track.artist ||
        "Unknown artist"
      }**.`
    )
  }

  // =======================================================
  // PLAY MUSIC SONG
  // =======================================================

  const playMusicSong = async (
    query: string
  ) => {
    const cleanQuery =
      query.trim()

    if (!cleanQuery) {
      addLocalMessage(
        "Tell me which song you want to play."
      )

      return
    }

    setIsThinking(true)

    try {
      console.log(
        "MUSIC SEARCH:",
        cleanQuery
      )

      const searchResult =
        await searchMusic(
          cleanQuery
        )
      const tracks = searchResult.tracks

      console.log(
        "MUSIC RESULTS:",
        searchResult
      )

      if (searchResult.needsConfirmation) {
        const suggestions = tracks.slice(0, 5).map((candidate, index) =>
          `${index + 1}. ${candidate.name || "Untitled"} â€” ${candidate.artist || "Unknown artist"}`
        ).join("\n")
        addLocalMessage(
          `${searchResult.notice || "I couldn't identify the exact song."}\n\n${suggestions}\n\nTell me the exact title or artist and Iâ€™ll play that match.`
        )
        return
      }

      if (tracks.length === 0) {
        addLocalMessage(
          `I couldn't find a playable result for "${cleanQuery}".`
        )
        return
      }

      const playableTracks = tracks.filter(track => Boolean(track.videoId || track.audio))
      if (playableTracks.length === 0) {
        addLocalMessage(`I found "${cleanQuery}", but the provider returned no playable audio.`)
        return
      }

      // Don't auto-play a merely related result. The requested song title and,
      // when supplied, artist must be represented in the result metadata.
      const ignoredWords = new Set(["play", "please", "song", "music", "track", "the", "a", "an", "by", "on", "for", "me"])
      const artistMatch = cleanQuery.match(/\bby\s+(.+)$/i)
      const titleQuery = artistMatch ? cleanQuery.slice(0, artistMatch.index).trim() : cleanQuery
      const requestedTitleTokens = titleQuery.toLowerCase().match(/[a-z0-9]+/g)?.filter(token => !ignoredWords.has(token)) || []
      const requestedArtistTokens = artistMatch
        ? (artistMatch[1].toLowerCase().match(/[a-z0-9]+/g)?.filter(token => !ignoredWords.has(token)) || [])
        : []
      const requestedTokens = [...requestedTitleTokens, ...requestedArtistTokens]
      const matchingTracks = playableTracks.filter(candidate => {
        const titleTokens = new Set((candidate.name || "").toLowerCase().match(/[a-z0-9]+/g) || [])
        const artistTokens = new Set((candidate.artist || "").toLowerCase().match(/[a-z0-9]+/g) || [])
        if (requestedArtistTokens.length > 0) {
          return requestedTitleTokens.every(token => titleTokens.has(token)) &&
            requestedArtistTokens.every(token => artistTokens.has(token))
        }
        return requestedTitleTokens.every(token => titleTokens.has(token)) ||
          requestedTitleTokens.every(token => artistTokens.has(token))
      })

      if (requestedTokens.length > 0 && matchingTracks.length === 0) {
        addLocalMessage(
          `I found related results for "${cleanQuery}", but none matched the requested title and artist closely enough. I won't play an unrelated track. Try adding the exact artist or song title.`
        )
        return
      }

      const selectedTracks = matchingTracks.length ? matchingTracks : playableTracks
      const track = selectedTracks[0]
      if (track.videoId) {
        if (!youtubeConfigured) {
          addLocalMessage("This result needs the YouTube provider, but it is not configured.")
          return
        }
        await playYoutubeTrack(track, 0, selectedTracks)
        return
      }

      if (track.audio) {
        const isPreview = track.provider === "apple-itunes"
        await playTrack(track, 0, selectedTracks, isPreview ? "Playing preview:" : "Playing:")
        if (isPreview) {
          const fullTrackLink = track.url ? ` [Open the full track in Apple Music](${track.url})` : ""
          addLocalMessage(`Apple's iTunes catalogue only provides a short preview here, so it may stop after about 20â€“30 seconds. Full-length playback requires a streaming source or subscription.${fullTrackLink}`)
        }
        return
      }
    } catch (error) {
      console.error(
        "MUSIC PLAY FAILED:",
        error
      )

      addLocalMessage(
        error instanceof Error
          ? error.message
          : "Music playback failed."
      )
    } finally {
      setIsThinking(false)
    }
  }

  // =======================================================
  // PAUSE
  // =======================================================

  const pauseMusic = () => {
    const youtubePlayer = youtubePlayerRef.current

    if (youtubePlayer && typeof youtubePlayer.pauseVideo === "function") {
      youtubePlayer.pauseVideo()
      addLocalMessage("Music paused.")
      return
    }

    const audio =
      audioRef.current

    if (
      !audio ||
      !currentTrack
    ) {
      addLocalMessage(
        "No music is currently loaded."
      )

      return
    }

    if (audio.paused) {
      addLocalMessage(
        "Music is already paused."
      )

      return
    }

    audio.pause()

    addLocalMessage(
      "Music paused."
    )
  }

  // =======================================================
  // RESUME
  // =======================================================

  const resumeMusic = async () => {
    const youtubePlayer = youtubePlayerRef.current

    if (youtubePlayer && typeof youtubePlayer.playVideo === "function") {
      try {
        youtubePlayer.playVideo()
        addLocalMessage(
          `Resumed **${currentTrack?.name || "music"}**.`
        )
        return
      } catch (error) {
        console.error(
          "YOUTUBE RESUME FAILED:",
          error
        )
      }
    }

    const audio =
      audioRef.current

    if (
      !audio ||
      !currentTrack
    ) {
      addLocalMessage(
        "There is no music to resume."
      )

      return
    }

    try {
      await audio.play()

      addLocalMessage(
        `Resumed **${currentTrack.name || "music"}**.`
      )
    } catch (error) {
      console.error(
        "RESUME FAILED:",
        error
      )

      addLocalMessage(
        "I couldn't resume the music."
      )
    }
  }

  // =======================================================
  // NEXT TRACK
  // =======================================================

  const playNextTrack = async () => {
    const tracks =
      musicTracksRef.current

    const currentIndex =
      musicCurrentIndexRef.current

    if (tracks.length === 0) {
      addLocalMessage(
        "There is no music queue."
      )

      return
    }

    const nextIndex =
      currentIndex < 0
        ? 0
        : (currentIndex + 1) % tracks.length

    const track =
      tracks[nextIndex]

    if (!track) {
      addLocalMessage(
        "There is no next track in the queue."
      )
      return
    }

    if (youtubeConfigured && track.videoId) {
      try {
        await playYoutubeTrack(track, nextIndex, tracks)
        return
      } catch (error) {
        console.error("NEXT YOUTUBE TRACK FAILED:", error)
      }
    }

    if (!track.audio) {
      addLocalMessage(
        "The next track is not playable in the current player."
      )

      return
    }

    try {
      await playTrack(
        track,
        nextIndex,
        tracks,
        "Playing next:"
      )
    } catch (error) {
      console.error(
        "NEXT TRACK FAILED:",
        error
      )

      addLocalMessage(
        "I couldn't play the next track."
      )
    }
  }

  // =======================================================
  // PREVIOUS TRACK
  // =======================================================

  const playPreviousTrack = async () => {
    const tracks =
      musicTracksRef.current

    const currentIndex =
      musicCurrentIndexRef.current

    if (tracks.length === 0) {
      addLocalMessage(
        "There is no music queue."
      )

      return
    }

    const previousIndex =
      currentIndex <= 0
        ? tracks.length - 1
        : currentIndex - 1

    const track =
      tracks[previousIndex]

    if (!track) {
      addLocalMessage(
        "There is no previous track in the queue."
      )
      return
    }

    if (youtubeConfigured && track.videoId) {
      try {
        await playYoutubeTrack(track, previousIndex, tracks)
        return
      } catch (error) {
        console.error("PREVIOUS YOUTUBE TRACK FAILED:", error)
      }
    }

    if (!track.audio) {
      addLocalMessage(
        "The previous track is not playable in the current player."
      )

      return
    }

    try {
      await playTrack(
        track,
        previousIndex,
        tracks,
        "Playing previous:"
      )
    } catch (error) {
      console.error(
        "PREVIOUS TRACK FAILED:",
        error
      )

      addLocalMessage(
        "I couldn't play the previous track."
      )
    }
  }
  // =======================================================
  // NAVIGATION
  // =======================================================

  const getNavigation = async (destination: string) => {
    const safeDestination = destination.trim()
    if (!safeDestination) {
      addLocalMessage("I couldn't find that destination.")
      return
    }

    setIsThinking(true)
    try {
      const url = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(safeDestination)
      const response = await fetch("http://127.0.0.1:8765/open-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || "The Windows companion could not open Google Maps.")
      }
      addLocalMessage("Opened Google Maps directions to " + safeDestination + ". Google Maps will use your current location when available.")
    } catch (error) {
      addLocalMessage("I couldn't open Google Maps directions. " + (error instanceof Error ? error.message : "Check the Windows companion."))
    } finally {
      setIsThinking(false)
    }
  }

  // =======================================================
  // WEATHER
  // =======================================================

  const getWeather = async (
    city: string
  ) => {
    setIsThinking(true)

    try {
      const response = await apiFetch(
        `/api/weather/${encodeURIComponent(
          city
        )}`
      )

      const data =
        await response.json()

      if (!response.ok) {
        throw new Error(
          data.message ||
          data.detail ||
          "Weather request failed."
        )
      }

      if (data.success === false) {
        throw new Error(
          data.message ||
          "Weather request failed."
        )
      }

      const temperature =
        data.temperature_c ??
        "unknown"

      const condition =
        data.condition ||
        "unknown"

      let weatherText =
        `### Weather in ${
          data.location ||
          city
        }\n\n`

      weatherText +=
        `**Temperature:** ${temperature}°C\n\n`

      weatherText +=
        `**Condition:** ${condition}`

      if (
        data.humidity !== undefined
      ) {
        weatherText +=
          `\n\n**Humidity:** ${data.humidity}%`
      }

      if (
        data.wind_kph !== undefined
      ) {
        weatherText +=
          `\n\n**Wind:** ${data.wind_kph} km/h`
      }

      addLocalMessage(
        weatherText
      )
    } catch (error) {
      console.error(
        "WEATHER REQUEST FAILED:",
        error
      )

      addLocalMessage(
        error instanceof Error
          ? error.message
          : "Weather request failed."
      )
    } finally {
      setIsThinking(false)
    }
  }

  // =======================================================
  // SPECIAL COMMAND ROUTER
  // =======================================================

  const handleSpecialCommand =
    async (
      command: string
    ): Promise<boolean> => {
      const executeSpotifyCommand = async (action: string, query = "", serviceOverride?: string): Promise<boolean> => {
        const preferred = serviceOverride || readMusicPreferenceConfig().service
        if (preferred.toLowerCase() !== "spotify") {
          const controls = ["pause", "stop", "resume", "next", "previous"]
          if (controls.includes(action)) {
            const answer = preferred + " is your saved music app, but its playback controls are not integrated yet."
            addLocalMessage(answer); speakResponse(answer); return true
          }
          const key = preferred.toLowerCase()
          const bases: Record<string, string> = {
            youtube: "https://www.youtube.com/results?search_query=",
            "youtube music": "https://music.youtube.com/search?q=",
            "apple music": "https://music.apple.com/us/search?term=",
            soundcloud: "https://soundcloud.com/search/sounds?q=",
          }
          const homes: Record<string, string> = {
            youtube: "https://www.youtube.com/",
            "youtube music": "https://music.youtube.com/",
            "apple music": "https://music.apple.com/",
            soundcloud: "https://soundcloud.com/",
          }
          if (!bases[key]) {
            const answer = preferred + " is saved as your music app, but it does not have a working Visionary Nexus adapter yet."
            addLocalMessage(answer); speakResponse(answer); return true
          }
          try {
            const url = action === "open" || !query ? homes[key] : bases[key] + encodeURIComponent(query)
            const response = await fetch("http://127.0.0.1:8765/open-url", {
              method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }),
            })
            const result = await response.json().catch(() => null)
            if (!response.ok || !result?.success) throw new Error(result?.error || "The Windows companion could not open the music app.")
            if (action === "play") {
              // Use Windows Companion UI Automation to look for a real, visible Play control.
              // Never claim playback merely because the search page opened.
              await new Promise(resolve => window.setTimeout(resolve, 1400))
              const windowsResponse = await fetch("http://127.0.0.1:8765/windows")
              const windowsData = await windowsResponse.json().catch(() => null)
              const host = new URL(url).hostname.replace(/^www\\./, "").toLowerCase()
              const candidates = (Array.isArray(windowsData?.windows) ? windowsData.windows : [])
                .filter((item: any) => String(item.title || "").toLowerCase().includes(host.split(".")[0]))
              if (candidates.length === 1) {
                const inspectedResponse = await fetch("http://127.0.0.1:8765/ui/inspect", {
                  method: "POST", headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ window_id: candidates[0].window_id }),
                })
                const inspected = await inspectedResponse.json().catch(() => null)
                const playControls = (Array.isArray(inspected?.controls) ? inspected.controls : [])
                  .filter((control: any) => control.enabled && control.control_type === "Button" &&
                    /^(play|play all|listen|listen now|shuffle play)$/i.test(String(control.name || "").trim()))
                if (playControls.length === 1) {
                  const clicked = await fetch("http://127.0.0.1:8765/ui/action", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      window_id: candidates[0].window_id, action: "click",
                      control_name: playControls[0].name, control_type: playControls[0].control_type,
                      automation_id: playControls[0].automation_id,
                    }),
                  })
                  const clickResult = await clicked.json().catch(() => null)
                  if (clicked.ok && clickResult?.success) {
                    await new Promise(resolve => window.setTimeout(resolve, 900))
                    const verifyResponse = await fetch("http://127.0.0.1:8765/ui/inspect", {
                      method: "POST", headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ window_id: candidates[0].window_id }),
                    })
                    const verifyData = await verifyResponse.json().catch(() => null)
                    const pauseControls = (Array.isArray(verifyData?.controls) ? verifyData.controls : [])
                      .filter((control: any) => control.enabled && control.control_type === "Button" &&
                        /^(?:pause|pause playback|pause video|pause music)(?:\b|\s|$)/i.test(String(control.name || "").trim()))
                    const verified = pauseControls.length === 1
                    const answer = verified
                      ? "Playback verified on " + preferred + " for “" + query + "”. The companion now sees the active Pause control."
                      : "The companion clicked Play on " + preferred + " for “" + query + "”, but it could not verify an active Pause state. Playback may not have started, so I won't claim that it is playing."
                    addLocalMessage(answer); speakResponse(answer)
                    return true
                  }
                  const reason = clickResult?.error || clickResult?.message || "The Play control did not complete."
                  const answer = "Opened " + preferred + " search for “" + query + "”, but the Play action failed: " + reason
                  addLocalMessage(answer); speakResponse(answer)
                  return true
                }
              }
              const answer = "Opened " + preferred + " search for “" + query + "”, but I couldn't identify one unambiguous Play control through Windows Companion. Playback was not started."
              addLocalMessage(answer); speakResponse(answer)
              return true
            }
            const answer = "Opened " + preferred + "."
            addLocalMessage(answer); speakResponse(answer)
          } catch (error) {
            const answer = "I couldn't open " + preferred + ". " + (error instanceof Error ? error.message : "Check the Windows companion.")
            addLocalMessage(answer); speakResponse(answer)
          }
          return true
        }
        try {
          const isControl = ["pause", "stop", "resume", "next", "previous"].includes(action)
          const spotifyQuery = action === "play"
            ? query.replace(/\s+(?:from\s+(?:the\s+)?(?:start|beginning)|at\s+the\s+beginning)$/i, "").trim()
            : query
          const endpoint = isControl ? "/spotify/control" : action === "open" && !query ? "/launch" : action === "play" ? "/spotify/play" : "/spotify/search"
          const payload = endpoint === "/launch" ? { app: "Spotify" }
            : isControl ? { action: action === "next" ? "next" : action === "previous" ? "previous" : action === "pause" ? "pause" : action === "resume" ? "resume" : action === "stop" ? "stop" : "play_pause" }
            : { query: spotifyQuery || "phonk" }
          const response = await fetch(`http://127.0.0.1:8765${endpoint}`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
          })
          const result = await response.json().catch(() => null)
          if (!response.ok || !result?.success) throw new Error(result?.error || "The Windows companion could not complete the Spotify request.")
          if (result?.verified) rememberSuccessfulAppAction("Spotify", "music", action, ["spotify", "music"])
          const answer = isControl
            ? result?.verified
              ? `Spotify ${result.playback_state || action} confirmed${result.now_playing ? `. ${result.now_playing}` : "."}`
              : `Spotify received ${action}, but its playback state could not be verified.`
            : action === "play"
              ? result?.verified && result?.playback_started
                ? result?.started_from_beginning
                  ? `Started ${result.playlist} from its first track: ${result.first_track || "track one"}. Now playing: ${result.now_playing || "Playback verified."}`
                  : `Playing your ${result.playlist} playlist. ${result.now_playing || "Playback started."}`
                : `Spotify did not confirm playback. ${result?.error || "The requested playlist was not found."}`
              : action === "search"
                ? `Searched Spotify for ${query}.`
                : "Opened Spotify."
          addLocalMessage(answer)
          speakResponse(answer)
        } catch (error) {
          const detail = error instanceof Error ? error.message : "Unknown companion error."
          const answer = `I couldn't control Spotify. Check that the Visionary Nexus Windows Companion is running. ${detail}`
          addLocalMessage(answer)
          speakResponse(answer)
        }
        return true
      }
      let pendingGame = ""
      try { pendingGame = localStorage.getItem('visionary-pending-game') || "" } catch { /* storage may be disabled */ }
      if (pendingGame && /^(?:on my phone|on phone|mobile|phone)$/i.test(command.trim())) {
        try { localStorage.removeItem('visionary-pending-game') } catch { /* storage may be disabled */ }
        const answer = "Android game launching is not connected in this local Windows-first build yet. I haven't launched another app."
        addLocalMessage(answer); speakResponse(answer); return true
      }
      if (pendingGame && /^(?:in chat|here|chat|not on phone|play it here|you decide|your choice|choose for me)$/i.test(command.trim())) {
        try { localStorage.removeItem('visionary-pending-game') } catch { /* storage may be disabled */ }
        const conversationId = activeTab ?? await createNewTab()
        if (conversationId === null) {
          const answer = "I couldn't create a chat for the game."
          addLocalMessage(answer); speakResponse(answer); return true
        }
        const prompt = "Start a safe, age-appropriate text-based version of " + pendingGame + ". Act as the game engine, not as a narrator who skips turns. Establish concise rules, track the game state consistently, present one clear move or choice at a time, validate the user's moves, and update the score/state after every turn. Keep the interaction in this chat and do not claim to control an external game app. Begin now."
        setIsThinking(true)
        try {
          const response = await apiFetch('/api/ask', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: prompt, conversation_id: conversationId, app_knowledge: getUniversalAppContext() }),
          })
          const data = await response.json()
          if (!response.ok) throw new Error(data.error || data.detail || 'The game could not start.')
          const answer = String(data.response || 'The game did not return a first turn.')
          addLocalMessage(answer); speakResponse(answer)
        } catch (error) {
          const answer = "I couldn't start the chat game. " + (error instanceof Error ? error.message : "The AI service is unavailable.")
          addLocalMessage(answer); speakResponse(answer)
        } finally { setIsThinking(false) }
        return true
      }
      const gameMatch = command.match(/^(?:please\s+)?(?:play|start|launch)(?:\s+(?:a|the))?\s+(?:game of\s+)?(chess|sudoku|snake|solitaire|checkers|wordle|tetris|twenty questions)(?:\s+game)?[.!?]*$/i)
      if (gameMatch) {
        try { localStorage.setItem('visionary-pending-game', gameMatch[1].toLowerCase()) } catch { /* storage may be disabled */ }
        const answer = `I found ${gameMatch[1]}. Do you want to play it on your connected Android phone, or play an AI-led text game here in Visionary Nexus chat?`
        addLocalMessage(answer)
        speakResponse(answer)
        return true
      }
      const preferenceMatch = command.match(/^(?:please\s+)?(?:use|prefer|set)\s+(.+?)\s+(?:as|for)\s+(music|video|browser|maps|messaging|games|productivity)(?:\s+app)?[.!?]*$/i)
      if (preferenceMatch) {
        const categories: Record<string, AppCategory> = { music: "music", video: "video", browser: "browser", maps: "maps", messaging: "messaging", games: "games", productivity: "productivity" }
        const category = categories[preferenceMatch[2].toLowerCase()]
        if (category === "maps") {
          const answer = "Google Maps is the default navigation app, so no separate preference is needed."
          addLocalMessage(answer)
          speakResponse(answer)
          return true
        }
        const savedPreference = setPreferredApp(category, preferenceMatch[1].trim())
        const answer = savedPreference.success
          ? `Saved ${preferenceMatch[1].trim()} as your preferred ${category} app.`
          : savedPreference.message || 'That app preference could not be saved.'
        addLocalMessage(answer)
        speakResponse(answer)
        return true
      }
      const windowsAction = await executeWindowsUiCommand(command)
      if (windowsAction.handled) {
        const answer = windowsAction.message || "The Windows action was handled."
        addLocalMessage(answer); speakResponse(answer); return true
      }
      const universalResult = await executeUniversalAppCommand(command)
      if (universalResult.handled) {
        let answer = universalResult.message || "I handled that app request."
        // Automatically inspect every newly opened website. The user should not
        // need a second prompt to discover sign-in, consent, verification, or ads.
        let openedWebsiteDomain = ''
        try { openedWebsiteDomain = localStorage.getItem('visionary-target-website-domain-v1') || '' } catch { /* optional persisted target */ }
        if (openedWebsiteDomain && /^opened\b/i.test(answer)) {
          await new Promise(resolve => window.setTimeout(resolve, 1100))
          const readiness = await executeAiWindowsAgent('', true)
          if (readiness.handled && readiness.message) answer += "\n\n" + readiness.message
        }
        if (universalResult.websiteInspection) {
          const site = universalResult.websiteInspection
          const visibleText = site.visible_text.slice(0, 45).map(value => value.slice(0, 180))
          const controls = site.controls.slice(0, 60).map(control => ({
            name: control.name,
            type: control.control_type,
            enabled: control.enabled,
          }))
          const guidePrompt = [
            "Create a concise, factual guide to the website page described below.",
            "Use ONLY the supplied page title, visible text, and accessible controls.",
            "Explain the website's purpose only if the supplied evidence supports it.",
            "List activities or games only when their names are explicitly visible.",
            "Explain controls only from their accessible labels. Do not invent buttons, games, links, or capabilities.",
            "If the evidence is insufficient, say that Windows Companion could not expose enough page content and ask the user to name what they see.",
            "End by asking which listed activity the user wants to open, if more than one activity is visible.",
            "Page title: " + site.title,
            "Visible page text: " + JSON.stringify(visibleText),
            "Accessible controls: " + JSON.stringify(controls),
          ].join("\n")
          try {
            const guideResponse = await apiFetch('/api/ask', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ message: guidePrompt, conversation_id: activeTab ?? undefined, app_knowledge: getUniversalAppContext() }),
            })
            const guideData = await guideResponse.json()
            if (guideResponse.ok && guideData?.response) {
              answer += "\n\n" + String(guideData.response)
            } else {
              answer += "\n\nI inspected the page, but the AI guide could not be generated. I won't guess what its controls do."
            }
          } catch {
            answer += "\n\nI inspected the page, but the AI guide service is unavailable. I won't guess what its controls do."
          }
        }
        addLocalMessage(answer)
        speakResponse(answer)
        return true
      }
      const parsedMusicCommand = parseMusicCommand(command)
      if (parsedMusicCommand) {
        const service = resolveMusicServiceFromCommand(command, readMusicPreferenceConfig().service)
        if (await executeSpotifyCommand(parsedMusicCommand.action, parsedMusicCommand.query, service)) return true
        if (parsedMusicCommand.action === "play" || parsedMusicCommand.action === "search") {
          await playMusicSong(parsedMusicCommand.query)
          return true
        }
        if (parsedMusicCommand.action === "pause" || parsedMusicCommand.action === "stop") { pauseMusic(); return true }
        if (parsedMusicCommand.action === "resume") { await resumeMusic(); return true }
        if (parsedMusicCommand.action === "next") { await playNextTrack(); return true }
        if (parsedMusicCommand.action === "previous") { await playPreviousTrack(); return true }
        if (parsedMusicCommand.action === "open") { onNavigate?.("music"); return true }
      }
      const normalized =
        command
          .toLowerCase()
          .trim()
          .replace(/[?.!,]+/g, " ")
          .replace(/\s+/g, " ")
          .trim()

      // ===================================================
      // PLAY
      // ===================================================

      const playMatch =
        normalized.match(
          /^(?:play|play song|play the song|play music|listen to)\s+(.+)$/
        )

      if (playMatch) {
        if (await executeSpotifyCommand("play", playMatch[1].trim())) return true
        await playMusicSong(
          playMatch[1].trim()
        )

        return true
      }

      const musicSearchMatch =
        normalized.match(
          /^(?:search for|find|look for|look up)\s+(.+)$/
        )

      if (musicSearchMatch) {
        if (await executeSpotifyCommand("search", musicSearchMatch[1].trim())) return true
        await playMusicSong(
          musicSearchMatch[1].trim()
        )

        return true
      }

      // ===================================================
      // PAUSE
      // ===================================================

      if (
        normalized === "pause" ||
        normalized === "pause music" ||
        normalized === "stop music"
      ) {
        if (await executeSpotifyCommand(normalized.startsWith("stop") ? "stop" : "pause")) return true
        pauseMusic()

        return true
      }

      // ===================================================
      // RESUME
      // ===================================================

      if (
        normalized === "resume" ||
        normalized === "resume music" ||
        normalized === "continue music"
      ) {
        if (await executeSpotifyCommand("resume")) return true
        await resumeMusic()

        return true
      }

      // ===================================================
      // NEXT
      // ===================================================

      if (
        normalized === "next" ||
        normalized === "next song" ||
        normalized === "next track" ||
        normalized === "skip" ||
        normalized === "skip song"
      ) {
        if (await executeSpotifyCommand("next")) return true
        await playNextTrack()

        return true
      }

      // ===================================================
      // PREVIOUS
      // ===================================================

      if (
        normalized === "previous" ||
        normalized === "previous song" ||
        normalized === "previous track" ||
        normalized === "last song"
      ) {
        if (await executeSpotifyCommand("previous")) return true
        await playPreviousTrack()

        return true
      }

      // ===================================================
      // WEATHER
      // ===================================================

      const weatherMatch =
        normalized.match(
          /^(?:what(?:'s| is)?\s+the\s+)?weather(?:\s+(?:in|at|for)\s+(.+))?(?:\s+tomorrow|\s+today)?$/
        )

      if (weatherMatch) {
        const city =
          weatherMatch[1]?.trim()

        if (!city) {
          const forecastMatch =
            normalized.match(
              /(?:weather|temperature|forecast)\s+(?:tomorrow|today)$/
            )

          if (forecastMatch) {
            await getWeather("Bengaluru")
            return true
          }

          addLocalMessage(
            'Tell me the city, for example: **weather in Bengaluru**.'
          )

          return true
        }

        await getWeather(city)

        return true
      }

      // ===================================================
      // WEATHER PHRASES
      // ===================================================

      const weatherPhrase =
        normalized.match(
          /(?:weather|temperature|forecast)\s+(?:in|at|for)\s+(.+)$/
        )

      if (weatherPhrase) {
        await getWeather(
          weatherPhrase[1].trim()
        )

        return true
      }

      const navigationMatch =
        normalized.match(
          /^(?:navigate|navigation|route|directions|take me to|how do i get to|find directions to)\s+(?:to\s+)?(.+)$/
        )

      if (navigationMatch) {
        const destination = navigationMatch[1].trim()
        await getNavigation(destination)
        return true
      }

      return false
    }

  // =======================================================
  // SEND MESSAGE
  // =======================================================

  const saveStickyNoteToWindows = async (noteText: string, userMessage: string) => {
    setMessages(previous => [
      ...previous,
      { id: Date.now() + Math.random(), role: "user", content: userMessage },
    ])
    setInput("")
    try {
      const response = await fetch("http://127.0.0.1:8765/task/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task: "save_text", app: "sticky_notes", text: noteText }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.success || !result?.verified) {
        const detail = result?.error || result?.message || "The Windows companion did not verify the note."
        const answer = "I couldn't confirm the Sticky Note was saved. Existing notes were left unchanged. " + detail
        addLocalMessage(answer)
        speakResponse(answer)
        return
      }
      const answer = "Saved and verified a new Sticky Note. The text is visible in the actual Sticky Notes app."
      addLocalMessage(answer)
      speakResponse(answer)
    } catch {
      const answer = "I couldn't reach the Windows desktop companion. Make sure Visionary Nexus Companion is running on your laptop, then try again."
      addLocalMessage(answer)
      speakResponse(answer)
    }
  }

  const sendMessage = async (
    customMessage?: string
  ) => {
    // A new user turn always interrupts the previous spoken answer.
    stopSpeaking()
    setSpeechStatus("Voice ready")

    let message = (
      customMessage !== undefined
        ? customMessage
        : input
    ).trim()

    if (!message) {
      return
    }

    // Handle desktop-app workflows before chat-tab or AI navigation routing.
    // A follow-up answer belongs to the pending desktop task, even if it looks
    // like a chat command such as "new tab".
    if (awaitingStickyNoteText) {
      setAwaitingStickyNoteText(false)
      await saveStickyNoteToWindows(message, message)
      return
    }

    // Normalize common speech/transcription misspellings without sending the
    // command through general conversation routing.
    const stickyCommand = message.replace(/\bsticy\s+nte?s?\b/gi, "sticky notes")
      .replace(/\bstiky\s+notes?\b/gi, "sticky notes")
      .replace(/\bstickynotes?\b/gi, "sticky notes")
    const requestsStickyNotes =
      /\bsticky\s*notes?\b/i.test(stickyCommand) &&
      /\b(save|write|put|paste|add|create|store)\b/i.test(stickyCommand)
    const quotedNoteText = stickyCommand.match(/["?]([\s\S]+?)["?]/)
    const noteAfterTarget = stickyCommand.match(/\bsticky\s*notes?\s*(?:with(?: the)? text|saying|that says|:|-)\s*([\s\S]+)$/i)
    const noteBeforeTarget = stickyCommand.match(/\b(?:save|write|put|paste|add|create|store)\s+([\s\S]+?)\s+(?:to|in|into)\s+sticky\s*notes?\s*$/i)
    const candidateNoteText = quotedNoteText?.[1] || noteAfterTarget?.[1] || noteBeforeTarget?.[1] || ""
    const genericNoteText = /^(?:it|this|that|this note|that note|the note|the text|something|a note|my note|what i said|what i typed)$/i.test(candidateNoteText.trim())
    const stickyNoteText = candidateNoteText.trim() && !genericNoteText ? candidateNoteText.trim() : ""
    if (requestsStickyNotes && !stickyNoteText) {
      setAwaitingStickyNoteText(true)
      setMessages(previous => [
        ...previous,
        { id: Date.now() + Math.random(), role: "user", content: message },
      ])
      addLocalMessage("What text should I paste into a new Sticky Note?")
      setInput("")
      return
    }
    if (requestsStickyNotes && stickyNoteText) {
      await saveStickyNoteToWindows(stickyNoteText, message)
      return
    }

    // Explicit website activity requests must be handled before generic
    // music parsing or AI intent classification. "Play X on example.com"
    // means interact with that website, not search for X on YouTube.
    const explicitWebsiteActivity = message.trim().match(/^(?:(?:hey|okay|ok)\s+)?(?:(?:i\s+)?(?:want\s+to|would\s+like\s+to)\s+)?(?:please\s+)?(?:play|start|launch|open)\s+(.+?)\s+(?:on|at)\s+((?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z]{2,})+(?:\/[^\s]*)?)[.!?]*$/i)
    if (explicitWebsiteActivity) {
      const activity = explicitWebsiteActivity[1].trim()
      const website = explicitWebsiteActivity[2].replace(/[.!?]+$/, '')
      setMessages(previous => [...previous, { id: Date.now() + Math.random(), role: "user", content: message }])
      setInput("")
      try {
        const baseUrl = new URL(/^https?:\/\//i.test(website) ? website : "https://" + website)
        const activitySlug = activity.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
        const directTarget = baseUrl.toString()
        const direct = { handled: false, message: "" } // Navigation is performed once below; AI handles the page action.
        const directEvidence = ""
        const activityWords = activity.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(word => word.length > 2)
        const directMatch = false // Always let the vision-language agent inspect the actual page before acting.
        if (direct.handled && directMatch) {
          addLocalMessage((direct.message || ("Opened " + website + ".")) + " The requested activity page is open.")
          return
        }

        // If the site's activity URL is not a match, open its homepage and
        // select the named activity through accessibility, then visual inspection.
        const root = await executeUniversalAppCommand("open " + website)
        if (!root.handled || !/^opened\b/i.test(root.message || "")) {
          addLocalMessage(root.message || direct.message || "I could not open the requested website.")
          return
        }
        await new Promise(resolve => window.setTimeout(resolve, 900))
        const selected = await executeAiWindowsAgent(message)
        if (selected.handled) {
          addLocalMessage((root.message || ("Opened " + website + ".")) + " " + (selected.message || "The AI Windows agent handled the request."))
          return
        }
        const fallback = await executeWindowsUiCommand("play " + activity)
        addLocalMessage((root.message || ("Opened " + website + ".")) + " " + (fallback.message || "I could not verify that the requested activity opened."))
      } catch (error) {
        addLocalMessage("I could not complete the website activity request. " + (error instanceof Error ? error.message : "Check the Windows Companion."))
      }
      return
    }

    // Keep ordinary questions out of every desktop/browser command handler.
    // A chess question such as "what is the English Opening?" must go straight
    // to conversational AI, even when Chess.com is the last opened website.
    const isWindowsActionRequest =
      /^(?:please\s+)?(?:click|tap|press|hit|select|choose|activate)\b/i.test(message) ||
      /^(?:please\s+)?start\s+(?:the\s+)?(?:game|match|round)\b/i.test(message)
    const isAppActionRequest =
      isWindowsActionRequest ||
      /^(?:please\s+)?(?:open|launch|visit|go to|take me to)\b/i.test(message) ||
      /^(?:please\s+)?(?:set|create)\s+(?:an?\s+)?alarm\b/i.test(message) ||
      /^(?:please\s+)?(?:save|write|create)\b.*\b(?:file|document|note|sticky notes)\b/i.test(message)

    try {
      if (isAppActionRequest) {
        if (isWindowsActionRequest) {
          const aiWindowsAction = await executeAiWindowsAgent(message)
          if (aiWindowsAction.handled) {
            setMessages(previous => [...previous, { id: Date.now() + Math.random(), role: "user", content: message }])
            setInput("")
            addLocalMessage(aiWindowsAction.message || "The AI Windows agent handled the request.")
            return
          }
        }
        const windowsAction = await executeWindowsUiCommand(message)
        if (windowsAction.handled) {
          setMessages(previous => [...previous, { id: Date.now() + Math.random(), role: "user", content: message }])
          setInput("")
          addLocalMessage(windowsAction.message || "The Windows action was handled.")
          return
        }
        const universalAction = await executeUniversalAppCommand(message)
        if (universalAction.handled) {
          setMessages(previous => [...previous, { id: Date.now() + Math.random(), role: "user", content: message }])
          setInput("")
          addLocalMessage(universalAction.message || "I handled that app request.")
          return
        }
      }
    } catch (error) {
      console.warn("Desktop command routing failed.", error)
      const failedCommand = message.trim().toLowerCase()
      if (failedCommand.startsWith("click ") || failedCommand.startsWith("please click ") || failedCommand.startsWith("type ") || failedCommand.startsWith("please type ")) {
        setMessages(previous => [...previous, { id: Date.now() + Math.random(), role: "user", content: message }])
        setInput("")
        addLocalMessage("I stopped that Windows action because the target app or field could not be verified. No fallback typing was attempted. " + (error instanceof Error ? error.message : "Check that the Windows Companion is running."))
        return
      }
    }

    // Only genuine chat-tab commands reach this handler.
    const isTabCommand = handleTabCommand(message)
    if (isTabCommand) return

    // Start intent detection/polishing while conversation routing runs. These
    // requests are independent, so awaiting them sequentially added avoidable latency.
    const intentPromise = apiFetch(`/api/intent/classify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, app_knowledge: getUniversalAppContext() }),
    }).catch(error => {
      console.warn("AI feature intent routing unavailable; using normal command handling.", error)
      return null
    })

    // Ask the backend AI to compare this prompt with the actual conversation
    // history. If semantic routing is unavailable, use conservative local topic
    // inference so unrelated subjects still get separate persistent chats.
    // Ambiguous follow-ups deliberately stay in the current conversation.
    let conversationId = activeTab
    let localTopicChange = false
    const checkLocalTopicChange = () => {
      const currentTopic = inferTopic(firstUserPrompt(messages))
      const incomingTopic = inferTopic(message)
      localTopicChange = Boolean(currentTopic && incomingTopic && currentTopic !== incomingTopic)
    }

    if (conversationId !== null) {
      try {
        const routeResponse = await apiFetch(`/api/conversations/route`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message,
            conversation_id: conversationId,
          }),
        })

        if (routeResponse.ok) {
          const routing = await routeResponse.json()
          if (routing?.decision === "new_chat") {
            const newConversationId = await createNewTab()
            if (newConversationId === null) return
            conversationId = newConversationId
          } else if (["ai_unavailable", "routing_error"].includes(String(routing?.reason || ""))) {
            checkLocalTopicChange()
          }
        } else {
          console.warn("Conversation routing unavailable; using local topic inference.")
          checkLocalTopicChange()
        }
      } catch (error) {
        console.warn("Conversation routing failed; using local topic inference.", error)
        checkLocalTopicChange()
      }
    }

    if (localTopicChange && conversationId === activeTab) {
      const newConversationId = await createNewTab()
      if (newConversationId === null) return
      conversationId = newConversationId
    }

    if (conversationId === null) {
      conversationId = await createNewTab()
      if (conversationId === null) return
    }

    const userMessage: Message = {
      id: Date.now() + Math.random(),
      role: "user",
      content: message,
    }

    setMessages(previous => [...previous, userMessage])
    setInput("")

    // Ask the AI to decide whether this message is a navigation action or
    // ordinary conversation. Place mentions alone must not switch screens.
    try {
      const intentResponse = await intentPromise
      if (intentResponse?.ok) {
        const featureIntent = await intentResponse.json()
        if (["workflow", "research", "artifact"].includes(String(featureIntent?.intent || ""))) {
          setIsThinking(true)
          try {
            const workflow = await runUniversalAgentWorkflow(message, executeAiWindowsAgent, undefined, () => executeAiWindowsAgent('', true))
            addLocalMessage(workflow.message)
            speakResponse(workflow.message)
            return
          } catch (error) {
            const detail = error instanceof Error ? error.message : "The workflow could not be completed."
            const answer = "I stopped the workflow at the first unverified step. " + detail
            addLocalMessage(answer)
            speakResponse(answer)
            return
          } finally {
            setIsThinking(false)
          }
        }
        if (isAppActionRequest) {
          const windowsAction = await executeWindowsUiCommand(message)
          if (windowsAction.handled) {
            addLocalMessage(windowsAction.message || "The Windows action was handled.")
            return
          }
          const universalAction = await executeUniversalAppCommand(message)
          if (universalAction.handled) {
            addLocalMessage(universalAction.message || "I handled that app request.")
            return
          }
        }
        // Route natural-language requests about an already-open website or
        // desktop app into the vision-based computer-use agent. The agent
        // inspects the real target window, plans one action at a time, and
        // verifies the updated screen; ordinary questions remain in chat.
        if (featureIntent?.intent === "computer") {
          setIsThinking(true)
          try {
            const computerTask = await executeAiWindowsAgent(message)
            if (computerTask.handled) {
              const answer = computerTask.message || "I handled the computer task and checked the target screen."
              addLocalMessage(answer)
              speakResponse(answer)
              return
            }
          } finally {
            setIsThinking(false)
          }
        }

        if (featureIntent?.intent === "navigation" && featureIntent.destination) {
          await getNavigation(String(featureIntent.destination))
          return
        }

        // Reuse the intent-classification call to polish typed paragraphs and
        // voice transcripts without adding another slow AI request. Never
        // replace a long original with a suspiciously short result.
        const polished = typeof featureIntent?.polished_text === "string"
          ? featureIntent.polished_text.trim()
          : ""
        const isCommandIntent = featureIntent?.intent && featureIntent.intent !== "general"
        const preservesLongInput = message.length < 160 || polished.length >= message.length * 0.72
        if (!isCommandIntent && polished && preservesLongInput && polished !== message) {
          message = polished
          setMessages(previous => previous.map(item =>
            item.id === userMessage.id ? { ...item, content: polished } : item
          ))
        }
      }
    } catch (error) {
      console.warn("AI feature intent routing unavailable; using normal command handling.", error)
    }

    // Keep existing handlers for explicit music/weather/device commands.
    const isSpecialCommand = await handleSpecialCommand(message)
    if (isSpecialCommand) return

    // ===================================================
    // AI
    // ===================================================

    setIsThinking(true)

    try {
      const response = await apiFetch(
        `/api/ask`,
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            message,
            conversation_id:
              conversationId,
            app_knowledge: getUniversalAppContext(),
          }),
        }
      )

      const data =
        await response.json()

      if (!response.ok) {
        throw new Error(
          data.error ||
          data.detail ||
          "AI request failed"
        )
      }

      const assistantMessage:
        Message = {
        id:
          Date.now() +
          Math.random(),
        role: "ai",
        content:
          data.response ||
          "I did not receive a response.",
      }

      setMessages(previous => [
        ...previous,
        assistantMessage,
      ])
      speakResponse(assistantMessage.content)

      if (
        data.conversation_title
      ) {
        setTabs(previous =>
          previous.map(tab =>
            tab.id ===
            conversationId
              ? {
                  ...tab,
                  title:
                    data.conversation_title,
                }
              : tab
          )
        )
      }
    } catch (error) {
      console.error(
        "AI REQUEST FAILED:",
        error
      )

      const fallbackMessage = "Sorry, I couldn't connect to the AI backend."
      setMessages(previous => [
        ...previous,
        {
          id:
            Date.now() +
            Math.random(),
          role: "ai",
          content: fallbackMessage,
        },
      ])
      speakResponse(fallbackMessage)
    } finally {
      setIsThinking(false)

      setTimeout(() => {
        focusInputIfVisible()
      }, 100)
    }
  }

  // =======================================================
  // VOICE
  // =======================================================

  const sendVoiceMessage = async (
    voiceMessage: string
  ) => {
    const message =
      voiceMessage.trim()

    if (!message) {
      return
    }

    await sendMessage(message)
  }

  const handleVoiceCommand = async (
    spokenText: string
  ) => {
    console.log(
      "VOICE COMMAND:",
      spokenText
    )

    setInput(spokenText)

    await sendVoiceMessage(
      spokenText
    )
  }

  // Receive commands from the single global Voice button after the app
  // determines that the utterance is a question or general AI request.
  useEffect(() => {
    const receiveVoiceCommand = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string; activeTab?: string }>).detail
      if (detail?.activeTab === 'ai' && detail.text?.trim()) {
        void handleVoiceCommand(detail.text.trim())
      }
    }
    window.addEventListener('visionary:voice-command', receiveVoiceCommand)
    return () => window.removeEventListener('visionary:voice-command', receiveVoiceCommand)
  })

  // =======================================================
  // MICROPHONE
  // =======================================================

  const toggleListening = () => {
    // Route the assistant's microphone through the shared Dictation Studio so
    // both voice buttons use the same selected language, live interim preview,
    // silence handling, and multilingual proofreading path.
    window.dispatchEvent(new CustomEvent("visionary:start-dictation"))
  }

  useEffect(() => {
    const syncDictationState = (event: Event) => {
      const detail = (event as CustomEvent<{ listening?: boolean }>).detail
      setIsListening(Boolean(detail?.listening))
    }
    window.addEventListener("visionary:dictation-state", syncDictationState)
    return () => window.removeEventListener("visionary:dictation-state", syncDictationState)
  }, [])

  // =======================================================
  // KEYBOARD
  // =======================================================

  const handleKeyDown = (
    event:
      React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey
    ) {
      event.preventDefault()

      void sendMessage(event.currentTarget.value)
    }
  }

  // =======================================================
  // INITIAL LOAD
  // =======================================================

  useEffect(() => {
    void checkYoutubeConfig()
    void loadTabs()

    return () => {
      if (audioRef.current) {
        audioRef.current.pause()

        audioRef.current.src = ""

        audioRef.current = null
      }
    }
  }, [])

  // =======================================================
  // UI
  // =======================================================

  return (
    <div className="w-full h-full vn-ai-reference">
      <div className="vn-ai-main">

      {/* HEADER */}

      <div className="flex items-center justify-between px-6 py-4">

        <div>
          <h1 className="text-xl font-semibold">
            AI Assistant
          </h1>

          <p className="text-xs opacity-60">
            VISIONARY NEXUS
          </p>
        </div>

        <div className="hidden">

          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              onClick={() => speakResponse("Visionary Nexus voice responses are working. You should hear this through your laptop speakers.")}
              className="rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-3 py-2 text-xs font-medium text-white hover:bg-cyan-400/20 transition-all"
              aria-label="Test spoken responses"
            >
              Test Voice
            </button>
            <span className="max-w-40 text-[10px] opacity-60" aria-live="polite">
              {speechStatus}
            </span>
          </div>

          {/* MUSIC STATUS */}

          <div className="px-3 py-2 rounded-xl text-xs border border-white/10 bg-white/5 max-w-[260px] text-right">
            <div className="font-medium">
              {musicPlaying ? "Music Playing" : "Music Ready"}
            </div>
            <div className="opacity-70 mt-0.5 truncate">
              {getYoutubeStatusLabel()}
            </div>
            <button
              type="button"
              onClick={() => void checkYoutubeConfig()}
              className="mt-2 rounded-md border border-white/10 bg-white/10 px-2 py-1 text-[10px] font-medium text-white disabled:opacity-50 hover:bg-white/15 transition-all"
            >
              {youtubePlayerReady ? "YouTube Ready" : "Check YouTube"}
            </button>
          </div>

          {/* ONLINE STATUS */}

          <div className="flex items-center gap-2">

            <div
              className={`
                w-2
                h-2
                rounded-full
                ${
                  isListening
                    ? "bg-red-500"
                    : "bg-green-500"
                }
              `}
            />

            <span className="text-xs opacity-70">
              {isListening
                ? "LISTENING"
                : "ONLINE"}
            </span>

          </div>

        </div>
      </div>

      {/* CURRENT MUSIC */}

      {currentTrack && (
        <div className="px-6 pb-3">
          <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 flex items-center gap-3">
            {currentTrack.image && (
              <img
                src={currentTrack.image}
                alt={currentTrack.name || "Album artwork"}
                className="w-14 h-14 object-cover rounded-lg border border-white/10"
              />
            )}

            <div className="text-xs opacity-80 min-w-0 flex-1">
              <div className="font-medium text-sm text-white truncate">
                {musicPlaying ? "Now playing: " : "Loaded: "}
                {currentTrack.name || "Unknown track"}
              </div>

              {currentTrack.artist && (
                <div className="opacity-70 mt-1 truncate">{currentTrack.artist}</div>
              )}

              {currentTrack.album && (
                <div className="opacity-60 mt-1 truncate">{currentTrack.album}</div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void playPreviousTrack()}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] hover:bg-white/10 transition-all"
              >
                Prev
              </button>
              <button
                type="button"
                onClick={() => {
                  if (musicPlaying) {
                    pauseMusic()
                    return
                  }

                  void resumeMusic()
                }}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] hover:bg-white/10 transition-all"
              >
                {musicPlaying ? "Pause" : "Resume"}
              </button>
              <button
                type="button"
                onClick={() => void playNextTrack()}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] hover:bg-white/10 transition-all"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TABS */}

      <div className="px-6 vn-ai-tabs">

        <div className="flex items-center gap-3 overflow-x-auto pb-4">

          {tabsLoading ? (
            <div className="text-xs opacity-50">
              Loading chats...
            </div>
          ) : (
            <>
              {tabs.map(
                (tab, index) => {
                  const isActive =
                    tab.id === activeTab

                  return (
                    <div
                      key={tab.id}
                      className={`
                        flex-shrink-0
                        flex
                        items-center
                        rounded-xl
                        border
                        overflow-hidden
                        ${
                          isActive
                            ? "border-white/30 bg-white/15"
                            : "border-white/10 bg-white/5"
                        }
                      `}
                    >

                      <button
                        type="button"
                        onClick={() =>
                          void switchTab(
                            tab.id
                          )
                        }
                        title={tab.title}
                        className="
                          px-4
                          py-2
                          text-sm
                          hover:bg-white/10
                          transition-all
                        "
                      >
                        <span className="mr-2 opacity-40">
                          {index + 1}
                        </span>

                        {tab.title}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void deleteTab(
                            tab.id
                          )
                        }
                        title="Delete this chat"
                        className="
                          px-3
                          py-2
                          text-sm
                          opacity-40
                          hover:opacity-100
                          hover:bg-red-500/20
                          hover:text-red-300
                          transition-all
                        "
                      >
                        ×
                      </button>

                    </div>
                  )
                }
              )}

              <button
                type="button"
                onClick={() =>
                  void createNewTab()
                }
                className="
                  flex-shrink-0
                  px-4
                  py-2
                  rounded-xl
                  text-sm
                  border
                  border-white/10
                  bg-white/5
                  hover:bg-white/10
                  transition-all
                "
              >
                + New Chat
              </button>
            </>
          )}

        </div>

      </div>

      {/* MESSAGES */}

      <div className="flex-1 overflow-y-auto px-6 py-4">

        {messages.length === 0 &&
        !isThinking ? (

          <div className="h-full flex flex-col items-center justify-center text-center">

            <div className="w-20 h-20 rounded-full flex items-center justify-center border border-white/20 bg-white/5 mb-5">

              <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center">

                <span className="text-xl">
                  AI
                </span>

              </div>

            </div>

            <h2 className="text-lg font-medium">
              VISIONARY NEXUS
            </h2>

            <p className="text-sm opacity-50 mt-2">
              How can I help you?
            </p>

            <p className="text-xs opacity-35 mt-4">
              Try "play spooky",
              "play daylight",
              "weather in Bengaluru",
              "pause", "resume",
              or "next song".
            </p>

          </div>

        ) : (

          <div className="space-y-5">

            {messages.map(message => {
              const isUser = message.role === "user"
              const displayMode = messageDisplayModes[message.id] || "full"
              const nextMode: MessageDisplayMode =
                displayMode === "compact" ? "full" :
                displayMode === "full" ? "partial" : "compact"
              const nextModeLabel =
                displayMode === "compact" ? "Show more" :
                displayMode === "full" ? "Show less" : "Compact"
              const previewLimit = displayMode === "compact" ? 96 : 280

              return (
                <div
                  key={message.id}
                  className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`
                      max-w-[80%]
                      rounded-2xl
                      px-4
                      py-3
                      text-sm
                      leading-relaxed
                      ${isUser ? "bg-white/15" : "bg-white/5 border border-white/10"}
                    `}
                  >
                    {!isUser && (
                      <div className="text-[10px] opacity-40 mb-2">
                        VISIONARY NEXUS
                      </div>
                    )}

                    <div className="ai-markdown">
                      {displayMode === "full" ? (
                        isUser ? (
                          <div className="whitespace-pre-wrap">{message.content}</div>
                        ) : (
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {formatAssistantMath(message.content)}
                          </ReactMarkdown>
                        )
                      ) : (
                        <div
                          className="whitespace-pre-wrap opacity-85"
                          style={{
                            display: "-webkit-box",
                            WebkitLineClamp: displayMode === "compact" ? 2 : 5,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {getMessagePreview(message.content, previewLimit)}
                        </div>
                      )}
                    </div>

                    <div className="mt-2 flex justify-end mobile-message-expand">
                      <button
                        type="button"
                        onClick={() => setMessageDisplayModes(previous => ({
                          ...previous,
                          [message.id]: nextMode,
                        }))}
                        className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] text-white/60 hover:bg-white/10 hover:text-white/90 transition-colors"
                        aria-label={`${nextModeLabel} ${isUser ? "request" : "reply"}`}
                        title={`${nextModeLabel} ${isUser ? "request" : "reply"}`}
                      >
                        {nextModeLabel}
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}

            {/* THINKING */}

            {isThinking && (
              <div className="flex justify-start">

                <div className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3">

                  <div className="flex items-center gap-1">

                    <span className="w-1.5 h-1.5 rounded-full bg-white/50 animate-pulse" />

                    <span className="w-1.5 h-1.5 rounded-full bg-white/50 animate-pulse" />

                    <span className="w-1.5 h-1.5 rounded-full bg-white/50 animate-pulse" />

                  </div>

                </div>

              </div>
            )}

          </div>
        )}

      </div>

      {/* VOICE WAVEFORM */}

      <div className="px-6">

        <div className="h-8 flex items-center justify-center gap-1">

          {isListening ? (
            <>
              {Array.from({
                length: 18,
              }).map(
                (_, index) => (
                  <div
                    key={index}
                    className="
                      w-1
                      rounded-full
                      bg-white/60
                      animate-pulse
                    "
                    style={{
                      height:
                        `${
                          8 +
                          (index * 7) %
                            18
                        }px`,
                      animationDelay:
                        `${
                          index * 50
                        }ms`,
                    }}
                  />
                )
              )}
            </>
          ) : (
            <div className="text-[10px] opacity-25">
              READY
            </div>
          )}

        </div>

      </div>

      {/* INPUT */}

      <div className="p-6">

        <div className="
          vn-ai-composer
          flex
          items-center
          gap-2
          rounded-2xl
          border
          border-white/10
          bg-white/5
          p-2
        ">

          {/* MIC */}

          <button
            type="button"
            onClick={toggleListening}
            className={`
              flex-shrink-0
              w-10
              h-10
              rounded-xl
              flex
              items-center
              justify-center
              transition-all
              ${
                isListening
                  ? "bg-red-500/20"
                  : "bg-white/5 hover:bg-white/10"
              }
            `}
            title="Voice input"
          >
            <span className="text-sm">
              {isListening
                ? "■"
                : "MIC"}
            </span>
          </button>

          {/* TEXT INPUT */}

          <textarea
            ref={inputRef}
            value={input}
            rows={1}
            onChange={event => {
              const nextValue = event.currentTarget.value
              if (nextValue.trim()) {
                // Stop talking as soon as the user starts composing a new turn.
                stopSpeaking()
                setSpeechStatus("Voice ready")
              }
              setInput(nextValue)
            }}
            onInput={event => setInput(event.currentTarget.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask VISIONARY NEXUS... (Shift+Enter for a new line)"
            disabled={isThinking}
            className="vn-ai-input
              flex-1
              min-h-10
              max-h-40
              resize-y
              bg-transparent
              outline-none
              text-sm
              placeholder:opacity-30
            "
          />

          {/* SEND */}

          <button
            type="button"
            onClick={() => {
              const composerValue = inputRef.current?.value ?? input
              if (composerValue.trim() && !isThinking) void sendMessage(composerValue)
            }}
            aria-label="Send message"
            disabled={isThinking}
            className="
              flex-shrink-0
              px-4
              py-2.5
              rounded-xl
              bg-white/10
              hover:bg-white/15
              disabled:opacity-30
              disabled:cursor-not-allowed
              transition-all
              text-sm
            "
          >
            Send
          </button>

        </div>

        <div className="mt-2 text-center">

          <span className="text-[10px] opacity-25">
            Voice: "play spooky" ·
            "pause" · "resume" ·
            "next song" ·
            "previous song" ·
            "weather in Bengaluru"
          </span>

        </div>

      </div>
      </div>
      <aside className="vn-ai-suggestions">
        <small>TRY ASKING</small>
        {["Explain a topic simply", "Summarize my recent chats", "Help me plan my day", "What can Minin do?"].map(prompt => (
          <button type="button" key={prompt} onClick={() => void sendMessage(prompt)}>{prompt}<span aria-hidden="true">&gt;</span></button>
        ))}
        <div className="vn-ai-context">
          <span>WORKSPACE</span>
          <div><i /> Conversation history</div>
          <div><i /> Voice input</div>
          <div><i /> Music controls</div>
          <p>Connected services are used when available. You stay in control of what you share.</p>
        </div>
      </aside>
    </div>
  )
}

export default AIAssistant