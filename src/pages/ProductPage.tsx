import { useEffect, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { ProductImage, StockBadge } from '@/components/dashboard'
import { PictureCredit } from '@/components/PictureCredit'
import { useNextProductId } from '@/hooks/useNextProductId'
import { useProduct } from '@/hooks/useProduct'
import { formatNumber } from '@/lib/api'

// Страница одного товара: /product/5 → id = "5"
export function ProductPage() {
  const { id = '' } = useParams()
  const nextId = useNextProductId(id)
  // key: для другого товара React создаёт страницу заново, без данных прежнего
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
      <nav className="flex flex-wrap justify-between gap-x-4 gap-y-2">
        <Link to="/">← Все товары</Link>
        {nextId !== null && <Link to={`/product/${nextId}`}>Следующий товар →</Link>}
      </nav>
      <ProductDetails key={id} id={id} />
    </main>
  )
}

function ProductDetails({ id }: { id: string }) {
  const { product, loading, error } = useProduct(id)

  const name = product?.name
  useEffect(() => {
    document.title = name ?? 'Склад электротоваров'
    // Очистка: уходим со страницы — название товара на вкладке больше не нужно
    return () => {
      document.title = 'Склад электротоваров'
    }
  }, [name])

  if (loading) return <p className="text-sm text-muted-foreground">Загрузка…</p>
  if (!product) return <h1 className="text-2xl font-semibold">{error}</h1>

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
