// «Найти в интернете»: картинки товара из Wikimedia Commons, ключ не нужен.
// 1) Gemma переводит название в короткий запрос на английском;
// 2) ищем фото в Commons и скачиваем до пяти уменьшенных копий;
// 3) Gemma смотрит на каждую и ставит оценку
import { askGemma, checkPicture, productText, type ProductInfo } from './draw'

const SEARCH = 'https://commons.wikimedia.org/w/rest.php/v1/search/page'
const API = 'https://commons.wikimedia.org/w/api.php'
const HEADERS = { 'User-Agent': 'product-image-search-bot/1.0' }
const PICTURE_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org']
const MAX_PICTURES = 5
const MAX_DOWNLOADS = 3 // Wikimedia просит не больше трёх запросов одновременно
const MAX_BYTES = 1_400_000
const TIMEOUT = 15_000

const QUERY = `Translate the product from an electrical supplies warehouse into a short search query for photos on Wikimedia Commons. Answer with 2 or 3 common English words and nothing else: the type of the product and, if it matters for the look, one feature. No ratings, sizes, article numbers or colours.
For these products answer exactly like this: Автомат — DIN rail circuit breaker; УЗО — residual current device; Кабель ВВГнг — electrical cable copper; Выключатель — light switch; Щиток — distribution board; Розетка с заземлением — Schuko socket; Лампа 10 Вт — LED bulb; Клеммник WAGO — WAGO connector; Изолента — electrical tape.`

export type FoundPicture = {
  jpeg: Uint8Array<ArrayBuffer>
  title: string
  page: string // страница файла в Commons
  author: string
  license: string
  score: number | null // null — проверить не получилось
  comment: string
}

// Wikimedia перегружена или просит подождать
export class CommonsBusyError extends Error {}

type FileInfo = {
  title: string
  imageinfo?: {
    thumburl?: string
    descriptionurl: string
    mime: string
    extmetadata?: Record<string, { value: unknown } | undefined>
  }[]
}

async function get(url: URL) {
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT) })
  if (response.status === 429 || response.status === 503) {
    throw new CommonsBusyError(`${url.hostname}: ${response.status}`)
  }
  if (!response.ok) throw new Error(`${url.hostname}: ${response.status}`)
  return response
}

// Находит названия файлов, а вторым запросом узнаёт их адреса, авторов и лицензии
async function search(query: string) {
  const searchUrl = new URL(SEARCH)
  searchUrl.search = new URLSearchParams({
    q: `${query} filemime:image/jpeg`,
    limit: '20',
  }).toString()
  const { pages = [] } = await (await get(searchUrl)).json<{ pages?: { title: string }[] }>()
  // Поиск находит и статьи, а нам нужны только файлы
  const titles = pages
    .map((page) => page.title)
    .filter((title) => /^File:.*\.jpe?g$/i.test(title))
    .slice(0, MAX_PICTURES)
  if (titles.length === 0) return []

  const infoUrl = new URL(API)
  infoUrl.search = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    titles: titles.join('|'),
    prop: 'imageinfo',
    iiprop: 'url|mime|extmetadata',
    iiurlwidth: '500',
    iiextmetadatafilter: 'Artist|LicenseShortName',
  }).toString()
  const result = await (await get(infoUrl)).json<{
    error?: { code: string; info: string }
    query?: { pages: FileInfo[] }
  }>()
  if (result.error) {
    const text = `Commons: ${result.error.code} ${result.error.info}`
    throw /busy|ratelimited|maxlag/i.test(text) ? new CommonsBusyError(text) : new Error(text)
  }
  // Ответ приходит в другом порядке, возвращаем порядок поиска
  const files = new Map(result.query?.pages.map((file) => [file.title, file]))
  return titles.flatMap((title) => files.get(title) ?? [])
}

// В Commons автор приходит с HTML-разметкой
const plain = (value: unknown) =>
  String(value ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 100)

async function download(address: string) {
  const url = new URL(address)
  if (url.protocol !== 'https:' || !PICTURE_HOSTS.includes(url.hostname)) {
    throw new Error(`чужой адрес картинки: ${url.hostname}`)
  }
  const jpeg = new Uint8Array(await (await get(url)).arrayBuffer())
  if (jpeg.length > MAX_BYTES || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) {
    throw new Error('картинка не подходит: нужен небольшой JPEG')
  }
  return jpeg
}

export async function findPictures(product: ProductInfo, env: Env) {
  const answer = await askGemma(QUERY, productText(product), env)
  // Оставляем только слова: в запросе не должно быть команд поиска
  const query = answer.split('\n')[0].replace(/[^a-z0-9 -]/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
  if (!query) throw new Error(`модель не составила запрос: ${answer.slice(0, 100)}`)

  const files = await search(query)
  const found: (FoundPicture | null)[] = files.map(() => null)
  let next = 0
  let failure: unknown

  // Три «работника» берут картинки по очереди: скачали, проверили, взяли следующую
  const worker = async () => {
    while (next < files.length) {
      const index = next++
      const { title, imageinfo } = files[index]
      const info = imageinfo?.[0]
      if (!info?.thumburl || info.mime !== 'image/jpeg') continue
      try {
        const jpeg = await download(info.thumburl)
        const verdict = await checkPicture(jpeg, product, env).catch((error) => {
          console.error(`Workers AI (check): ${error}`)
          return null
        })
        found[index] = {
          jpeg,
          title: title.replace(/^File:|\.\w+$/g, ''),
          page: info.descriptionurl,
          author: plain(info.extmetadata?.Artist?.value),
          license: plain(info.extmetadata?.LicenseShortName?.value),
          score: verdict?.score ?? null,
          comment: verdict?.comment ?? 'Проверить не получилось, посмотрите сами',
        }
      } catch (error) {
        // Одна картинка не скачалась — показываем остальные
        console.error(`Commons: ${error}`)
        if (!(failure instanceof CommonsBusyError)) failure = error
      }
    }
  }
  await Promise.all(Array.from({ length: MAX_DOWNLOADS }, worker))

  const pictures = found.filter((picture) => picture !== null)
  // Файлы есть, но ни один не скачался: это сбой, а не «ничего не нашлось»
  if (pictures.length === 0 && failure) throw failure
  console.log(`Commons «${query}»: ${pictures.map((p) => p.score).join(', ') || 'ничего'}`)
  return { query, pictures }
}
