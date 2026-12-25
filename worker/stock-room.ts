import { DurableObject } from 'cloudflare:workers'

// { "id товара": остаток }. У товара без строки в stock остаток 0.
// В базе количества хранятся в сотых долях: 150 = 1,5
export async function getStock(env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, COALESCE(s.qty, 0) / 100.0 AS qty
     FROM products p
     LEFT JOIN stock s ON s.product_id = p.id`,
  ).all<{ id: number; qty: number }>()

  return Object.fromEntries(results.map((row) => [row.id, row.qty]))
}

// Сообщение «товары изменились». image и picture есть, если поменяли картинку
export type ProductsMessage = { type: 'products'; image: string; picture: string | null }

// Длиннее не рассылаем: страницы возьмут такую картинку из KV
const MAX_PICTURE = 900_000

/** Одна «комната» на весь склад: держит WebSocket всех открытых страниц */
export class StockRoom extends DurableObject<Env> {
  #lastNotify = 0

  // Подключение новой страницы
  fetch() {
    const { 0: client, 1: server } = new WebSocketPair()
    // acceptWebSocket даёт объекту «спать» между сообщениями, не разрывая соединения
    this.ctx.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  // Остаток изменился: читаем базу и рассылаем всем
  async notify() {
    const current = ++this.#lastNotify
    const message = JSON.stringify(await getStock(this.env))
    // Пока читали, пришло новое изменение: свежие числа разошлёт его вызов
    if (current === this.#lastNotify) this.#send(message)
  }

  // Товар добавили, изменили или удалили: страницы сами запросят свежий список.
  // Картинку шлём сразу: в KV на другом устройстве она может появиться не сразу
  notifyProducts(image: string, picture: string | null) {
    const small = picture !== null && picture.length <= MAX_PICTURE
    const message: ProductsMessage = { type: 'products', image, picture: small ? picture : null }
    this.#send(JSON.stringify(message))
  }

  // Счётчик вопросов помощнику, один на весь сайт. Сутки считаем по времени Казахстана.
  // false — на сегодня вопросы закончились
  takeQuestion(limit: number) {
    const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' })
    const saved = this.ctx.storage.kv.get<{ day: string; count: number }>('questions')
    const count = saved?.day === day ? saved.count : 0
    if (count >= limit) return false
    this.ctx.storage.kv.put('questions', { day, count: count + 1 })
    return true
  }

  #send(message: string) {
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message)
      } catch {
        // Страница уже закрылась
      }
    }
  }
}
