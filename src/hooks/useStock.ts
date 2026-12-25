import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'

// Остатки в том виде, в каком их отдаёт /api/stock: { id товара: остаток }
type Stocks = Record<number, number>

// Сообщение о том, что товар добавили, изменили или удалили
type ProductsMessage = { type: 'products'; image: string; picture: string | null }

const REFRESH_MS = 5000
const RECONNECT_MS = 5000

// Общие остатки: хранит их и меняет. Чужие изменения сразу приходят по WebSocket,
// а запрос раз в 5 секунд страхует на случай обрыва связи.
// Тот же WebSocket сообщает, что пора обновить список товаров: растёт productsVersion
export function useStock() {
  const [stocks, setStocks] = useState<Stocks>({})
  const [productsVersion, setProductsVersion] = useState(0)
  // Новые картинки по их ключу: в KV они могут появиться не сразу
  const [pictures, setPictures] = useState<Record<string, string>>({})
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

  const addPicture = useCallback((image: string, picture: string) => {
    setPictures((prev) => ({ ...prev, [image]: picture }))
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
    let wasClosed = false

    function connect() {
      socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/stock/ws`)
      socket.onopen = () => {
        // Пока связи не было, товары могли измениться
        if (wasClosed) setProductsVersion((version) => version + 1)
      }
      socket.onmessage = (event) => {
        const message = JSON.parse(event.data) as Stocks | ProductsMessage
        if ('type' in message) {
          const { image, picture } = message as ProductsMessage
          if (picture) addPicture(image, picture)
          setProductsVersion((version) => version + 1)
        } else {
          changes.current += 1
          setStocks(message)
        }
      }
      // Связь оборвалась — подключаемся снова
      socket.onclose = () => {
        wasClosed = true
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
  }, [addPicture])

  return { stocks, productsVersion, pictures, addPicture, refreshStock, changeStock }
}
