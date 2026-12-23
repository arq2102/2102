import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'

// Остатки в том виде, в каком их отдаёт /api/stock: { id товара: остаток }
type Stocks = Record<number, number>

const REFRESH_MS = 5000

// Общие остатки: хранит их, меняет и сам обновляет раз в 5 секунд
export function useStock() {
  const [stocks, setStocks] = useState<Stocks>({})
  // Сколько раз остатки менялись с этой страницы
  const changes = useRef(0)

  const refreshStock = useCallback(async () => {
    const before = changes.current
    const next = await api<Stocks>('/stock')
    // Пока ждали ответ, нажали + или −: этот ответ уже устарел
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

  return { stocks, refreshStock, changeStock }
}
