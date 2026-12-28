import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { ProductImage, StockBadge } from '@/components/dashboard'
import { PictureCredit } from '@/components/PictureCredit'
import { useStock } from '@/hooks/useStock'
import { api, ApiError, formatNumber, type Product } from '@/lib/api'

// Страница одного товара: /product/5 → id = "5"
export function ProductPage() {
  const { id = '' } = useParams()
  // key: для другого товара React создаёт страницу заново, без данных прежнего
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
      <Link to="/">← Все товары</Link>
      <ProductDetails key={id} id={id} />
    </main>
  )
}

function ProductDetails({ id }: { id: string }) {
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

  const name = saved?.name
  useEffect(() => {
    document.title = name ?? 'Склад электротоваров'
  }, [name])

  if (!saved) {
    return error ? (
      <h1 className="text-2xl font-semibold">{error}</h1>
    ) : (
      <p className="text-sm text-muted-foreground">Загрузка…</p>
    )
  }

  const stock = stocks[saved.id] ?? saved.stock
  const product = {
    ...saved,
    stock,
    low: stock < saved.minQty,
    preview: pictures[saved.image],
  }

  return (
    <div className="flex flex-col gap-6 sm:flex-row">
      <div className="flex w-72 max-w-full shrink-0 flex-col gap-2">
        <ProductImage product={product} className="size-72 max-w-full" />
        <PictureCredit credit={product} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <h1 className="text-2xl font-semibold wrap-break-word">{product.name}</h1>
        <div className="flex items-center gap-3">
          <span className="text-2xl font-semibold tabular-nums">
            {formatNumber(product.stock)} {product.unit}
          </span>
          <StockBadge product={product} />
        </div>
        {product.description && (
          <p className="wrap-break-word whitespace-pre-line">{product.description}</p>
        )}
        <dl className="divide-y border-y text-sm">
          <Row label="Артикул">{product.sku}</Row>
          <Row label="Категория">{product.category}</Row>
          {product.color && <Row label="Цвет">{product.color}</Row>}
          <Row label="Цена закупки">{formatNumber(product.price)} ₸</Row>
          <Row label="Минимальный остаток">
            {formatNumber(product.minQty)} {product.unit}
          </Row>
        </dl>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right wrap-break-word">{children}</dd>
    </div>
  )
}
