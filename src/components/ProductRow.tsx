import { ProductImage, StockBadge } from '@/components/dashboard'
import { Button } from '@/components/ui/button'
import { formatNumber, type Product } from '@/lib/api'

type ProductRowProps = {
  product: Product // с текущим остатком из App
  message: string
  onChange: (delta: number) => void
}

// Остаток и подпись приходят из App; строка только показывает их и сообщает о нажатии.
// Картинка и бейдж — отдельные функции из dashboard.tsx, на остаток они не влияют
export function ProductRow({ product, message, onChange }: ProductRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-3 py-3">
      <ProductImage sku={product.sku} />
      <div className="min-w-48 flex-1">
        <div className="font-medium">{product.name}</div>
        <div className="text-xs text-muted-foreground">
          {product.sku} · {product.category}
        </div>
        {message && <div className="text-xs text-blue-600">{message}</div>}
      </div>
      <div className="flex items-center gap-2">
        <StockBadge product={product} />
        <span className="min-w-20 text-right font-semibold tabular-nums">
          {formatNumber(product.stock)} {product.unit}
        </span>
      </div>
      <div className="flex gap-1">
        <Button
          size="sm"
          variant="outline"
          aria-label="Уменьшить остаток"
          disabled={product.stock === 0}
          onClick={() => onChange(-1)}
        >
          −1
        </Button>
        <Button size="sm" variant="outline" aria-label="Увеличить остаток на 1" onClick={() => onChange(1)}>
          +1
        </Button>
        <Button size="sm" variant="outline" aria-label="Увеличить остаток на 2" onClick={() => onChange(2)}>
          +2
        </Button>
      </div>
    </div>
  )
}
