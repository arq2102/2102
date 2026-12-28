// Количества в базе хранятся в сотых долях: 150 = 1,5
import { askAssistant } from './assistant'
import { authenticate } from './auth'
import { CommonsBusyError, findPictures } from './commons'
import { checkPicture, drawProduct, GOOD_SCORE, improvePhoto, toBase64, type Drawing, type ProductInfo } from './draw'
import { getStock, StockRoom } from './stock-room'

export { StockRoom }

const SCALE = 100
const MAX_QTY = 1_000_000

class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// 4006 — кончился бесплатный дневной лимит Workers AI. Он общий для картинок и помощника
// и обновляется в 00:00 UTC, то есть в 5:00 по времени Казахстана
function checkAiLimit(error: unknown) {
  if (/\b4006\b|daily free allocation/.test(String(error))) {
    throw new ApiError(429, 'Дневной лимит ИИ закончился. Он обновится в 5:00 утра')
  }
}

// --- Проверка входных данных ---

async function readJson(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    throw new ApiError(415, 'Нужен Content-Type: application/json')
  }
  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    throw new ApiError(400, 'Неверный JSON')
  }
  return body as Record<string, unknown>
}

function text(value: unknown, field: string, required = true, maxLength = 200) {
  const result = typeof value === 'string' ? value.trim() : ''
  if (required && !result) throw new ApiError(400, `Заполните поле «${field}»`)
  if (result.length > maxLength) throw new ApiError(400, `Поле «${field}» слишком длинное`)
  return result
}

// Переводит 1.5 в 150
function toHundredths(value: unknown, field: string, allowZero = false) {
  if (typeof value !== 'number' || !(value >= 0) || value > MAX_QTY) {
    throw new ApiError(400, `${field}: введите число от 0 до ${MAX_QTY}`)
  }
  const result = Math.round(value * SCALE)
  if (Math.abs(value * SCALE - result) > 1e-6) {
    throw new ApiError(400, `${field}: не больше двух знаков после запятой`)
  }
  if (!allowZero && result === 0) {
    throw new ApiError(400, `${field}: должно быть больше нуля`)
  }
  return result
}

function checkWhole(unit: string, qty: number) {
  if (unit === 'шт' && qty % SCALE !== 0) {
    throw new ApiError(400, 'Штучный товар: нужно целое количество')
  }
}

// --- Товары ---

type ProductRow = { stock: number; price: number; low: number }

const SELECT_PRODUCTS = `SELECT p.id, p.sku, p.name, p.description, p.category, p.color, p.image, p.unit, p.price,
            p.image_author AS imageAuthor, p.image_license AS imageLicense, p.image_source AS imageSource,
            p.min_qty / 100.0 AS minQty,
            COALESCE(s.qty, 0) / 100.0 AS stock,
            COALESCE(s.qty, 0) < p.min_qty AS low
     FROM products p
     LEFT JOIN stock s ON s.product_id = p.id`

async function listProducts(env: Env) {
  const { results } = await env.DB.prepare(
    `${SELECT_PRODUCTS} ORDER BY p.category, p.name`,
  ).all<ProductRow>()

  return results.map((product) => ({ ...product, low: product.low === 1 }))
}

async function getProduct(id: number, env: Env) {
  const product = await env.DB.prepare(`${SELECT_PRODUCTS} WHERE p.id = ?`)
    .bind(id)
    .first<ProductRow>()
  if (!product) throw new ApiError(404, 'Товар не найден')
  return { ...product, low: product.low === 1 }
}

function productFields(body: Record<string, unknown>) {
  const price = body.price ?? 0
  if (typeof price !== 'number' || !Number.isInteger(price) || price < 0) {
    throw new ApiError(400, 'Цена: целое число тенге')
  }
  return {
    sku: text(body.sku, 'Артикул'),
    name: text(body.name, 'Название'),
    description: text(body.description, 'Описание', false, 1000),
    category: text(body.category, 'Категория'),
    color: text(body.color, 'Цвет', false),
    minQty: toHundredths(body.minQty ?? 0, 'Минимальный остаток', true),
    price,
  }
}

