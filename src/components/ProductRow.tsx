import { useState } from 'react'
import { ProductImage, StockBadge } from '@/components/dashboard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatNumber, toNumber, type Product } from '@/lib/api'

export type RowMessage = { text: string; isError: boolean }

type ProductRowProps = {
  product: Product // с текущим остатком из App
  message?: RowMessage
  saving: boolean // пока сервер отвечает, кнопки выключены
  drawing: boolean // пока Workers AI рисует картинку
  onChange: (delta: number) => void
  onDraw: () => void
  onEdit: () => void
}

// Остаток и подпись приходят из App; строка только показывает их и сообщает о нажатии.
// Картинка и бейдж — отдельные функции из dashboard.tsx, на остаток они не влияют
export function ProductRow(props: ProductRowProps) {
  const { product, message, saving, drawing, onChange, onDraw, onEdit } = props
  const [amount, setAmount] = useState('1')
  const qty = toNumber(amount)
  const disabled = saving || !(qty > 0)

  return (
    <div className="flex flex-wrap items-center gap-3 py-3">
      <ProductImage product={product} />
      <div className="min-w-48 flex-1">
        <div className="font-medium">{product.name}</div>
        <div className="text-xs text-muted-foreground">
          {product.sku} · {product.category}
          {product.color && ` · ${product.color}`}
        </div>
        {product.description && (
          <div className="line-clamp-2 text-sm text-muted-foreground">{product.description}</div>
        )}
        {message && (
          <div className={`text-xs ${message.isError ? 'text-destructive' : 'text-blue-600'}`}>
            {message.text}
          </div>
        )}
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
          disabled={disabled || product.stock === 0}
          onClick={() => onChange(-qty)}
        >
          −
        </Button>
        <Input
          className="h-7 w-16 text-center"
          inputMode="decimal"
          aria-label="Количество"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <Button
          size="sm"
          variant="outline"
          aria-label="Увеличить остаток"
          disabled={disabled}
          onClick={() => onChange(qty)}
        >
          +
        </Button>
        <Button
          size="sm"
          variant="outline"
          title="Нарисовать картинку с помощью ИИ"
          aria-label="Нарисовать картинку"
          disabled={drawing}
          onClick={onDraw}
        >
          ✨
        </Button>
        <Button
          size="sm"
          variant="outline"
          title="Изменить или удалить товар"
          aria-label="Изменить товар"
          disabled={drawing}
          onClick={onEdit}
        >
          ✏️
        </Button>
      </div>
    </div>
  )
}
