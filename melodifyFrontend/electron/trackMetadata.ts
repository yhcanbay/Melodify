import { createReadStream, createWriteStream, promises as fs } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { parseFile } from 'music-metadata'

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/
const ID3_HEADER_SIZE = 10

export function getWebpageUrl(value: unknown) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) return undefined

  try {
    return new URL(value).href
  } catch {
    return undefined
  }
}

export function getYouTubeId(webpageUrl: unknown) {
  const validUrl = getWebpageUrl(webpageUrl)
  if (!validUrl) return undefined

  const url = new URL(validUrl)
  const [, section, pathId] = url.pathname.split('/')
  const host = url.hostname.replace(/^www\./, '')
  let id: string | null = null

  if (host === 'youtu.be') {
    id = section
  } else if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'm.youtube.com') {
    id = section === 'watch' ? url.searchParams.get('v') : null
    if (['shorts', 'live', 'embed', 'v'].includes(section)) id = pathId
  }

  return id && YOUTUBE_ID.test(id) ? id : undefined
}

export function getLegacyYouTubeId(fileName: string) {
  return fileName.match(/\[([A-Za-z0-9_-]{11})\]\.[^.]+$/)?.[1]
}

export async function readTrackTags(filePath: string) {
  try {
    const { common, native } = await parseFile(filePath, { skipCovers: true })
    const sourceTags = Object.values(native).flat()
      .filter(({ id }) => ['WOAS', 'WAS', 'TXXX:purl', 'purl'].includes(id))
      .map(({ value }) => value)
    const webpageUrl = sourceTags.map(getWebpageUrl).find(Boolean)
      ?? (common.comment ?? []).map(({ text }) => getWebpageUrl(text)).find(getYouTubeId)

    return {
      title: common.title?.trim() || undefined,
      artist: common.artist,
      album: common.album,
      albumArtist: common.albumartist,
      genres: common.genre,
      composers: common.composer,
      year: common.year,
      webpageUrl,
    }
  } catch {
    return {}
  }
}

function id3Frame(id: string, body: Buffer) {
  const header = Buffer.alloc(ID3_HEADER_SIZE)
  header.write(id, 'ascii')
  header.writeUInt32BE(body.length, 4)
  return Buffer.concat([header, body])
}

export async function writeDownloadSourceTags(
  inputPath: string,
  outputPath: string,
  webpageUrl: string,
  sourceInfo: Record<string, unknown>,
) {
  // FFmpeg writes the URL as custom text. Add standard ID3 source and comment frames for file browsers.
  const header = Buffer.alloc(ID3_HEADER_SIZE)
  const input = await fs.open(inputPath, 'r')
  try {
    const { bytesRead } = await input.read(header)
    if (bytesRead !== header.length || header.toString('ascii', 0, 3) !== 'ID3' ||
        header[3] !== 3 || header[5] !== 0) {
      throw new Error('İndirilen MP3 dosyasının ID3 etiketleri okunamadı.')
    }
  } finally {
    await input.close()
  }

  const source = id3Frame('WOAS', Buffer.from(webpageUrl, 'latin1'))
  const comment = id3Frame('COMM', Buffer.from(`\0eng\0${webpageUrl}`, 'latin1'))
  // ID3v2.3 readers can treat slashes in text frames as value separators.
  const json = JSON.stringify(sourceInfo).replace(/\//g, '\\u002f')
  const details = id3Frame('TXXX', Buffer.concat([
    Buffer.from([1]), // UTF-16 with a byte order mark
    Buffer.from(`\uFEFFYouTube metadata\0\uFEFF${json}`, 'utf16le'),
  ]))

  const frames = Buffer.concat([source, comment, details])
  let tagSize = frames.length + header.subarray(6).reduce((size, byte) => (size << 7) | byte, 0)
  for (let offset = 9; offset >= 6; offset--) {
    header[offset] = tagSize & 0x7f
    tagSize >>>= 7
  }

  // Retain FFmpeg's frames, artwork and audio byte for byte.
  await pipeline(
    Readable.from([header, frames]),
    async function* (prefix) {
      yield* prefix
      yield* createReadStream(inputPath, { start: ID3_HEADER_SIZE })
    },
    createWriteStream(outputPath, { flags: 'wx' }),
  )
}
