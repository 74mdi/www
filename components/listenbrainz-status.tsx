'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type ListenBrainzTrack = {
  nowPlaying: boolean
  title: string
  album: string
  artist: string
  coverUrl: string | null
  listenedAt: number | null
}

type ListenBrainzResponse = {
  track?: ListenBrainzTrack | null
  error?: string
  stale?: boolean
}

type TrackSnapshot = {
  isNowPlaying: boolean
  title: string
  album: string
  artist: string
  coverUrl: string | null
}

const LISTENBRAINZ_ENDPOINT = '/api/listenbrainz/latest'
const VISIBLE_POLL_MS = 3000
const HIDDEN_POLL_MS = 30000
const REQUEST_TIMEOUT_MS = 4500
const MAX_FAILURE_BACKOFF_MS = 120000
const PREVIEW_GAP_PX = 8
const PREVIEW_MARGIN_PX = 8
function isHttpUrl(value: string | undefined): value is string {
  if (!value) return false
  return value.startsWith('https://') || value.startsWith('http://')
}

function normalizeTrack(payload: ListenBrainzResponse): TrackSnapshot | null {
  const rawTrack = payload.track
  if (!rawTrack) return null

  const title = rawTrack.title.trim()
  if (!title) return null

  return {
    isNowPlaying: rawTrack.nowPlaying,
    title,
    album: rawTrack.album,
    artist: rawTrack.artist,
    coverUrl: rawTrack.coverUrl && isHttpUrl(rawTrack.coverUrl) ? rawTrack.coverUrl : null,
  }
}

function createSignature(track: TrackSnapshot): string {
  return `${track.isNowPlaying ? '1' : '0'}|${track.title}|${track.album}|${track.artist}|${track.coverUrl ?? ''}`
}

async function fetchTrack(signal: AbortSignal): Promise<{
  track: TrackSnapshot | null
  error: string | null
}> {
  try {
    const requestUrl = `${LISTENBRAINZ_ENDPOINT}?_=${Date.now()}`
    const response = await fetch(requestUrl, {
      method: 'GET',
      cache: 'no-store',
      signal,
      headers: {
        Accept: 'application/json',
      },
    })

    if (!response.ok) {
      let serverError = ''
      try {
        const payload = (await response.json()) as ListenBrainzResponse
        serverError = payload.error?.trim() ?? ''
      } catch {
        serverError = ''
      }
      return {
        track: null,
        error:
          serverError || `ListenBrainz request failed (${response.status}).`,
      }
    }

    const payload = (await response.json()) as ListenBrainzResponse
    const track = normalizeTrack(payload)

    if (!track) {
      return {
        track: null,
        error: payload.error || 'No playable track found from ListenBrainz.',
      }
    }

    return { track, error: null }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { track: null, error: 'ListenBrainz request timed out.' }
    }

    return { track: null, error: 'Unable to reach ListenBrainz right now.' }
  }
}

