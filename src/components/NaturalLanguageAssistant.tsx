import React, { useState, useEffect, useRef, useCallback } from 'react'
import {
  type NaturalLanguageInterpretation,
  type OrbytMode,
  type WorkspacePage,
  type WorkspaceDeadline,
  type WorkspaceRecipe,
  type WorkspaceBlueprint,
  interpretNaturalLanguage,
  createWorkspacePage,
  createWorkspaceDeadline,
  deleteWorkspaceDeadline,
  deleteWorkspacePage,
  runWorkspaceRecipe,
  applyWorkspaceBlueprint,
} from '../lib/api'
import { type ActionContext } from '../lib/actions'

interface NaturalLanguageAssistantProps {
  isOpen: boolean
  onClose: () => void
  context: ActionContext
  activeMode: OrbytMode
  sessionToken?: string | null
  pages: WorkspacePage[]
  deadlines: WorkspaceDeadline[]
  recipes: WorkspaceRecipe[]
  blueprints: WorkspaceBlueprint[]
  onRefreshData?: () => void
  initialPrompt?: string
  autoListen?: boolean
}

// Web Speech API interface declarations for TypeScript
interface IWindowSpeechRecognition extends EventTarget {
  continuous: boolean
  interimResults: boolean
  lang: string
  start: () => void
  stop: () => void
  abort: () => void
  onstart: (() => void) | null
  onresult: ((event: SpeechRecognitionEvent) => void) | null
  onerror: ((event: { error: string; message?: string }) => void) | null
  onend: (() => void) | null
}

interface SpeechRecognitionEvent {
  results: {
    [index: number]: {
      [index: number]: {
        transcript: string
      }
      isFinal?: boolean
    }
    length: number
  }
}

