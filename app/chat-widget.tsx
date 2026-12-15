'use client'

import { Suspense, useState, useRef, useEffect, useCallback } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@clerk/nextjs'
import { isMealSuggestionRequest } from '@/lib/aq-buddy-meal-history'
import { normalizeFoodPreferences, type FoodPreferences } from '@/lib/nutrition/food-preferences'
import { getBuddyDemoProfile } from '@/lib/demo-profile-route'
import { FoodPreferencePicker } from './food-preference-picker'
import { ChatMessage } from './chat-message'
import { PilotFeedback } from './pilot-feedback'

type BuddyState = 'idle' | 'thinking' | 'happy' | 'love' | 'warning'
type Message = {
  id: string
  role: 'user' | 'assistant'
  content: string
  feedbackEligible?: boolean
  question?: string
  errorCode?: string
  correlationId?: string
}
type BuddyContextReference = { type: 'food_scan'; mealLogId: string }

const BUDDY_CONTEXT_KEY = 'aqslim-buddy-context-v1'

const STATE_IMAGES: Record<BuddyState, string> = {
  idle:     '/Aqslim_Buddy_Pics/aqslim_buddy_open_arms.png',
  thinking: '/Aqslim_Buddy_Pics/aqslim_buddy_thinking.png',
  happy:    '/Aqslim_Buddy_Pics/aqslim_buddy_thumbs_up.png',
  love:     '/Aqslim_Buddy_Pics/aqslim_buddy_heart_eyes.png',
  warning:  '/Aqslim_Buddy_Pics/aqslim_buddy_inspecting.png',
}

const IDLE_BUBBLES = {
  es: ['¡Hola! Soy AQ Buddy 👋', '¿En qué te puedo ayudar?', '¡Tócame para chatear!', '¿Listo para cuidar tu salud? 🌿'],
  en: ["Hi! I'm AQ Buddy 👋", 'How can I help you?', 'Tap me to chat!', 'Ready to support your wellness? 🌿'],
}

const LABELS = {
  es: {
    title: 'AQ Buddy',
    subtitle: 'Tu asistente de bienestar',
    placeholder: 'Escribe tu pregunta...',
    send: 'Enviar',
    welcome: '¡Hola! Soy AQ Buddy, tu asistente de bienestar AQSLIM. ¿En qué te puedo ayudar hoy?',
    starter: 'Hola, ¿qué puedes hacer por mí?',
    contextWelcome: 'Ya tengo el análisis de tu último plato. Puedes preguntarme cómo adaptarlo a tu fase de AQSLIM.',
    contextStarter: '¿Cómo adapto este plato a mi fase?',
    thinking: 'Pensando...',
    error: 'Ocurrió un error. Intenta de nuevo.',
  },
  en: {
    title: 'AQ Buddy',
    subtitle: 'Your wellness assistant',
    placeholder: 'Type your question...',
    send: 'Send',
    welcome: "Hi! I'm AQ Buddy, your AQSLIM wellness assistant. How can I help you today?",
    starter: 'Hi, what can you help me with?',
    contextWelcome: 'I have your latest plate analysis. You can ask me how to adapt it to your AQSLIM phase.',
    contextStarter: 'How can I adapt this plate to my phase?',
    thinking: 'Thinking...',
    error: 'An error occurred. Please try again.',
  },
}

function getLang(): 'es' | 'en' {
  if (typeof document === 'undefined') return 'es'
  return document.body.classList.contains('lang-en') ? 'en' : 'es'
}

function detectState(text: string): BuddyState {
  const lower = text.toLowerCase()
  const warnWords = ['careful', 'cuidado', 'high in carb', 'high calorie', 'watch out', 'limit', 'avoid', 'too much', 'demasiado', 'exceso', 'high carb', 'caution', 'alto en', 'reduce', 'be careful']
  const loveWords = ['great job', 'excellent', 'amazing', 'fantastic', 'wonderful', 'proud', 'congratulat', 'well done', 'progress', 'keep it up', 'excelente', 'increíble', 'fantástico', 'orgulloso', 'felicit', 'progreso', 'sigue así', 'bravo', "you're doing", 'lo estás haciendo']
  if (warnWords.some(w => lower.includes(w))) return 'warning'
  if (loveWords.some(w => lower.includes(w))) return 'love'
  return 'happy'
}

