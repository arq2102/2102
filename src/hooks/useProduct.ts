import { useEffect, useState } from 'react'
import { useStock } from '@/hooks/useStock'
import { api, ApiError, type Product } from '@/lib/api'

// Один товар по id: загружает его, обновляет, когда товары изменили в редакторе,
// и подставляет свежий остаток и новую картинку
export function useProduct(id: string) {
  const [saved, setSaved] = useState<Product | null>(null)
  const [error, setError] = useState('')
  // Остаток, новые картинки и сигнал «товары изменились» приходят по WebSocket
  const { stocks, productsVersion, pictures } = useStock()

  // Загружаем товар при открытии и каждый раз, когда товары изменили в редакторе
  useEffect(() => {
    let outdated = false
    api<Product>(`/products/${encodeURIComponent(id)}`)
      .then((product) => {
        if (outdated) return
        setSaved(product)
        setError('')
      })
      .catch((e: unknown) => {
        if (outdated) return
        const notFound = e instanceof ApiError && e.status === 404
        if (notFound) setSaved(null)
        setError(notFound ? 'Товар не найден' : e instanceof Error ? e.message : String(e))
      })
    // Очистка: ответ на прежний запрос больше не нужен
    return () => {
      outdated = true
    }
  }, [id, productsVersion])

  let product: Product | null = null
  if (saved) {
    const stock = stocks[saved.id] ?? saved.stock
    product = { ...saved, stock, low: stock < saved.minQty, preview: pictures[saved.image] }
  }

  // Если обновить товар не удалось, error приходит вместе с прежним product
  return { product, loading: !product && !error, error }
}
