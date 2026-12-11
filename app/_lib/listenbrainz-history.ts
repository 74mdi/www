type ListenBrainzChartItem = {
  artist_name?: string
  artist_mbid?: string
  listen_count?: number
  release_mbid?: string
  release_name?: string
  track_name?: string
  caa_id?: number
  caa_release_mbid?: string
  additional_info?: {
    artwork_url?: string
  }
}

type ListenBrainzStatsResponse = {
  payload?: {
    stats?: {
      artists?: ListenBrainzChartItem[]
      recordings?: ListenBrainzChartItem[]
      releases?: ListenBrainzChartItem[]
    }
  }
}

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

type ListenBrainzListensResponse = {
  payload?: {
    listens?: ListenBrainzListen[]
  }
}

type ListenBrainzPlayingResponse = {
  payload?: {
    listening_now?: ListenBrainzListen | false
  }
}

type ChartItem = {
  name: string
  artist: string
  cover: string | null
  playCount: number
  url: string | null
}

export type ListeningHistoryTrack = {
  title: string
  artist: string
  album: string
  cover: string | null
  timestamp: number | null
  nowPlaying: boolean
}

export type ListeningCharts = {
  tracks: ChartItem[]
  artists: ChartItem[]
  albums: ChartItem[]
  moreArtistsUrl: string
}

export type ListeningPeriod =
  | 'all_time'
  | 'this_week'
  | 'this_month'
  | 'this_quarter'
  | 'this_90_days'
  | 'this_year'

const LISTENBRAINZ_USERNAME = '7amdi'
const LISTENBRAINZ_ENDPOINT = 'https://api.listenbrainz.org/1'