export function ListenBrainzStatus() {
  const [track, setTrack] = useState<TrackSnapshot | null>(null)
  const [showDetails, setShowDetails] = useState(false)
  const [showCoverPreview, setShowCoverPreview] = useState(false)
  const [coverLoadFailed, setCoverLoadFailed] = useState(false)
  const [statusText, setStatusText] = useState('Loading ListenBrainz status...')
  const [previewPosition, setPreviewPosition] = useState({ left: 0, top: 0 })
  const signatureRef = useRef<string>('')
  const coverButtonRef = useRef<HTMLButtonElement | null>(null)
  const coverPreviewRef = useRef<HTMLDivElement | null>(null)
  const isClient = typeof window !== 'undefined'

  useEffect(() => {
    let isDisposed = false
    let failureCount = 0
    let timer: number | null = null
    let inFlightController: AbortController | null = null

    const clearTimer = () => {
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
    }

    const getBaseDelay = () =>
      document.visibilityState === 'visible' ? VISIBLE_POLL_MS : HIDDEN_POLL_MS

    const scheduleNext = (delayMs: number) => {
      clearTimer()
      timer = window.setTimeout(runPoll, delayMs)
    }

    const runPoll = async () => {
      inFlightController?.abort()
      const controller = new AbortController()
      inFlightController = controller

      const timeoutTimer = window.setTimeout(() => {
        controller.abort()
      }, REQUEST_TIMEOUT_MS)

      const { track: nextTrack, error } = await fetchTrack(controller.signal)
      window.clearTimeout(timeoutTimer)

      if (isDisposed) return

      if (nextTrack) {
        failureCount = 0
        const nextSignature = createSignature(nextTrack)

        if (nextSignature !== signatureRef.current) {
          signatureRef.current = nextSignature
          setTrack(nextTrack)
          setShowDetails(false)
          setCoverLoadFailed(false)
          setShowCoverPreview(false)
        }

        setStatusText('')
      } else {
        failureCount += 1
        setStatusText(error ?? 'ListenBrainz activity unavailable.')
      }

      const baseDelay = getBaseDelay()
      const nextDelay = nextTrack
        ? baseDelay
        : Math.min(
            baseDelay * 2 ** Math.min(failureCount - 1, 4),
            MAX_FAILURE_BACKOFF_MS,
          )

      scheduleNext(nextDelay)
    }

    const refreshSoon = () => {
      if (document.visibilityState !== 'visible') return
      scheduleNext(0)
    }

    runPoll()
    document.addEventListener('visibilitychange', refreshSoon)
    window.addEventListener('focus', refreshSoon)

    return () => {
      isDisposed = true
      clearTimer()
      inFlightController?.abort()
      document.removeEventListener('visibilitychange', refreshSoon)
      window.removeEventListener('focus', refreshSoon)
    }
  }, [])

  useEffect(() => {
    if (!showCoverPreview) return

    const updatePreviewPosition = () => {
      const button = coverButtonRef.current
      if (!button) return

      const rect = button.getBoundingClientRect()
      const previewSize = window.matchMedia('(min-width: 640px)').matches
        ? 128
        : 112

      const clampedLeft = Math.min(
        Math.max(rect.left, PREVIEW_MARGIN_PX),
        window.innerWidth - previewSize - PREVIEW_MARGIN_PX,
      )

      let top = rect.bottom + PREVIEW_GAP_PX
      if (top + previewSize > window.innerHeight - PREVIEW_MARGIN_PX) {
        top = Math.max(
          PREVIEW_MARGIN_PX,
          rect.top - previewSize - PREVIEW_GAP_PX,
        )
      }

      setPreviewPosition({ left: clampedLeft, top })
    }

    updatePreviewPosition()

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (coverButtonRef.current?.contains(target)) return
      if (coverPreviewRef.current?.contains(target)) return
      setShowCoverPreview(false)
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowCoverPreview(false)
      }
    }

    const handleViewportChange = () => {
      updatePreviewPosition()
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleEscape)
    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('scroll', handleViewportChange, true)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleEscape)
      window.removeEventListener('resize', handleViewportChange)
      window.removeEventListener('scroll', handleViewportChange, true)
    }
  }, [showCoverPreview])

  const showCover = Boolean(track?.coverUrl) && !coverLoadFailed
  const isNowPlaying = track?.isNowPlaying ?? false
  const statePrefix = isNowPlaying ? 'Listening to ' : 'Last listened to '
  const titleKey = track ? `${track.title}|${track.artist}` : 'no-track'

  return (
    <section className='mt-4'>
      <div className='flex items-center gap-2 text-rurikon-500'>
        {showCover ? (
          <div className='relative shrink-0'>
            <button
              ref={coverButtonRef}
              type='button'
              onClick={() => setShowCoverPreview((prev) => !prev)}
              className='block rounded-[3px] focus-visible:outline focus-visible:outline-rurikon-400 focus-visible:rounded-[3px] focus-visible:outline-offset-1 focus-visible:outline-dotted'
              aria-label='Toggle album cover preview'
              aria-expanded={showCoverPreview}
              aria-controls='listenbrainz-cover-preview'
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={track!.coverUrl!}
                alt='Current album cover'
                className='h-6 w-6 rounded-[3px] border border-rurikon-border object-cover transition-transform duration-200 ease-out hover:scale-105'
                loading='eager'
                decoding='async'
                draggable={false}
                onError={() => {
                  setCoverLoadFailed(true)
                  setShowCoverPreview(false)
                }}
              />
            </button>
          </div>
        ) : null}

        {track ? (
          <button
            type='button'
            onClick={() => setShowDetails((prev) => !prev)}
            className='min-w-0 flex-1 text-left decoration-from-font underline underline-offset-2 decoration-rurikon-300 hover:decoration-rurikon-600 focus-visible:outline focus-visible:outline-rurikon-400 focus-visible:rounded-xs focus-visible:outline-offset-1 focus-visible:outline-dotted'
            aria-expanded={showDetails}
            aria-controls='listenbrainz-track-details'
          >
            <span className='mr-1'>{statePrefix}</span>
            <strong
              key={titleKey}
              className='font-semibold text-rurikon-700 [overflow-wrap:anywhere] music-title-morph'
            >
              {track.title}
            </strong>
          </button>
        ) : (
          <p className='m-0 text-rurikon-400'>{statusText}</p>
        )}
      </div>

      {track && showDetails ? (
        <div id='listenbrainz-track-details' className='mt-2 text-sm text-rurikon-400'>
          <p className='m-0 [overflow-wrap:anywhere]'>
            album: <span className='text-rurikon-600'>{track.album || 'unknown'}</span>
          </p>
          <p className='m-0 [overflow-wrap:anywhere]'>
            artist: <span className='text-rurikon-600'>{track.artist || 'unknown'}</span>
          </p>
        </div>
      ) : null}

      {isClient && showCover
        ? createPortal(
            <div
              className='fixed inset-0 z-30 pointer-events-none'
              aria-hidden={!showCoverPreview}
            >
              <div
                ref={coverPreviewRef}
                id='listenbrainz-cover-preview'
                className={`absolute origin-top-left transition-all duration-200 ease-out ${showCoverPreview ? 'pointer-events-auto opacity-100 scale-100 translate-y-0' : 'pointer-events-none opacity-0 scale-95 -translate-y-1'}`}
                style={{
                  left: `${previewPosition.left}px`,
                  top: `${previewPosition.top}px`,
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={track!.coverUrl!}
                  alt='Album cover preview'
                  className='h-28 w-28 sm:h-32 sm:w-32 rounded-md border border-rurikon-border bg-[var(--surface-raised)] object-cover shadow-[var(--overlay-shadow)]'
                  loading='lazy'
                  decoding='async'
                  draggable={false}
                  onError={() => {
                    setCoverLoadFailed(true)
                    setShowCoverPreview(false)
                  }}
                />
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  )
}