// Автор, лицензия и страница картинки. Ссылку принимаем только на Wikimedia Commons:
// она показывается на сайте, и чужой адрес туда попасть не должен
function pictureCredit(body: Record<string, unknown>) {
  const source = text(body.imageSource, 'Источник картинки', false, 1000)
  if (!source) return { author: '', license: '', source: '' }
  if (!source.startsWith('https://commons.wikimedia.org/')) {
    throw new ApiError(400, 'Источник картинки: нужна ссылка на Wikimedia Commons')
  }
  return {
    author: text(body.imageAuthor, 'Автор картинки', false),
    license: text(body.imageLicense, 'Лицензия картинки', false),
    source,
  }
}

async function createProduct(request: Request, env: Env, ctx: ExecutionContext) {
  const body = await readJson(request)
  const p = productFields(body)
  if (body.unit !== 'м' && body.unit !== 'шт') {
    throw new ApiError(400, 'Единица: «м» или «шт»')
  }
  const stock = toHundredths(body.stock ?? 0, 'Начальный остаток', true)
  checkWhole(body.unit, stock)

  const credit = pictureCredit(body)
  const image = await savePicture(body.picture, env)

  // batch выполняет оба запроса вместе: товар не появится без остатка
  const [result] = await orDeletePicture(image, env, env.DB.batch([
    env.DB.prepare(
      `INSERT INTO products (sku, name, description, category, color, unit, min_qty, price, image,
                             image_author, image_license, image_source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(p.sku, p.name, p.description, p.category, p.color, body.unit, p.minQty, p.price, image,
      credit.author, credit.license, credit.source),
    env.DB.prepare(
      'INSERT INTO stock (product_id, qty) SELECT id, ?2 FROM products WHERE sku = ?1',
    ).bind(p.sku, stock),
  ]))

  notifyProducts(ctx, image, body.picture)
  return Response.json({ id: result.meta.last_row_id, image }, { status: 201 })
}

// Единицу измерения не меняем: по ней уже могли быть операции
async function updateProduct(id: number, request: Request, env: Env, ctx: ExecutionContext) {
  const body = await readJson(request)
  const p = productFields(body)

  const product = await env.DB.prepare('SELECT unit, image FROM products WHERE id = ?')
    .bind(id)
    .first<{ unit: string; image: string }>()
  if (!product) throw new ApiError(404, 'Товар не найден')

  // Остаток приходит, только если его исправили: иначе форма, открытая давно,
  // затёрла бы изменения с других устройств
  const stock = body.stock === undefined ? null : toHundredths(body.stock, 'Остаток', true)
  if (stock !== null) checkWhole(product.unit, stock)
  const credit = pictureCredit(body)
  const image = await savePicture(body.picture, env)

  const queries = [
    env.DB.prepare(
      // Рисунок из images/ привязан к артикулу: при новом артикуле запоминаем старый ключ
      `UPDATE products
       SET image = CASE
             WHEN ?8 <> '' THEN ?8
             WHEN image = '' AND sku <> ?1 THEN sku
             ELSE image
           END,
           sku = ?1, name = ?2, category = ?3, color = ?4, min_qty = ?5, price = ?6,
           description = ?7,
           -- Подпись меняется только вместе с картинкой
           image_author = CASE WHEN ?8 <> '' THEN ?10 ELSE image_author END,
           image_license = CASE WHEN ?8 <> '' THEN ?11 ELSE image_license END,
           image_source = CASE WHEN ?8 <> '' THEN ?12 ELSE image_source END
       WHERE id = ?9`,
    ).bind(p.sku, p.name, p.category, p.color, p.minQty, p.price, p.description, image, id,
      credit.author, credit.license, credit.source),
  ]
  if (stock !== null) {
    queries.push(
      env.DB.prepare(
        `INSERT INTO stock (product_id, qty) SELECT id, ?2 FROM products WHERE id = ?1
         ON CONFLICT (product_id) DO UPDATE SET qty = ?2`,
      ).bind(id, stock),
    )
  }
  await orDeletePicture(image, env, env.DB.batch(queries))

  if (stock !== null) notifyStock(ctx)
  notifyProducts(ctx, image, body.picture)
  if (image) ctx.waitUntil(deletePicture(product.image, env))
  return Response.json({ id, image })
}

// Вместе с товаром удаляются его остаток и история операций
async function deleteProduct(id: number, env: Env, ctx: ExecutionContext) {
  const product = await env.DB.prepare('SELECT image FROM products WHERE id = ?')
    .bind(id)
    .first<{ image: string }>()
  if (!product) throw new ApiError(404, 'Товар не найден')

  await env.DB.batch([
    env.DB.prepare('DELETE FROM movements WHERE product_id = ?').bind(id),
    env.DB.prepare('DELETE FROM stock WHERE product_id = ?').bind(id),
    env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id),
  ])

  notifyProducts(ctx)
  ctx.waitUntil(deletePicture(product.image, env))
  return Response.json({ id })
}

// --- Операции ---

// in: приход, out: расход, adjust: qty = фактический остаток после пересчёта
async function addMovement(request: Request, env: Env) {
  const body = await readJson(request)
  const { productId, type } = body
  if (type !== 'in' && type !== 'out' && type !== 'adjust') {
    throw new ApiError(400, 'Тип операции: in, out или adjust')
  }
  if (!Number.isInteger(productId)) throw new ApiError(400, 'Не выбран товар')
  const qty = toHundredths(body.qty, 'Количество', type === 'adjust')
  const comment = text(body.comment, 'Комментарий', false)

  const product = await env.DB.prepare('SELECT unit FROM products WHERE id = ?')
    .bind(productId)
    .first<{ unit: string }>()
  if (!product) throw new ApiError(404, 'Товар не найден')
  checkWhole(product.unit, qty)

  const stock = '(SELECT COALESCE(SUM(qty), 0) FROM movements WHERE product_id = ?1)'
  const sql = {
    in: { delta: '?3', guard: 'TRUE' },
    out: { delta: '-?3', guard: `${stock} >= ?3` },
    adjust: { delta: `?3 - ${stock}`, guard: `${stock} <> ?3` },
  }[type]

  // Проверка и запись одним запросом, чтобы два расхода не увели склад в минус
    const author = decodeURIComponent(request.headers.get('x-user') ?? '')
  const result = await env.DB.prepare(
    `INSERT INTO movements (product_id, type, qty, comment, author)
     SELECT ?1, ?2, ${sql.delta}, ?4, ?5 WHERE ${sql.guard}`,
  )
    .bind(productId, type, qty, comment, author)
    .run()

  if (!result.meta.changes) {
    throw new ApiError(
      409,
      type === 'out' ? 'Недостаточно товара на складе' : 'Остаток уже такой',
    )
  }
  return Response.json({ ok: true }, { status: 201 })
}

async function listMovements(productId: string | null, env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT m.id, m.product_id AS productId, p.name, p.unit, m.type,
            m.qty / 100.0 AS qty, m.comment, m.author,
            replace(m.created_at, ' ', 'T') || 'Z' AS createdAt
     FROM movements m
     JOIN products p ON p.id = m.product_id
     WHERE ?1 IS NULL OR m.product_id = ?1
     ORDER BY m.id DESC
     LIMIT 100`,
  )
    .bind(productId === null ? null : Number(productId))
    .all()

  return results
}

// --- Общие остатки ---

// Комната одна на весь склад, поэтому имя всегда одно и то же
const stockRoom = (ctx: ExecutionContext) =>
  (ctx.exports.StockRoom as unknown as DurableObjectNamespace<StockRoom>).getByName('main')

// Рассылка идёт в фоне: если она не удалась, остаток всё равно сохранён
function notifyStock(ctx: ExecutionContext) {
  ctx.waitUntil(stockRoom(ctx).notify().catch(console.error))
}

// Сообщает открытым страницам об изменении из редактора
function notifyProducts(ctx: ExecutionContext, image = '', picture: unknown = null) {
  const sent = image && typeof picture === 'string' ? picture : null
  ctx.waitUntil(stockRoom(ctx).notifyProducts(image, sent).catch(console.error))
}

// delta: любое число, плюс — добавить, минус — списать
async function changeStock(request: Request, env: Env, ctx: ExecutionContext) {
  const { id, delta } = await readJson(request)
  if (!Number.isInteger(id)) throw new ApiError(400, 'id: нужен номер товара')
  if (typeof delta !== 'number') throw new ApiError(400, 'delta: нужно число')
  const change = Math.sign(delta) * toHundredths(Math.abs(delta), 'Количество')

  const product = await env.DB.prepare('SELECT unit FROM products WHERE id = ?')
    .bind(id)
    .first<{ unit: string }>()
  if (!product) throw new ApiError(404, 'Товар не найден')
  checkWhole(product.unit, change)

  // Проверяет и считает сама база одним запросом: одновременные нажатия
  // с разных устройств не теряются и не уводят остаток в минус
  const result = await env.DB.prepare(
    `INSERT INTO stock (product_id, qty)
     SELECT p.id, MAX(0, ?2)
     FROM products p
     LEFT JOIN stock s ON s.product_id = p.id
     WHERE p.id = ?1 AND COALESCE(s.qty, 0) + ?2 >= 0
     ON CONFLICT (product_id) DO UPDATE SET qty = stock.qty + ?2`,
  )
    .bind(id, change)
    .run()

  if (!result.meta.changes) throw new ApiError(409, 'Недостаточно товара на складе')

  notifyStock(ctx)
  return Response.json(await getStock(env))
}

// --- Рисунки ---

// Ключи картинок из редактора: pic-… и ai-… (так они назывались раньше)
const isPicture = (key: string) => key.startsWith('pic-') || key.startsWith('ai-')
const JPEG_URL = 'data:image/jpeg;base64,'
const MAX_PICTURE = 2_000_000

// Картинка приходит со страницы как строка data:image/jpeg;base64,…
function parsePicture(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith(JPEG_URL)) {
    throw new ApiError(400, 'Картинка: нужен JPEG')
  }
  if (value.length > MAX_PICTURE) throw new ApiError(413, 'Картинка слишком большая')
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = Uint8Array.from(atob(value.slice(JPEG_URL.length)), (char) => char.charCodeAt(0))
  } catch {
    throw new ApiError(400, 'Картинка повреждена')
  }
  // С этих трёх байтов начинается любой JPEG
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new ApiError(400, 'Картинка повреждена')
  }
  return bytes
}

