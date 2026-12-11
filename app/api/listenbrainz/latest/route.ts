import { NextResponse } from 'next/server'

type ListenBrainzListen = {
  listened_at?: number
  track_metadata?: {
    artist_name?: string
    track_name?: string
    release_name?: string
    additional_info?: {
      artwork_url?: string
      caa_release_mbid?: string
      release_mbid?: string
    }
  }
}

type ListenBrainzResponse = {
  payload?: {
    listening_now?: ListenBrainzListen | false
    listens?: ListenBrainzListen[]
  }
}

type TrackPayload = {
  nowPlaying: boolean
  title: string
  album: string
  artist: string
  coverUrl: string | null
  listenedAt: number | null
}

type LatestSongResponse = {
  track?: TrackPayload | null
  error?: string
  stale?: boolean
}

const LISTENBRAINZ_USERNAME = '7amdi'
const LISTENBRAINZ_ENDPOINT = 'https://api.listenbrainz.org/1'
const REQUEST_TIMEOUT_MS = 5_000
const FRESH_CACHE_MS = 8_000
const STALE_CACHE_MS = 15 * 60_000

type CacheEntry = {
  track: TrackPayload
  fetchedAtMs: number
}

let cacheEntry: CacheEntry | null = null
let inflightTrackRequest: Promise<TrackPayload> | null = null

function coverUrl(listen: ListenBrainzListen): string | null {
  const info = listen.track_metadata?.additional_info
  const artwork = info?.artwork_url?.trim()
  if (artwork && /^https?:\/\//i.test(artwork)) return artwork

  const releaseMbid = info?.caa_release_mbid || info?.release_mbid
  return releaseMbid
    ? `https://coverartarchive.org/release/${encodeURIComponent(releaseMbid)}/front-250`
    : null
}

function normalizeListen(
  listen: ListenBrainzListen | undefined,
  nowPlaying: boolean,
): TrackPayload | null {
  if (!listen) return null

  const metadata = listen?.track_metadata
  const title = metadata?.track_name?.trim()
  if (!title) return null

  const listenedAt = Number(listen?.listened_at)
  return {
    nowPlaying,
    title,
    album: metadata?.release_name?.trim() ?? '',
    artist: metadata?.artist_name?.trim() ?? '',
    coverUrl: coverUrl(listen),
    listenedAt:
      !nowPlaying && Number.isFinite(listenedAt) && listenedAt > 0
        ? listenedAt * 1000
        : null,
  }
}

function createPublicCacheHeaders(cacheState: string): HeadersInit {
  return {
    'Cache-Control': 'public, max-age=0, s-maxage=8, stale-while-revalidate=52',
    'X-Listenbrainz-Cache': cacheState,
  }
}

function createNoStoreHeaders(): HeadersInit {
  return { 'Cache-Control': 'no-store' }
}

async function fetchListen(
  path: string,
  signal: AbortSignal,
): Promise<ListenBrainzResponse> {
  const response = await fetch(`${LISTENBRAINZ_ENDPOINT}${path}`, {
    headers: {
      Accept: 'application/json',
      'User-Agent': '7amdi-website/1.0 (https://7amdi.vercel.app/)',
    },
    cache: 'no-store',
    signal,
  })

  if (!response.ok) {
    throw new Error(`ListenBrainz API request failed (${response.status}).`)
  }
  return (await response.json()) as ListenBrainzResponse
}

async function fetchLatestTrack(): Promise<TrackPayload> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const username = encodeURIComponent(LISTENBRAINZ_USERNAME)
    const nowPlayingPayload = await fetchListen(
      `/user/${username}/playing-now`,
      controller.signal,
    )
    const currentListen = nowPlayingPayload.payload?.listening_now
    const currentTrack =
      currentListen && normalizeListen(currentListen, true)
    if (currentTrack) return currentTrack

    const listensPayload = await fetchListen(
      `/user/${username}/listens?count=1`,
      controller.signal,
    )
    const latestListen = listensPayload.payload?.listens?.[0]
    const latestTrack = normalizeListen(latestListen, false)
    if (!latestTrack) {
      throw new Error('ListenBrainz did not return a valid track.')
    }
    return latestTrack
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('ListenBrainz request timed out.')
    }
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

export async function GET() {
  const now = Date.now()

  if (cacheEntry && now - cacheEntry.fetchedAtMs < FRESH_CACHE_MS) {
    return NextResponse.json<LatestSongResponse>(
      { track: cacheEntry.track },
      { status: 200, headers: createPublicCacheHeaders('fresh') },
    )
  }

  if (!inflightTrackRequest) {
    inflightTrackRequest = fetchLatestTrack()
      .then((track) => {
        cacheEntry = { track, fetchedAtMs: Date.now() }
        return track
      })
      .finally(() => {
        inflightTrackRequest = null
      })
  }

  try {
    const track = await inflightTrackRequest
    return NextResponse.json<LatestSongResponse>(
      { track },
      { status: 200, headers: createPublicCacheHeaders('live') },
    )
  } catch (error) {
    if (cacheEntry && now - cacheEntry.fetchedAtMs < STALE_CACHE_MS) {
      return NextResponse.json<LatestSongResponse>(
        {
          track: cacheEntry.track,
          stale: true,
          error: 'Using cached ListenBrainz data because the live request failed.',
        },
        { status: 200, headers: createPublicCacheHeaders('stale-fallback') },
      )
    }

    const message =
      error instanceof Error ? error.message : 'Unable to fetch ListenBrainz track.'
    return NextResponse.json<LatestSongResponse>(
      { track: null, error: message },
      { status: 503, headers: createNoStoreHeaders() },
    )
  }
}