function coverFromMetadata(
  artworkUrl: string | undefined,
  releaseMbid: string | undefined,
): string | null {
  const artwork = artworkUrl?.trim()
  if (artwork && /^https?:\/\//i.test(artwork)) return artwork
  if (!releaseMbid) return null

  return `https://coverartarchive.org/release/${encodeURIComponent(releaseMbid)}/front-250`
}

function chartCoverUrl(item: ListenBrainzChartItem): string | null {
  return coverFromMetadata(
    item.additional_info?.artwork_url,
    item.caa_release_mbid || item.release_mbid,
  )
}

function listenCoverUrl(item: ListenBrainzListen): string | null {
  const info = item.track_metadata?.additional_info
  return coverFromMetadata(
    info?.artwork_url,
    info?.caa_release_mbid || info?.release_mbid,
  )
}

function musicBrainzUrl(mbid: string | undefined, type: 'artist' | 'release'): string | null {
  return mbid
    ? `https://musicbrainz.org/${type}/${encodeURIComponent(mbid)}`
    : null
}

async function fetchListenBrainz<T>(path: string, revalidate: number): Promise<T | null> {
  try {
    const response = await fetch(`${LISTENBRAINZ_ENDPOINT}${path}`, {
      next: { revalidate },
      headers: {
        Accept: 'application/json',
        'User-Agent': '7amdi-website/1.0 (https://7amdi.vercel.app/)',
      },
    })
    if (!response.ok) return null
    return (await response.json()) as T
  } catch {
    return null
  }
}

async function fetchStats(
  type: 'artists' | 'recordings' | 'releases',
  period: ListeningPeriod,
  count: number,
): Promise<ListenBrainzChartItem[]> {
  const username = encodeURIComponent(LISTENBRAINZ_USERNAME)
  const payload = await fetchListenBrainz<ListenBrainzStatsResponse>(
    `/stats/user/${username}/${type}?range=${period}&count=${count}`,
    300,
  )
  return payload?.payload?.stats?.[type] ?? []
}

function normalizeChartItem(
  item: ListenBrainzChartItem,
  kind: 'artist' | 'recording' | 'release',
): ChartItem | null {
  const name =
    kind === 'recording'
      ? item.track_name?.trim()
      : kind === 'release'
        ? item.release_name?.trim()
        : item.artist_name?.trim()
  if (!name) return null

  const artist = kind === 'artist' ? '' : item.artist_name?.trim() ?? ''
  return {
    name,
    artist,
    cover: chartCoverUrl(item),
    playCount:
      typeof item.listen_count === 'number' && Number.isFinite(item.listen_count)
        ? item.listen_count
        : 0,
    url:
      kind === 'artist'
        ? musicBrainzUrl(item.artist_mbid, 'artist')
        : kind === 'release'
          ? musicBrainzUrl(item.release_mbid, 'release')
          : null,
  }
}

export async function getListeningCharts(
  period: ListeningPeriod = 'all_time',
): Promise<ListeningCharts> {
  const username = encodeURIComponent(LISTENBRAINZ_USERNAME)
  const moreArtistsUrl = `https://listenbrainz.org/user/${username}/`
  const [rawArtists, rawTracks, rawReleases] = await Promise.all([
    fetchStats('artists', period, 5),
    fetchStats('recordings', period, 10),
    fetchStats('releases', period, 50),
  ])
  const artists = rawArtists.flatMap((item) => {
    const chartItem = normalizeChartItem(item, 'artist')
    return chartItem ? [chartItem] : []
  })
  const tracks = rawTracks.flatMap((item) => {
    const chartItem = normalizeChartItem(item, 'recording')
    return chartItem ? [chartItem] : []
  })
  const releases = rawReleases.flatMap((item) => {
    const chartItem = normalizeChartItem(item, 'release')
    return chartItem ? [chartItem] : []
  })
  const albums = releases.slice(0, 3)

  const albumCovers = new Map<string, string>()
  for (const album of releases) {
    if (album.cover && album.artist) {
      const key = album.artist.toLocaleLowerCase()
      if (!albumCovers.has(key)) albumCovers.set(key, album.cover)
    }
  }
  const artistsWithCovers = artists.map((artist) => ({
    ...artist,
    cover: artist.cover ?? albumCovers.get(artist.name.toLocaleLowerCase()) ?? null,
  }))
  const artistCovers = new Map<string, string>()
  for (const artist of artistsWithCovers) {
    if (artist.cover) artistCovers.set(artist.name.toLocaleLowerCase(), artist.cover)
  }

  return {
    tracks: tracks.map((track) => ({
      ...track,
      cover: track.cover ?? artistCovers.get(track.artist.toLocaleLowerCase()) ?? null,
    })),
    artists: artistsWithCovers,
    albums: albums.map((album) => ({
      ...album,
      cover: album.cover ?? albumCovers.get(album.artist.toLocaleLowerCase()) ?? null,
    })),
    moreArtistsUrl,
  }
}

function normalizeHistoryListen(
  listen: ListenBrainzListen,
  nowPlaying = false,
): ListeningHistoryTrack | null {
  const metadata = listen.track_metadata
  const title = metadata?.track_name?.trim()
  if (!title) return null
  const seconds = Number(listen.listened_at)

  return {
    title,
    artist: metadata?.artist_name?.trim() || 'Unknown artist',
    album: metadata?.release_name?.trim() || '',
    cover: listenCoverUrl(listen),
    timestamp:
      !nowPlaying && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
    nowPlaying,
  }
}

export async function getListeningHistory(): Promise<ListeningHistoryTrack[]> {
  const username = encodeURIComponent(LISTENBRAINZ_USERNAME)
  const [playingResponse, listensResponse] = await Promise.all([
    fetchListenBrainz<ListenBrainzPlayingResponse>(
      `/user/${username}/playing-now`,
      60,
    ),
    fetchListenBrainz<ListenBrainzListensResponse>(
      `/user/${username}/listens?count=50`,
      60,
    ),
  ])
  const currentListen = playingResponse?.payload?.listening_now
  const currentTrack =
    currentListen && normalizeHistoryListen(currentListen, true)
  const recentTracks = (listensResponse?.payload?.listens ?? []).flatMap((listen) => {
    const track = normalizeHistoryListen(listen)
    return track ? [track] : []
  })

  return currentTrack ? [currentTrack, ...recentTracks] : recentTracks
}