// Кладёт картинку в KV и возвращает её ключ. Пустая строка — картинку не меняли.
// Ключ каждый раз новый, поэтому браузер и KV не покажут старую картинку
async function savePicture(value: unknown, env: Env) {
  if (value === undefined || value === null) return ''
  const bytes = parsePicture(value)
  const key = `pic-${crypto.randomUUID()}`
  await env.IMAGES.put(key, bytes)
  return key
}

// Удаляет только картинки из редактора, рисунки из images/ остаются
async function deletePicture(key: string, env: Env) {
  if (isPicture(key)) await env.IMAGES.delete(key).catch(console.error)
}

// Если товар не сохранился, его новая картинка в KV не нужна
async function orDeletePicture<T>(key: string, env: Env, saving: Promise<T>) {
  try {
    return await saving
  } catch (error) {
    await deletePicture(key, env)
    throw error
  }
}

function productInfo(body: Record<string, unknown>): ProductInfo {
  return {
    name: text(body.name, 'Название'),
    description: text(body.description, 'Описание', false, 1000),
    category: text(body.category, 'Категория', false),
    color: text(body.color, 'Цвет', false),
  }
}

// Модель смотрит на картинку товара и отвечает: тот ли это товар и что не так
async function reviewPicture(request: Request, env: Env) {
  const body = await readJson(request)
  const info = productInfo(body)
  const photo = parsePicture(body.photo)
  const { good, score, comment } = await checkPicture(photo, info, env).catch((error) => {
    console.error(`Workers AI (check): ${error}`)
    checkAiLimit(error)
    throw new ApiError(502, 'ИИ не смог проверить картинку, попробуйте ещё раз')
  })
  return Response.json({
    good,
    best: 0,
    attempts: [{ model: '', picture: body.photo, score, comment }],
  })
}