export function ChatWidget({ mealHistoryEnabled = false }: { mealHistoryEnabled?: boolean }) {
  const pathname = usePathname()
  if (pathname === '/my-aqslim/demo/buddy') {
    return (
      <Suspense fallback={null}>
        <DemoBuddyChatWidget mealHistoryEnabled={mealHistoryEnabled} />
      </Suspense>
    )
  }
  return <ChatWidgetContent mealHistoryEnabled={mealHistoryEnabled} />
}

function DemoBuddyChatWidget({ mealHistoryEnabled }: { mealHistoryEnabled: boolean }) {
  const searchParams = useSearchParams()
  const profileId = searchParams.get('profile')
  const buddyProfile = getBuddyDemoProfile(profileId)
  if (searchParams.get('meal') || (buddyProfile && !searchParams.get('prompt'))) return null
  return <ChatWidgetContent mealHistoryEnabled={mealHistoryEnabled} syntheticProfile={buddyProfile ? profileId ?? undefined : undefined} />
}

function ChatWidgetContent({ syntheticProfile, mealHistoryEnabled }: { syntheticProfile?: string; mealHistoryEnabled: boolean }) {
  const { userId } = useAuth()
  const pathname                  = usePathname()
  const router                    = useRouter()
  const inPatientPortal           = pathname.startsWith('/my-aqslim')
  const inDashboard               = pathname.startsWith('/dashboard')
  const compactLauncher           = inDashboard || pathname.startsWith('/food-scanner')
  const fullScreen                = inPatientPortal && pathname.endsWith('/buddy')
  const demo                      = pathname.startsWith('/my-aqslim/demo/')
  const [open, setOpen]           = useState(fullScreen)
  const [lang, setLang]           = useState<'es' | 'en'>('es')
  const [buddyState, setBuddyState] = useState<BuddyState>('idle')
  const [bubble, setBubble]       = useState('')
  const [talking, setTalking]     = useState(false)
  const [messages, setMessages]   = useState<Message[]>([])
  const [foodPreferences, setFoodPreferences] = useState<FoodPreferences | null>(null)
  const [preferencesDismissed, setPreferencesDismissed] = useState(false)
  const [editingPreferences, setEditingPreferences] = useState(false)
  const [readingRecommendation, setReadingRecommendation] = useState<string | null>(null)
  const recommendationDialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = recommendationDialogRef.current
    if (readingRecommendation && dialog && !dialog.open) dialog.showModal()
  }, [readingRecommendation])
  const [preferencesError, setPreferencesError] = useState(false)
  const [input, setInput]         = useState('')
  const [streaming, setStreaming] = useState(false)
  const [fontSize, setFontSize]   = useState(16)
  const [buddyContext, setBuddyContext] = useState<BuddyContextReference | null>(null)
  const foodScannerContext = pathname.startsWith('/food-scanner') ? buddyContext : null

  const MIN_FONT = 13
  const MAX_FONT = 25
  function increaseFontSize() { setFontSize(prev => Math.min(MAX_FONT, prev + 3)) }
  function decreaseFontSize() { setFontSize(prev => Math.max(MIN_FONT, prev - 3)) }

  const messagesRef    = useRef<HTMLDivElement>(null)
  const latestUserRef  = useRef<HTMLDivElement>(null)
  const pendingUserScrollRef = useRef(false)
  const inputRef       = useRef<HTMLTextAreaElement>(null)
  const idleTimerRef   = useRef<ReturnType<typeof setTimeout> | null>(null)
  const buddyStateRef  = useRef<BuddyState>('idle')
  const idleBubbleIdx  = useRef(0)

  useEffect(() => { buddyStateRef.current = buddyState }, [buddyState])

  const setStateWithTimeout = useCallback((state: BuddyState, message: string, duration = 5000) => {
    setBuddyState(state)
    setBubble(message)
    if (state !== 'idle' && state !== 'thinking') {
      setTalking(true)
      setTimeout(() => setTalking(false), 1400)
    }
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current)
    if (state !== 'idle' && state !== 'thinking') {
      idleTimerRef.current = setTimeout(() => {
        setBuddyState('idle')
        setBubble('')
      }, duration)
    }
  }, [])

  useEffect(() => {
    // @ts-expect-error window extension
    window.setAQBuddyState = (state: BuddyState, message: string) => setStateWithTimeout(state, message)
    function onEvent(e: Event) {
      const { state, message } = (e as CustomEvent).detail
      setStateWithTimeout(state, message)
    }
    window.addEventListener('aq-buddy', onEvent)
    return () => {
      // @ts-expect-error window extension
      delete window.setAQBuddyState
      window.removeEventListener('aq-buddy', onEvent)
    }
  }, [setStateWithTimeout])

  useEffect(() => {
    function openChat() { setOpen(true) }
    window.addEventListener('aq-buddy-open', openChat)
    return () => window.removeEventListener('aq-buddy-open', openChat)
  }, [])

  useEffect(() => {
    function acceptContext(value: unknown) {
      if (!value || typeof value !== 'object') return
      const candidate = value as Record<string, unknown>
      if (candidate.type !== 'food_scan') return
      if (typeof candidate.mealLogId !== 'string' || !/^rec[A-Za-z0-9]{14}$/.test(candidate.mealLogId)) return
      setBuddyContext({ type: 'food_scan', mealLogId: candidate.mealLogId })
    }

    try {
      const stored = sessionStorage.getItem(BUDDY_CONTEXT_KEY)
      if (stored) acceptContext(JSON.parse(stored))
    } catch {
      sessionStorage.removeItem(BUDDY_CONTEXT_KEY)
    }

    function onContext(event: Event) {
      acceptContext((event as CustomEvent).detail)
    }
    window.addEventListener('aq-buddy-context', onContext)
    return () => window.removeEventListener('aq-buddy-context', onContext)
  }, [])

  useEffect(() => {
    if (fullScreen) setOpen(true)
  }, [fullScreen])

  const preferencesEndpoint = mealHistoryEnabled && fullScreen && userId && (!demo || syntheticProfile)
    ? `/api/preview/aq-buddy-meal-preferences${syntheticProfile ? `?profile=${encodeURIComponent(syntheticProfile)}` : ''}`
    : null
  const [savingPreferences, setSavingPreferences] = useState(false)

  useEffect(() => {
    if (!preferencesEndpoint) return
    const abort = new AbortController()
    setFoodPreferences(null)
    setPreferencesDismissed(false)
    setEditingPreferences(new URLSearchParams(window.location.search).get('preferences') === '1')
    void fetch(preferencesEndpoint, { signal: abort.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) return
        const saved = await response.json()
        if (abort.signal.aborted) return
        setFoodPreferences(saved.preferences ? normalizeFoodPreferences(saved.preferences) : null)
        setPreferencesDismissed(saved.dismissed === true)
      })
      .catch(() => {})
    return () => abort.abort()
  }, [preferencesEndpoint, userId])

  async function saveFoodPreferences(preferences: FoodPreferences) {
    if (!preferencesEndpoint || savingPreferences) return
    setSavingPreferences(true)
    setPreferencesError(false)
    try {
      const response = await fetch(preferencesEndpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferences }),
      })
      if (!response.ok) throw new Error('preferences_save_failed')
      const saved = await response.json()
      setFoodPreferences(normalizeFoodPreferences(saved.preferences))
      setEditingPreferences(false)
    } catch {
      setPreferencesError(true)
    } finally {
      setSavingPreferences(false)
    }
  }

  function dismissFoodPreferences() {
    setPreferencesDismissed(true)
    if (!preferencesEndpoint) return
    void fetch(preferencesEndpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dismissed: true }),
    }).catch(() => {})
  }

  // A Home guidance link may carry a governed phase question. Prefill it for the
  // patient, but never auto-send: the patient keeps control of the conversation.
  useEffect(() => {
    if (!fullScreen) return
    const prompt = new URLSearchParams(window.location.search).get('prompt')?.trim()
    if (!prompt) return
    setInput(prompt.slice(0, 700))
  }, [fullScreen, pathname])

  useEffect(() => {
    if (!fullScreen) return

    window.scrollTo(0, 0)
    document.body.classList.add('aqb-fullscreen-active')
    return () => document.body.classList.remove('aqb-fullscreen-active')
  }, [fullScreen])

  useEffect(() => {
    function sync() { setLang(getLang()) }
    sync()
    window.addEventListener('aqslim-lang', sync)
    const observer = new MutationObserver(sync)
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => { window.removeEventListener('aqslim-lang', sync); observer.disconnect() }
  }, [])

  useEffect(() => {
    if (open || inDashboard) { setBubble(''); return }
    function showBubble() {
      if (buddyStateRef.current !== 'idle') return
      const bubbles = IDLE_BUBBLES[lang]
      setBubble(bubbles[idleBubbleIdx.current % bubbles.length])
      idleBubbleIdx.current++
      setTimeout(() => { if (buddyStateRef.current === 'idle') setBubble('') }, 3500)
    }
    const first    = setTimeout(showBubble, 1200)
    const interval = setInterval(showBubble, 10000)
    return () => { clearTimeout(first); clearInterval(interval) }
  }, [open, lang, inDashboard])

  useEffect(() => {
    if (open && messages.length === 0) {
      const welcome = foodScannerContext ? LABELS[lang].contextWelcome : LABELS[lang].welcome
      setMessages([{ id: 'welcome', role: 'assistant', content: welcome }])
      setStateWithTimeout('love', '¡Hola! 👋', 3500)
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const container = messagesRef.current
    if (!container) return

    if (pendingUserScrollRef.current && latestUserRef.current) {
      const top = latestUserRef.current.offsetTop - container.offsetTop - 12
      container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
      pendingUserScrollRef.current = false
      return
    }

    if (messages.length === 1) {
      container.scrollTop = container.scrollHeight
    }
  }, [messages.length])

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 80)
  }, [open])

  const t = LABELS[lang]

  async function send() {
    const text = input.trim()
    if (!text || streaming) return
    setInput('')

    const userMsg: Message = { id: crypto.randomUUID(), role: 'user', content: text }
    const history = [...messages, userMsg]
    pendingUserScrollRef.current = true
    setMessages(history)
    setStreaming(true)
    setBuddyState('thinking')
    setBubble(t.thinking)
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current)

    const assistantId = crypto.randomUUID()
    setMessages(prev => [...prev, { id: assistantId, role: 'assistant', content: '', feedbackEligible: true, question: text }])

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: history.map(m => ({ role: m.role, content: m.content })),
          context: foodScannerContext,
          syntheticProfile,
        }),
      })

      if (!res.ok || !res.body) {
        const failure = await res.json().catch(() => null) as { error?: string; correlationId?: string } | null
        setMessages(prev => { const n = [...prev]; n[n.length - 1] = {
          ...n[n.length - 1],
          content: t.error,
          errorCode: failure?.error || `http_${res.status}`,
          correlationId: failure?.correlationId,
        }; return n })
        setStateWithTimeout('warning', t.error)
        return
      }

      const reader  = res.body.getReader()
      const decoder = new TextDecoder()
      let full = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        full += decoder.decode(value, { stream: true })
        setMessages(prev => { const n = [...prev]; n[n.length - 1] = { ...n[n.length - 1], content: full }; return n })
      }

      const finalState = detectState(full)
      const preview = full.slice(0, 70).trim() + (full.length > 70 ? '…' : '')
      setStateWithTimeout(finalState, preview, 5000)
    } catch {
      setMessages(prev => { const n = [...prev]; n[n.length - 1] = { ...n[n.length - 1], content: t.error, errorCode: 'network_error' }; return n })
      setStateWithTimeout('warning', t.error)
    } finally {
      setStreaming(false)
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
  }

  function closeChat() {
    if (fullScreen) router.back()
    else setOpen(false)
  }

  return (
    <div className={`aqb-wrap${inPatientPortal ? ' aqb-wrap--portal' : ''}${inDashboard ? ' aqb-wrap--dashboard' : ''}${compactLauncher ? ' aqb-wrap--compact' : ''}${fullScreen ? ' aqb-wrap--fullscreen' : ''}${demo ? ' aqb-wrap--demo' : ''}${open ? ' aqb-wrap--open' : ''}`}>

      {compactLauncher ? (
        !open && !fullScreen ? (
          <button
            className="aqb-compact-launcher"
            onClick={() => setOpen(true)}
            aria-label={lang === 'es' ? 'Abrir AQ Buddy' : 'Open AQ Buddy'}
            title="AQ Buddy"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={STATE_IMAGES[buddyState]}
              alt=""
              className="aqb-compact-img"
              aria-hidden="true"
            />
            <span className="aqb-compact-label">
              {lang === 'es' ? '¿Hablamos?' : 'Let’s chat'}
            </span>
          </button>
        ) : null
      ) : (
        <>
          {!open && !fullScreen ? (
            <button
              className="aqb-mobile-launcher"
              onClick={() => setOpen(true)}
              aria-label={lang === 'es' ? 'Abrir AQ Buddy' : 'Open AQ Buddy'}
              title="AQ Buddy"
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M5.4 17.2 4 21l4.2-1.7c1.1.5 2.4.7 3.8.7 4.9 0 8.8-3.6 8.8-8s-3.9-8-8.8-8-8.8 3.6-8.8 8c0 2 .8 3.8 2.2 5.2Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                <circle cx="8.5" cy="12" r="1" fill="currentColor" />
                <circle cx="12" cy="12" r="1" fill="currentColor" />
                <circle cx="15.5" cy="12" r="1" fill="currentColor" />
              </svg>
            </button>
          ) : null}
          <button
            className={`aqb-mascot${talking ? ' aqb-mascot--talking' : ''}`}
            onClick={() => fullScreen ? undefined : setOpen(v => !v)}
            aria-label={open ? 'Close AQ Buddy' : 'Open AQ Buddy'}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={STATE_IMAGES[buddyState]}
              alt="AQ Buddy"
              className="aqb-img"
            />
            {!open && (
              <div className="aqb-cta-label">
                💬 {lang === 'es' ? '¡Habla conmigo!' : 'Chat with me!'}
              </div>
            )}
          </button>
        </>
      )}

      {bubble && !open && !compactLauncher && (
        <div className="aqb-bubble">
          <div className="aqb-bubble-text">{bubble}</div>
          <div className="aqb-bubble-tail" />
        </div>
      )}

      {open && (
        <div className="aqb-panel">
          <div className="aqb-panel-header">
            <div className="aqb-panel-identity">
              {fullScreen ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={STATE_IMAGES[buddyState]} alt="AQ Buddy" className="aqb-header-avatar" />
              ) : null}
              <div>
                <div className="aqb-panel-title">{t.title}</div>
                <div className="aqb-panel-subtitle">{t.subtitle}</div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                className="aqb-font-btn"
                onClick={decreaseFontSize}
                disabled={fontSize <= MIN_FONT}
                aria-label="Decrease font size"
              >
                A−
              </button>
              <button
                className="aqb-font-btn"
                onClick={increaseFontSize}
                disabled={fontSize >= MAX_FONT}
                aria-label="Increase font size"
              >
                A+
              </button>
              <button className="aqb-panel-close" onClick={closeChat} aria-label="Close">
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <path d="M2 2l14 14M16 2L2 16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
                </svg>
              </button>
            </div>
          </div>

          {preferencesEndpoint && editingPreferences && (
            <FoodPreferencePicker language={lang} initial={foodPreferences} saving={savingPreferences}
              error={preferencesError} onSave={saveFoodPreferences} onCancel={() => setEditingPreferences(false)} />
          )}
          {preferencesEndpoint && !editingPreferences && (
            <div className="aqb-persistent-feedback" style={{ padding: '8px 16px' }}>
              {!foodPreferences && !preferencesDismissed && isMealSuggestionRequest(input) && (
                <p>{lang === 'es' ? '¿Quieres que te sugiera platos más a tu gusto?' : 'Want meal ideas that better match your tastes?'}</p>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="aqb-font-btn" onClick={() => setEditingPreferences(true)}>
                  {foodPreferences
                    ? (lang === 'es' ? 'Editar mis preferencias' : 'Edit my preferences')
                    : (lang === 'es' ? 'Elegir mis preferencias' : 'Choose my preferences')}
                </button>
                {!foodPreferences && !preferencesDismissed && isMealSuggestionRequest(input) && (
                  <button type="button" className="aqb-font-btn" onClick={dismissFoodPreferences}>{lang === 'es' ? 'Ahora no' : 'Not now'}</button>
                )}
              </div>
            </div>
          )}
          {!fullScreen && (
            <div className="aqb-persistent-feedback">
              <PilotFeedback
                tool="AQ Buddy"
                language={lang}
                context={{ surface: 'aq_buddy_chat', messageCount: messages.length }}
                standalone
              />
            </div>
          )}

          <div ref={messagesRef} className="aqb-messages"
            style={editingPreferences ? { display: 'none' } : { minHeight: 0 }}>
            {fullScreen && (
              <details style={{ flexShrink: 0 }}>
                <summary className="aqb-font-btn" style={{ width: 'fit-content', cursor: 'pointer' }}>
                  {lang === 'es' ? 'Ayuda y reportes' : 'Help and reports'}
                </summary>
                <PilotFeedback
                  tool="AQ Buddy"
                  language={lang}
                  context={{ surface: 'aq_buddy_chat', messageCount: messages.length }}
                  standalone
                />
              </details>
            )}
            {messages.map((m, i) => (
              <div
                key={m.id}
                ref={m.role === 'user' ? latestUserRef : undefined}
                className={`aqb-msg-row ${m.role}${m.feedbackEligible ? ' aqb-msg-row--feedback' : ''}`}
              >
                <div className={`aqb-msg ${m.role}`} style={fullScreen && m.role === 'assistant' ? { fontSize, maxWidth: '100%' } : { fontSize }}>
                  {fullScreen && m.role === 'assistant' && m.content && m.question &&
                    isMealSuggestionRequest(m.question) && !m.errorCode &&
                    !(streaming && i === messages.length - 1) && (
                      <button type="button" className="aqb-font-btn" style={{ minHeight: 44, marginBottom: 10 }}
                        onClick={() => setReadingRecommendation(m.content)}>
                        {lang === 'es' ? 'Ver a pantalla completa' : 'View full screen'}
                      </button>
                  )}
                  {m.content
                    ? m.role === 'assistant' ? <ChatMessage content={m.content} /> : m.content
                    : (streaming && i === messages.length - 1)
                      ? <><span className="aqb-dot" /><span className="aqb-dot" /><span className="aqb-dot" /></>
                      : null}
                </div>
                {m.feedbackEligible && m.content && !(streaming && i === messages.length - 1) ? (
                  <div className="aqb-message-feedback">
                    <PilotFeedback
                      tool="AQ Buddy"
                      language={lang}
                      responseId={m.id}
                      context={{ question: m.question, response: m.content, errorCode: m.errorCode, correlationId: m.correlationId, foodScannerContext }}
                    />
                  </div>
                ) : null}
              </div>
            ))}
            {messages.length === 1 && !streaming ? (
              <button
                type="button"
                className="aqb-starter"
                onClick={() => {
                  setInput(foodScannerContext ? t.contextStarter : t.starter)
                  inputRef.current?.focus()
                }}
              >
                {foodScannerContext ? t.contextStarter : t.starter}
              </button>
            ) : null}
          </div>

          <div className="aqb-input-row" style={editingPreferences ? { display: 'none' } : undefined}>
            <textarea
              ref={inputRef}
              className="aqb-input"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={t.placeholder}
              rows={1}
              disabled={streaming}
              style={{ fontSize }}
            />
            <button className="aqb-send" onClick={send} disabled={!input.trim() || streaming} aria-label={t.send}>
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                <path d="M2 9h14M9 2l7 7-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
          </div>
        </div>
      )}

      {readingRecommendation && (
        <dialog ref={recommendationDialogRef}
          aria-label={lang === 'es' ? 'Recomendaciones de AQ Buddy' : 'AQ Buddy recommendations'}
          onClose={() => setReadingRecommendation(null)}
          style={{
            position: 'fixed', inset: 0, margin: 0, padding: 0, border: 0,
            width: '100%', height: '100%', maxWidth: 'none', maxHeight: 'none',
            background: '#161616', color: '#FAFAF8', overflowY: 'auto',
          }}>
          <header style={{
            position: 'sticky', top: 0, background: '#161616', zIndex: 1,
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
            padding: 'max(12px, env(safe-area-inset-top)) 16px 12px',
            borderBottom: '1px solid rgba(201,168,76,.35)',
          }}>
            <strong>{lang === 'es' ? 'Recomendaciones de AQ Buddy' : 'AQ Buddy recommendations'}</strong>
            <button type="button" className="aqb-font-btn" style={{ minHeight: 44 }}
              onClick={() => recommendationDialogRef.current?.close()}>
              {lang === 'es' ? 'Volver al chat' : 'Back to chat'}
            </button>
          </header>
          <article style={{
            maxWidth: 720, margin: '0 auto', padding: '20px 16px max(24px, env(safe-area-inset-bottom))',
            fontSize, lineHeight: 1.65, overflowWrap: 'anywhere',
          }}>
            <ChatMessage content={readingRecommendation} />
          </article>
        </dialog>
      )}
    </div>
  )
}
