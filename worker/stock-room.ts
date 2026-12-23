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
    if (current !== this.#lastNotify) return
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message)
      } catch {
        // Страница уже закрылась
      }
    }
  }
}