export function NaturalLanguageAssistant({
  isOpen,
  onClose,
  context,
  activeMode,
  sessionToken,
  pages,
  deadlines,
  recipes,
  blueprints,
  onRefreshData,
  initialPrompt = '',
  autoListen = false,
}: NaturalLanguageAssistantProps) {
  const [inputText, setInputText] = useState('')
  const [isInterpreting, setIsInterpreting] = useState(false)
  const [isExecuting, setIsExecuting] = useState(false)
  const [interpretation, setInterpretation] = useState<NaturalLanguageInterpretation | null>(null)
  const [clarificationAnswer, setClarificationAnswer] = useState('')
  const [executionResult, setExecutionResult] = useState<{
    success: boolean
    message: string
    details?: string
  } | null>(null)

  // Voice State (Speech-to-Text & Text-to-Speech)
  const [isListening, setIsListening] = useState(false)
  const [speechSupported, setSpeechSupported] = useState(false)
  const [speechError, setSpeechError] = useState<string | null>(null)
  const [ttsEnabled, setTtsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('orbyt_tts_enabled') === 'true'
    } catch {
      return false
    }
  })

  const inputRef = useRef<HTMLInputElement>(null)
  const recognitionRef = useRef<IWindowSpeechRecognition | null>(null)

  // Check speech recognition capability on mount
  useEffect(() => {
    const speechRecClass =
      (window as unknown as { SpeechRecognition?: new () => IWindowSpeechRecognition }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => IWindowSpeechRecognition }).webkitSpeechRecognition

    if (speechRecClass) {
      setSpeechSupported(true)
    } else {
      setSpeechSupported(false)
    }
  }, [])

  // Spoken feedback helper (Text-to-Speech)
  const speakText = useCallback(
    (text: string) => {
      if (!ttsEnabled || typeof window === 'undefined' || !window.speechSynthesis) return
      try {
        window.speechSynthesis.cancel() // Stop any previous speech
        const cleanSpeech = text.replace(/[*_#`[\]()]/g, '')
        const utterance = new SpeechSynthesisUtterance(cleanSpeech)
        utterance.rate = 1.05
        utterance.pitch = 1.0
        utterance.lang = 'en-US'
        window.speechSynthesis.speak(utterance)
      } catch (e) {
        console.warn('Text-to-speech error:', e)
      }
    },
    [ttsEnabled]
  )

  // Toggle TTS
  const toggleTts = () => {
    setTtsEnabled((prev) => {
      const next = !prev
      try {
        localStorage.setItem('orbyt_tts_enabled', String(next))
      } catch {}
      return next
    })
  }

  // Voice Input (Speech Recognition) Handlers
  const startListening = useCallback(() => {
    setSpeechError(null)
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => IWindowSpeechRecognition }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => IWindowSpeechRecognition }).webkitSpeechRecognition

    if (!SpeechRec) {
      setSpeechError('Speech recognition is not supported in this browser. Please use keyboard input.')
      return
    }

    try {
      if (recognitionRef.current) {
        recognitionRef.current.abort()
      }

      const recognition = new SpeechRec()
      recognitionRef.current = recognition
      recognition.continuous = false
      recognition.interimResults = true
      recognition.lang = 'en-US'

      recognition.onstart = () => {
        setIsListening(true)
        setSpeechError(null)
      }

      recognition.onresult = (event: SpeechRecognitionEvent) => {
        let finalTranscript = ''
        let interimTranscript = ''
        for (let i = 0; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript
          } else {
            interimTranscript += event.results[i][0].transcript
          }
        }
        const text = finalTranscript || interimTranscript
        if (text) {
          setInputText(text)
        }
      }

      recognition.onerror = (event: { error: string; message?: string }) => {
        console.warn('Speech recognition error:', event)
        setIsListening(false)
        if (event.error === 'not-allowed') {
          setSpeechError('Microphone permission was denied. Please grant microphone access to use voice commands.')
        } else if (event.error === 'no-speech') {
          setSpeechError('No speech detected. Please try again.')
        } else if (event.error === 'network') {
          setSpeechError('Network error connecting to browser speech service.')
        } else {
          setSpeechError(`Voice input error: ${event.error}`)
        }
      }

      recognition.onend = () => {
        setIsListening(false)
      }

      recognition.start()
    } catch (err: unknown) {
      console.warn('Failed to start speech recognition:', err)
      setIsListening(false)
      setSpeechError('Could not start microphone. Check browser permissions.')
    }
  }, [])

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop()
      setIsListening(false)
    }
  }, [])

  // Initialize state on open
  useEffect(() => {
    if (isOpen) {
      setInterpretation(null)
      setExecutionResult(null)
      setClarificationAnswer('')
      setSpeechError(null)
      if (initialPrompt) {
        setInputText(initialPrompt)
        handleInterpret(initialPrompt)
      } else {
        setInputText('')
      }
      setTimeout(() => {
        inputRef.current?.focus()
        if (autoListen && speechSupported) {
          startListening()
        }
      }, 80)
    } else {
      stopListening()
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel()
      }
    }
  }, [isOpen, initialPrompt, autoListen, speechSupported, startListening, stopListening])

  // Interpret natural language text
  const handleInterpret = async (queryText?: string) => {
    const textToInterpret = (queryText !== undefined ? queryText : inputText).trim()
    if (!textToInterpret) return

    stopListening()
    setIsInterpreting(true)
    setInterpretation(null)
    setExecutionResult(null)
    setClarificationAnswer('')

    try {
      const res = await interpretNaturalLanguage(textToInterpret, activeMode, sessionToken || undefined)
      setInterpretation(res)

      if (res.clarificationNeeded && res.clarificationPrompt) {
        speakText(res.clarificationPrompt)
      } else if (!res.ok && res.error) {
        speakText(res.error)
      } else if (res.ok && res.interpretedText && !res.requiresConfirmation && !res.destructive) {
        // If it's a simple, non-destructive, non-consequential intent (like navigation or search), execute immediately
        if (['switch_mode', 'search_content', 'open_blueprints', 'navigate_dashboard', 'navigate_automations', 'navigate_settings'].includes(res.intent)) {
          handleExecute(res)
        } else {
          speakText(`I understood: ${res.interpretedText}. Click confirm or execute to apply.`)
        }
      } else if (res.ok && (res.requiresConfirmation || res.destructive)) {
        speakText(`Confirmation required: ${res.interpretedText}`)
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Interpretation service failed'
      setInterpretation({
        ok: false,
        intent: 'unsupported',
        error: msg,
      })
      speakText(`Error: ${msg}`)
    } finally {
      setIsInterpreting(false)
    }
  }

  // Answer a clarification question
  const handleClarificationSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!clarificationAnswer.trim() || !interpretation) return

    const combinedQuery = `${inputText} ${clarificationAnswer.trim()}`
    setInputText(combinedQuery)
    handleInterpret(combinedQuery)
  }

  // Safely execute the interpreted intent
  const handleExecute = async (targetInterpretation?: NaturalLanguageInterpretation) => {
    const inter = targetInterpretation || interpretation
    if (!inter || !inter.ok) return

    setIsExecuting(true)
    setExecutionResult(null)

    try {
      switch (inter.intent) {
        case 'switch_mode': {
          const mode = (inter.parameters?.mode as OrbytMode) || activeMode
          await context.switchMode(mode)
          setExecutionResult({
            success: true,
            message: `Switched workspace mode to ${mode}`,
          })
          speakText(`Switched to ${mode} mode`)
          break
        }

        case 'create_page': {
          const title = (inter.parameters?.title as string) || 'Untitled Page'
          const mode = (inter.parameters?.mode as OrbytMode) || activeMode
          const newPage = await createWorkspacePage(
            { title, mode, parent_page_id: null },
            sessionToken || undefined
          )
          onRefreshData?.()
          context.selectPage(newPage)
          setExecutionResult({
            success: true,
            message: `Created page "${newPage.title}" in ${newPage.mode} mode`,
            details: `Page ID: ${newPage.id}`,
          })
          speakText(`Created page "${newPage.title}"`)
          break
        }

        case 'search_content': {
          const query = (inter.parameters?.query as string) || ''
          onClose()
          context.openCommandPalette(query)
          break
        }

        case 'create_deadline': {
          const title = (inter.parameters?.title as string) || 'New Milestone'
          const dueDate = (inter.parameters?.due_date as string) || new Date().toISOString().split('T')[0]
          const mode = (inter.parameters?.mode as OrbytMode) || activeMode
          await createWorkspaceDeadline(
            { title, due_date: dueDate, mode },
            sessionToken || undefined
          )
          onRefreshData?.()
          setExecutionResult({
            success: true,
            message: `Created milestone "${title}" due on ${dueDate} (${mode} mode)`,
          })
          speakText(`Created deadline "${title}" due on ${dueDate}`)
          break
        }

        case 'open_blueprints': {
          onClose()
          if (context.openBlueprintsView) {
            context.openBlueprintsView()
          }
          break
        }

        case 'apply_blueprint': {
          const bpId = inter.blueprintId || (inter.parameters?.blueprint_id as string)
          const bpName = (inter.parameters?.blueprint_name as string) || 'Blueprint'
          if (!bpId) {
            throw new Error('Blueprint ID not resolved')
          }
          const res = await applyWorkspaceBlueprint(bpId, {}, sessionToken || undefined)
          if (res.ok) {
            onRefreshData?.()
            setExecutionResult({
              success: true,
              message: `Applied blueprint "${bpName}" successfully!`,
              details: `Applied mode: ${res.appliedMode}`,
            })
            speakText(`Blueprint "${bpName}" applied successfully`)
          } else {
            throw new Error(res.message || 'Failed to apply blueprint')
          }
          break
        }

        case 'run_recipe': {
          const recId = inter.recipeId || (inter.parameters?.recipe_id as string)
          const recName = (inter.parameters?.recipe_name as string) || 'Recipe'
          if (!recId) {
            throw new Error('Recipe ID not resolved')
          }
          const res = await runWorkspaceRecipe(recId, sessionToken || undefined)
          onRefreshData?.()
          if (res.success) {
            setExecutionResult({
              success: true,
              message: `Automation recipe "${recName}" executed successfully!`,
              details: `Executed ${res.run?.step_results?.length || 0} steps`,
            })
            speakText(`Automation recipe "${recName}" executed successfully`)
          } else {
            throw new Error(res.message || 'Recipe execution completed with errors')
          }
          break
        }

        case 'add_task': {
          const content = (inter.parameters?.content as string) || ''
          if (!context.selectedPage) {
            throw new Error('Please select a page first or create one to append checklist items.')
          }
          if (context.createChecklistItem) {
            await context.createChecklistItem(content)
            onRefreshData?.()
            setExecutionResult({
              success: true,
              message: `Added checklist task: "${content}"`,
            })
            speakText(`Added task "${content}"`)
          } else {
            throw new Error('Task creation action handler unavailable')
          }
          break
        }

        case 'navigate_dashboard': {
          onClose()
          context.goToDashboard()
          break
        }

        case 'navigate_automations': {
          onClose()
          context.openAutomationsView?.()
          break
        }

        case 'navigate_settings': {
          onClose()
          context.openSettingsModal()
          break
        }

        case 'delete_page': {
          const pageId = inter.pageId || (inter.parameters?.page_id as string)
          const pageTitle = (inter.parameters?.page_title as string) || 'Page'
          if (!pageId) {
            throw new Error('Page ID not resolved')
          }
          await deleteWorkspacePage(pageId, sessionToken || undefined)
          onRefreshData?.()
          setExecutionResult({
            success: true,
            message: `Permanently deleted page "${pageTitle}"`,
          })
          speakText(`Deleted page "${pageTitle}"`)
          break
        }

        case 'delete_deadline': {
          const dlId = inter.deadlineId || (inter.parameters?.deadline_id as string)
          const dlTitle = (inter.parameters?.deadline_title as string) || 'Milestone'
          if (!dlId) {
            throw new Error('Deadline ID not resolved')
          }
          await deleteWorkspaceDeadline(dlId, sessionToken || undefined)
          onRefreshData?.()
          setExecutionResult({
            success: true,
            message: `Deleted deadline "${dlTitle}"`,
          })
          speakText(`Deleted deadline "${dlTitle}"`)
          break
        }

        case 'view_analytics': {
          onClose()
          if (context.openAnalyticsModal) {
            context.openAnalyticsModal()
          }
          speakText('Opening workspace analytics')
          break
        }

        case 'view_revisions': {
          onClose()
          if (context.openRevisionsModal) {
            context.openRevisionsModal()
          }
          speakText('Opening revision history')
          break
        }

        case 'view_backlinks': {
          onClose()
          if (context.openBacklinksDrawer) {
            context.openBacklinksDrawer()
          }
          speakText('Opening linked references')
          break
        }

        default:
          throw new Error(`Execution not supported for intent: ${inter.intent}`)
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Execution failed'
      setExecutionResult({
        success: false,
        message: msg,
      })
      speakText(`Action failed: ${msg}`)
    } finally {
      setIsExecuting(false)
    }
  }

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div className="assistant-overlay" onClick={onClose}>
      <div className="assistant-modal" onClick={(e) => e.stopPropagation()}>
        {/* Modal Header */}
        <div className="assistant-header">
          <div className="assistant-title-row">
            <span className="assistant-icon">✨</span>
            <div>
              <h3>Ask Orbyt</h3>
              <p className="assistant-subtext">Natural language & voice assistant for workspace actions</p>
            </div>
          </div>
          <div className="assistant-header-actions">
            <button
              type="button"
              className={`assistant-tts-toggle ${ttsEnabled ? 'active' : ''}`}
              onClick={toggleTts}
              title={ttsEnabled ? 'Spoken audio response enabled (click to mute)' : 'Enable spoken audio response'}
            >
              {ttsEnabled ? '🔊 Voice Feedback: ON' : '🔈 Voice Feedback: OFF'}
            </button>
            <button type="button" className="assistant-close-btn" onClick={onClose} title="Close Assistant (Esc)">
              ✕
            </button>
          </div>
        </div>

        {/* Input Bar with Voice Toggle */}
        <form
          className="assistant-input-form"
          onSubmit={(e) => {
            e.preventDefault()
            handleInterpret()
          }}
        >
          <div className={`assistant-input-wrapper ${isListening ? 'listening' : ''}`}>
            <span className="input-sparkle">💬</span>
            <input
              ref={inputRef}
              type="text"
              className="assistant-text-input"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={isListening ? 'Listening to your voice...' : 'Type or speak a command in plain English...'}
              disabled={isInterpreting || isExecuting}
            />
            {inputText && (
              <button
                type="button"
                className="input-clear-btn"
                onClick={() => {
                  setInputText('')
                  setInterpretation(null)
                  setExecutionResult(null)
                }}
                title="Clear input"
              >
                ✕
              </button>
            )}
            {/* Microphone Button */}
            <button
              type="button"
              className={`assistant-mic-btn ${isListening ? 'active-listening' : ''} ${!speechSupported ? 'disabled' : ''}`}
              onClick={isListening ? stopListening : startListening}
              title={
                !speechSupported
                  ? 'Speech recognition is not supported in this browser'
                  : isListening
                  ? 'Stop listening'
                  : 'Start voice input (Speech-to-Text)'
              }
              disabled={!speechSupported || isInterpreting}
            >
              <span className="mic-icon">🎙️</span>
              {isListening && <span className="mic-pulse-ring" />}
            </button>
            <button
              type="submit"
              className="assistant-submit-btn"
              disabled={!inputText.trim() || isInterpreting || isExecuting}
            >
              {isInterpreting ? 'Thinking...' : 'Interpret'}
            </button>
          </div>
        </form>

        {/* Voice Status / Error Banner */}
        {isListening && (
          <div className="voice-listening-banner">
            <span className="voice-wave-anim">
              <span className="wave-bar" />
              <span className="wave-bar" />
              <span className="wave-bar" />
              <span className="wave-bar" />
            </span>
            <span>Listening... Speak your command clearly into your microphone</span>
          </div>
        )}

        {speechError && (
          <div className="voice-error-banner">
            <span>⚠️ {speechError}</span>
          </div>
        )}

        {/* Suggestion Chips */}
        {!interpretation && !executionResult && !isInterpreting && (
          <div className="assistant-suggestions-section">
            <span className="suggestions-label">
              Try asking ({pages.length} pages, {deadlines.length} milestones, {recipes.length} recipes, {blueprints.length} blueprints):
            </span>
            <div className="suggestions-grid">
              <button
                type="button"
                className="suggestion-chip"
                onClick={() => {
                  setInputText('Create a page called Sprint Planning.')
                  handleInterpret('Create a page called Sprint Planning.')
                }}
              >
                📄 "Create a page called Sprint Planning."
              </button>
              <button
                type="button"
                className="suggestion-chip"
                onClick={() => {
                  setInputText('Switch to Study mode.')
                  handleInterpret('Switch to Study mode.')
                }}
              >
                📚 "Switch to Study mode."
              </button>
              <button
                type="button"
                className="suggestion-chip"
                onClick={() => {
                  const query = pages.length > 0 ? `Find notes about ${pages[0].title}.` : 'Find my project notes about authentication.'
                  setInputText(query)
                  handleInterpret(query)
                }}
              >
                🔍 {pages.length > 0 ? `"Find notes about ${pages[0].title}."` : '"Find my project notes about authentication."'}
              </button>
              <button
                type="button"
                className="suggestion-chip"
                onClick={() => {
                  const dlPrompt = deadlines.length > 0 ? 'Create a deadline for next week.' : 'Create a deadline for Friday.'
                  setInputText(dlPrompt)
                  handleInterpret(dlPrompt)
                }}
              >
                🎯 {deadlines.length > 0 ? '"Create a deadline for next week."' : '"Create a deadline for Friday."'}
              </button>
              <button
                type="button"
                className="suggestion-chip"
                onClick={() => {
                  const bpPrompt = blueprints.length > 0 ? `Apply blueprint ${blueprints[0].name}.` : 'Show my available blueprints.'
                  setInputText(bpPrompt)
                  handleInterpret(bpPrompt)
                }}
              >
                📐 {blueprints.length > 0 ? `"Apply blueprint ${blueprints[0].name}."` : '"Show my available blueprints."'}
              </button>
              <button
                type="button"
                className="suggestion-chip"
                onClick={() => {
                  const recPrompt = recipes.length > 0 ? `Run my ${recipes[0].name} recipe.` : 'Run my morning setup recipe.'
                  setInputText(recPrompt)
                  handleInterpret(recPrompt)
                }}
              >
                ⚡ {recipes.length > 0 ? `"Run my ${recipes[0].name} recipe."` : '"Run my morning setup recipe."'}
              </button>
            </div>
          </div>
        )}

        {/* Interpreted Action Card */}
        {interpretation && (
          <div className="assistant-interpretation-card">
            {interpretation.ok ? (
              <div className="interpretation-content">
                <div className="interpretation-header">
                  <div className="intent-badge-wrap">
                    <span className="intent-icon">
                      {interpretation.intent === 'create_page' && '📄'}
                      {interpretation.intent === 'switch_mode' && '🪐'}
                      {interpretation.intent === 'search_content' && '🔍'}
                      {interpretation.intent === 'create_deadline' && '🎯'}
                      {interpretation.intent === 'open_blueprints' && '📐'}
                      {interpretation.intent === 'apply_blueprint' && '📐'}
                      {interpretation.intent === 'run_recipe' && '⚡'}
                      {interpretation.intent === 'add_task' && '☑️'}
                      {interpretation.intent === 'delete_page' && '🗑️'}
                      {interpretation.intent === 'delete_deadline' && '🗑️'}
                      {!['create_page', 'switch_mode', 'search_content', 'create_deadline', 'open_blueprints', 'apply_blueprint', 'run_recipe', 'add_task', 'delete_page', 'delete_deadline'].includes(interpretation.intent) && '✨'}
                    </span>
                    <span className="intent-name">Intent: {interpretation.intent.replace(/_/g, ' ').toUpperCase()}</span>
                  </div>
                  {interpretation.destructive && (
                    <span className="safety-badge-destructive">⚠️ Destructive Operation</span>
                  )}
                  {interpretation.requiresConfirmation && !interpretation.destructive && (
                    <span className="safety-badge-consequential">⚡ Confirmation Required</span>
                  )}
                </div>

                <div className="interpreted-summary-box">
                  <p className="interpreted-action-text">{interpretation.interpretedText}</p>
                  {interpretation.parameters && Object.keys(interpretation.parameters).length > 0 && (
                    <div className="interpreted-params-list">
                      {Object.entries(interpretation.parameters).map(([key, val]) => (
                        <div key={key} className="param-item">
                          <span className="param-key">{key}:</span>
                          <span className="param-val">{String(val)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Clarification prompt if information was missing */}
                {interpretation.clarificationNeeded && (
                  <form className="clarification-form" onSubmit={handleClarificationSubmit}>
                    <div className="clarification-bubble">
                      <span className="clarification-icon">❓</span>
                      <span>{interpretation.clarificationPrompt}</span>
                    </div>
                    <div className="clarification-input-row">
                      <input
                        type="text"
                        className="clarification-input"
                        value={clarificationAnswer}
                        onChange={(e) => setClarificationAnswer(e.target.value)}
                        placeholder="Type your answer to continue..."
                        autoFocus
                      />
                      <button type="submit" className="clarification-submit-btn" disabled={!clarificationAnswer.trim()}>
                        Continue
                      </button>
                    </div>
                  </form>
                )}

                {/* Execution Confirmation Actions */}
                {!interpretation.clarificationNeeded && !executionResult && (
                  <div className="interpretation-actions-bar">
                    <button
                      type="button"
                      className="assistant-cancel-btn"
                      onClick={() => setInterpretation(null)}
                      disabled={isExecuting}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={`assistant-execute-btn ${interpretation.destructive ? 'btn-danger' : 'btn-primary'}`}
                      onClick={() => handleExecute()}
                      disabled={isExecuting}
                    >
                      {isExecuting
                        ? 'Executing...'
                        : interpretation.destructive
                        ? 'Confirm & Delete Permanently'
                        : interpretation.requiresConfirmation
                        ? 'Confirm & Apply'
                        : 'Execute Action'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              (() => {
                const isAuthError = Boolean(
                  interpretation.error &&
                    (interpretation.error.toLowerCase().includes('authentication') ||
                      interpretation.error.toLowerCase().includes('sign in') ||
                      interpretation.error.toLowerCase().includes('unauthorized'))
                )
                const isServerOrReqError = Boolean(
                  interpretation.error &&
                    (interpretation.error.toLowerCase().includes('server error') ||
                      interpretation.error.toLowerCase().includes('malformed') ||
                      interpretation.error.toLowerCase().includes('failed to fetch') ||
                      interpretation.error.toLowerCase().includes('invalid response'))
                )

                return (
                  <div
                    className={`interpretation-error-card ${
                      isAuthError ? 'card-auth-error' : isServerOrReqError ? 'card-server-error' : 'card-unsupported'
                    }`}
                  >
                    <div className="error-header-row">
                      <span className="error-icon">{isAuthError ? '🔒' : isServerOrReqError ? '⚠️' : '💡'}</span>
                      <h4>
                        {isAuthError
                          ? 'Authentication Required'
                          : isServerOrReqError
                          ? 'Request Error'
                          : 'Unsupported Command'}
                      </h4>
                    </div>
                    <p className="error-message-text">{interpretation.error}</p>
                    <button
                      type="button"
                      className="error-dismiss-btn"
                      onClick={() => setInterpretation(null)}
                    >
                      {isAuthError ? 'Dismiss' : 'Try Another Command'}
                    </button>
                  </div>
                )
              })()
            )}
          </div>
        )}

        {/* Execution Result Banner */}
        {executionResult && (
          <div className={`execution-result-card ${executionResult.success ? 'success' : 'failure'}`}>
            <div className="result-status-row">
              <span className="result-icon">{executionResult.success ? '✅' : '❌'}</span>
              <div className="result-text-wrap">
                <h4>{executionResult.success ? 'Action Succeeded' : 'Action Failed'}</h4>
                <p>{executionResult.message}</p>
                {executionResult.details && <span className="result-details">{executionResult.details}</span>}
              </div>
            </div>
            <div className="result-actions-bar">
              <button
                type="button"
                className="result-action-btn"
                onClick={() => {
                  setInterpretation(null)
                  setExecutionResult(null)
                  setInputText('')
                  inputRef.current?.focus()
                }}
              >
                Ask Another Command
              </button>
              <button type="button" className="result-action-btn primary" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        )}

        {/* Footer info strip */}
        <div className="assistant-footer-strip">
          <span>Supported: Pages, Modes, Notes Search, Deadlines, Recipes, Blueprints, Checklist Tasks.</span>
          <span className="footer-shortcut-hint">Press <kbd>Esc</kbd> to exit</span>
        </div>
      </div>
    </div>
  )
}
