import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'

// Остатки в том виде, в каком их отдаёт /api/stock: { id товара: остаток }
type Stocks = Record<number, number>

const REFRESH_MS = 5000
const RECONNECT_MS = 5000

// Общие остатки: хранит их и меняет. Чужие изменения сразу приходят по WebSocket,
// а запрос раз в 5 секунд страхует на случай обрыва связи
export function useStock() {
  const [stocks, setStocks] = useState<Stocks>({})
  // Сколько раз остатки менялись: нажатием здесь или сообщением по WebSocket
  const changes = useRef(0)

  const refreshStock = useCallback(async () => {
    const before = changes.current
    const next = await api<Stocks>('/stock')
    // Пока ждали ответ, пришли более новые числа: этот ответ уже устарел
    if (before === changes.current) setStocks(next)
  }, [])

  const changeStock = useCallback(async (id: number, delta: number) => {
    const next = await api<Stocks>('/stock', 'POST', { id, delta })
    changes.current += 1
    setStocks(next)
  }, [])

  useEffect(() => {
    const timer = setInterval(() => {
      console.log('спрашиваю остатки')
      // Нет связи — оставляем прежние числа, через 5 секунд спросим снова
      refreshStock().catch(() => {})
    }, REFRESH_MS)

    // Очистка: React вызывает её, когда компонент уходит с экрана
    return () => clearInterval(timer)
  }, [refreshStock])

  useEffect(() => {
    let socket: WebSocket
    let retry: ReturnType<typeof setTimeout>

    function connect() {
      socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/stock/ws`)
      socket.onmessage = (event) => {
        changes.current += 1
        setStocks(JSON.parse(event.data))
      }
      // Связь оборвалась — подключаемся снова
      socket.onclose = () => {
        retry = setTimeout(connect, RECONNECT_MS)
      }
    }
    connect()

    // Очистка: закрываем соединение и больше не переподключаемся
    return () => {
      clearTimeout(retry)
      socket.onclose = null
      socket.close()
    }
  }, [])

  return { stocks, refreshStock, changeStock }
}
