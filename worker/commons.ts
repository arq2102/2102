// «Найти в интернете»: картинки товара из Wikimedia Commons, ключ не нужен.
// 1) Gemma переводит название в три коротких запроса разными словами;
// 2) ищем фото в Commons, и Gemma по названиям файлов отбирает пять подходящих;
// 3) скачиваем их уменьшенные копии, Gemma смотрит на каждую и ставит оценку
import { askGemma, checkPicture, productText, type ProductInfo } from './draw'

const SEARCH = 'https://commons.wikimedia.org/w/rest.php/v1/search/page'
const API = 'https://commons.wikimedia.org/w/api.php'
const HEADERS = { 'User-Agent': 'product-image-search-bot/1.0' }
const PICTURE_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org']
const MAX_QUERIES = 3
const MAX_PICTURES = 5
const MAX_DOWNLOADS = 3 // Wikimedia просит не больше трёх запросов одновременно
const MAX_BYTES = 1_400_000
const TIMEOUT = 15_000
const MAX_WAIT = 10 // секунд

const QUERY = `You search Wikimedia Commons for a photo of a product from an electrical supplies warehouse. Write 3 different short search queries, one per line, nothing else:
1) the exact English name of the product type;
2) the German name of the product type, because many such photos have German titles;
3) another common English name or abbreviation.
Each query has 2 or 3 words, one word only in German. No ratings, sizes, article numbers or colours.
For these products answer exactly like this:
Автомат: miniature circuit breaker / Leitungsschutzschalter / MCB circuit breaker
УЗО: residual current device / Fehlerstromschutzschalter / RCCB
Кабель ВВГнг: NYM cable / Stromkabel / copper power cable
Розетка с заземлением: Schuko socket / Schuko Steckdose / power socket
Розетка без заземления: Europlug socket / Steckdose / ungrounded socket
Выключатель: light switch / Lichtschalter / rocker light switch
Лампа 10 Вт: LED bulb / LED Lampe / LED lamp E27
Клеммник WAGO: WAGO connector / WAGO Klemme / splicing connector
Изолента: electrical tape / Isolierband / insulating tape`

const PICK = `You choose photos for a shop catalogue by their file names. You get a product (in Russian) and a numbered list of files from Wikimedia Commons. Choose the 5 files that most likely show this type of product close up. The rating, size and brand may differ. File names tell little, so choose the best guesses, never refuse. Brand or model names together with the product type are a good sign. Avoid if possible: panels and cabinets full of devices, buildings, installation work, damaged, opened or antique items, books, diagrams, people and other products. Different series of photos are better than five shots of one item. Answer only with 5 numbers, best first, separated by commas.`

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

// Одинаковые запросы Cloudflare помнит час, чтобы реже обращаться к Wikimedia
const CACHE = { cacheEverything: true, cacheTtlByStatus: { '200-299': 3600, '300-599': -1 } }

async function get(url: URL, retry = true): Promise<Response> {
  const response = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(TIMEOUT),
    cf: CACHE,
  })
  if (response.status === 429 || response.status === 503) {
    await response.body?.cancel()
    // Wikimedia сама говорит, сколько секунд подождать. Недолго — ждём и пробуем ещё раз
    const seconds = Number(response.headers.get('Retry-After')) || 3
    console.log(`Commons: ${url.hostname} ${response.status}, просит подождать ${seconds} с`)
    if (!retry || seconds > MAX_WAIT) throw new CommonsBusyError(`${url.hostname}: ${response.status}`)
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000))
    return get(url, false)
  }
  if (!response.ok) throw new Error(`${url.hostname}: ${response.status}`)
  return response
}

// Названия файлов по одному запросу
async function searchTitles(query: string) {
  const url = new URL(SEARCH)
  url.search = new URLSearchParams({ q: `${query} filemime:image/jpeg`, limit: '20' }).toString()
  const { pages = [] } = await (await get(url)).json<{ pages?: { title: string }[] }>()
  // Поиск находит и статьи, а нам нужны только файлы
  return pages.map((page) => page.title).filter((title) => /^File:.*\.jpe?g$/i.test(title))
}

// Все найденные названия без повторов: сначала первые по каждому запросу, потом вторые…
async function searchAll(queries: string[]) {
  const results = await Promise.allSettled(queries.map(searchTitles))
  const lists = results.map((result) => (result.status === 'fulfilled' ? result.value : []))
  const longest = Math.max(...lists.map((list) => list.length))
  const titles = Array.from({ length: longest }, (_, i) => lists.flatMap((list) => list[i] ?? []))
  // Один запрос не прошёл — хватит остальных. Ничего не нашли из-за сбоя — это ошибка
  const failed = results.find((result) => result.status === 'rejected')
  if (longest === 0 && failed) throw failed.reason
  return [...new Set(titles.flat())]
}

// Модель читает названия и отсеивает щиты, схемы и чужие товары ещё до скачивания
async function pickTitles(titles: string[], product: ProductInfo, env: Env) {
  if (titles.length === 0) return []
  const list = titles.map((title, i) => `${i + 1}. ${title.replace(/^File:|\.\w+$/g, '')}`).join('\n')
  const answer = await askGemma(PICK, `Product: ${productText(product)}\n\nFiles:\n${list}`, env)
  const picked = (answer.match(/\d+/g) ?? []).flatMap((number) => titles[Number(number) - 1] ?? [])
  // Назвала меньше пяти — добираем первыми из поиска
  return [...new Set([...picked, ...titles])].slice(0, MAX_PICTURES)
}

// Адреса картинок, авторы и лицензии
async function fileInfo(titles: string[]) {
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

// Оставляем только слова: в запросе не должно быть команд поиска
const cleanQuery = (line: string) =>
  line.replace(/^\s*\d+[.)]/, '').replace(/[^a-zäöüß0-9 -]/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)

export async function findPictures(product: ProductInfo, env: Env) {
  const answer = await askGemma(QUERY, productText(product), env)
  const queries = [...new Set(answer.split(/[\n/]/).map(cleanQuery).filter(Boolean))].slice(0, MAX_QUERIES)
  if (queries.length === 0) throw new Error(`модель не составила запрос: ${answer.slice(0, 100)}`)

  const query = queries.join(', ')
  const titles = await searchAll(queries)
  const files = await fileInfo(await pickTitles(titles, product, env))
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
  console.log(`Commons «${query}», файлов ${titles.length}: ${pictures.map((p) => p.score).join(', ') || 'ничего'}`)
  return { query, pictures }
}