// Ищет фото товара в Wikimedia Commons. best — номер самой подходящей, -1 — ни одна не подошла
async function findInCommons(request: Request, env: Env) {
  const info = productInfo(await readJson(request))
  const { query, pictures } = await findPictures(info, env).catch((error) => {
    console.error(`Поиск картинок: ${error}`)
    checkAiLimit(error)
    if (error instanceof CommonsBusyError) {
      throw new ApiError(503, 'Wikimedia Commons сейчас занята, попробуйте через минуту')
    }
    throw new ApiError(502, 'Не удалось найти картинки, попробуйте ещё раз')
  })
  const top = Math.max(...pictures.map((picture) => picture.score ?? -1))
  return Response.json({
    query,
    best: top >= GOOD_SCORE ? pictures.findIndex((picture) => picture.score === top) : -1,
    pictures: pictures.map(({ jpeg, ...picture }) => ({
      ...picture,
      picture: JPEG_URL + toBase64(jpeg),
    })),
  })
}

// Готовит картинку для просмотра в редакторе. В KV она попадёт, когда товар сохранят
async function preparePicture(action: string, request: Request, env: Env) {
  const body = await readJson(request)
  let drawing: Promise<Drawing>
  if (action === 'improve') {
    drawing = improvePhoto(parsePicture(body.photo), env)
  } else {
    drawing = drawProduct(productInfo(body), env)
  }
  const { jpeg, good, best, attempts } = await drawing.catch((error) => {
    console.error(`Workers AI (${action}): ${error}`)
    checkAiLimit(error)
    // Фильтр модели: чаще всего срабатывает на логотипы известных марок
    if (String(error).includes('flagged')) {
      throw new ApiError(
        422,
        action === 'improve'
          ? 'ИИ отклонил это фото. Так бывает, если на нём виден логотип известной марки. ' +
            'Выберите картинку без логотипа или сохраните эту как есть'
          : 'ИИ отклонил это описание. Уберите название марки и попробуйте ещё раз',
      )
    }
    throw new ApiError(502, 'ИИ не смог подготовить картинку, попробуйте позже')
  })
  return Response.json({
    picture: JPEG_URL + jpeg,
    check: {
      good,
      best,
      attempts: attempts.map(({ jpeg, ...attempt }) => ({
        ...attempt,
        picture: jpeg && JPEG_URL + jpeg,
      })),
    },
  })
}

