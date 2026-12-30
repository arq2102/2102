import { useEffect, useState } from 'react'
import { api, type Product } from '@/lib/api'

// Какой товар идёт после этого в списке на главной. После последнего — снова первый.
// null — список ещё не загрузился, такого товара в нём нет или он единственный
export function useNextProductId(id: string) {
  const [ids, setIds] = useState<number[]>([])

  // Перечитываем список при каждом переходе: товары могли добавить или удалить
  useEffect(() => {
    let outdated = false
    api<Product[]>('/products')
      .then((products) => {
        if (!outdated) setIds(products.map((product) => product.id))
      })
      // Нет связи — страница товара работает и без этой ссылки
      .catch(() => {})
    // Очистка: ответ на прежний запрос больше не нужен
    return () => {
      outdated = true
    }
  }, [id])

  const index = ids.findIndex((productId) => String(productId) === id)
  if (index === -1 || ids.length < 2) return null
  return ids[(index + 1) % ids.length]
}