// Рисунки лежат в KV. Ключ — артикул (файлы из images/) или pic-… (из редактора).
// Для товара без рисунка отдаём default
async function getImage(encodedKey: string, env: Env) {
  let key = 'default'
  try {
    key = decodeURIComponent(encodedKey)
  } catch {
    // Испорченный адрес: останется default
  }
  // Ключ в KV не длиннее 512 байт
  const known = new TextEncoder().encode(key).length <= 512
  const image = known ? await env.IMAGES.get(key, 'arrayBuffer') : null
  const body = image ?? (await env.IMAGES.get('default', 'arrayBuffer'))
  if (!body) throw new ApiError(404, 'Рисунок не найден')

  return new Response(body, {
    headers: {
      'Content-Type': image && isPicture(key) ? 'image/jpeg' : 'image/svg+xml',
      // Коробку не запоминаем: настоящий рисунок может появиться в любой момент
      'Cache-Control': image ? 'private, max-age=3600' : 'no-store',
      // SVG — это документ: запрещаем в нём скрипты
      'Content-Security-Policy': "default-src 'none'",
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

// --- Помощник ---

const MAX_QUESTIONS_PER_DAY = 100

async function answerQuestion(request: Request, env: Env, ctx: ExecutionContext) {
  const question = text((await readJson(request)).question, 'Вопрос', true, 500)
  // Вопрос считаем до обращения к модели: неудачные тоже тратят лимит Workers AI
  if (!(await stockRoom(ctx).takeQuestion(MAX_QUESTIONS_PER_DAY))) {
    throw new ApiError(
      429,
      `Сегодня складу уже задали ${MAX_QUESTIONS_PER_DAY} вопросов. Спросите завтра`,
    )
  }
  const reply = await askAssistant(question, env).catch((error) => {
    console.error(`Workers AI (assistant): ${error}`)
    checkAiLimit(error)
    throw new ApiError(502, 'Помощник не смог ответить, попробуйте ещё раз')
  })
  return Response.json(reply)
}

// --- Сводка ---

async function getStats(env: Env) {
  const products = await listProducts(env)
  return {
    positions: products.length,
    low: products.filter((p) => p.low).length,
    totalValue: Math.round(products.reduce((sum, p) => sum + p.stock * p.price, 0)),
  }
}

// --- Маршруты ---

async function route(request: Request, env: Env, ctx: ExecutionContext) {
  const { pathname, searchParams } = new URL(request.url)
  const method = request.method
  const productId = pathname.match(/^\/api\/products\/(\d+)$/)?.[1]

  if (pathname === '/api/products' && method === 'GET') {
    return Response.json(await listProducts(env))
  }
  if (pathname === '/api/products' && method === 'POST') {
    return createProduct(request, env, ctx)
  }
  if (productId && method === 'GET') {
    return Response.json(await getProduct(Number(productId), env))
  }
  if (productId && method === 'PUT') {
    return updateProduct(Number(productId), request, env, ctx)
  }
  if (productId && method === 'DELETE') {
    return deleteProduct(Number(productId), env, ctx)
  }
  if (pathname === '/api/movements' && method === 'GET') {
    return Response.json(await listMovements(searchParams.get('productId'), env))
  }
  if (pathname === '/api/movements' && method === 'POST') {
    return addMovement(request, env)
  }
  if (pathname === '/api/stock' && method === 'GET') {
    return Response.json(await getStock(env))
  }
  if (pathname === '/api/stock' && method === 'POST') {
    return changeStock(request, env, ctx)
  }
  if (pathname === '/api/stock/ws' && method === 'GET') {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      throw new ApiError(426, 'Нужен WebSocket')
    }
    return stockRoom(ctx).fetch(request)
  }
  if (pathname === '/api/images/check' && method === 'POST') {
    return reviewPicture(request, env)
  }
  if (pathname === '/api/images/search' && method === 'POST') {
    return findInCommons(request, env)
  }
  const imageKey = pathname.match(/^\/api\/images\/([^/]+)$/)?.[1]
  if (imageKey && method === 'GET') {
    return getImage(imageKey, env)
  }
  const action = pathname.match(/^\/api\/images\/(draw|improve)$/)?.[1]
  if (action && method === 'POST') {
    return preparePicture(action, request, env)
  }
  if (pathname === '/api/assistant' && method === 'POST') {
    return answerQuestion(request, env, ctx)
  }
  if (pathname === '/api/stats' && method === 'GET') {
    return Response.json(await getStats(env))
  }
  throw new ApiError(404, 'Не найдено')
}

export default {
  async fetch(request, env, ctx) {
    const user = await authenticate(request, env)
    
        if (user instanceof Response) return user

    // Сами файлы сайта отдаём только после входа
    if (!new URL(request.url).pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request)
    }

    // Имя для истории операций подставляет только сервер
    const verified = new Request(request)
    verified.headers.set('x-user', encodeURIComponent(user))

    try {
      return await route(verified, env, ctx)
    } catch (error) {
      if (error instanceof ApiError) {
        return Response.json({ error: error.message }, { status: error.status })
      }
      if (String(error).includes('UNIQUE')) {
        return Response.json({ error: 'Такой артикул уже есть' }, { status: 409 })
      }
      console.error(error)
      return Response.json({ error: 'Ошибка сервера' }, { status: 500 })
    }
  },
} satisfies ExportedHandler<Env>