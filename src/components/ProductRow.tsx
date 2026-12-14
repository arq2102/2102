import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/api'

type ProductRowProps = {
  name: string
  category: string
  initialStock: number
  minStock: number
}

export function ProductRow({ name, category, initialStock, minStock }: ProductRowProps) {
  const [stock, setStock] = useState(initialStock)
    // Состояние-строка: подпись о последнем действии
  const [message, setMessage] = useState('')

  function changeStock(delta: number) {
    // Остаток не может быть меньше нуля
    const next = Math.max(0, stock + delta)
    setStock(next)
        const changed = formatNumber(Math.abs(next - stock))
    setMessage(delta > 0 ? `Добавили ${changed}` : `Списали ${changed}`)
    console.log(name, next)
  }

  return (
    <div className="flex items-center gap-3 py-3">
      <div className="flex-1">
        <div className="font-medium">{name}</div>
        <div className="text-xs text-muted-foreground">{category}</div>
                {message && <div className="text-xs text-blue-600">{message}</div>}
      </div>
      {stock < minStock && <Badge variant="destructive">мало</Badge>}
      <span className="min-w-12 text-right font-semibold tabular-nums">{stock}</span>
      <Button
        size="sm"
        variant="outline"
        aria-label="Уменьшить остаток"
        disabled={stock === 0}
        onClick={() => changeStock(-1)}
      >
        −1
      </Button>
      <Button size="sm" variant="outline" aria-label="Увеличить остаток" onClick={() => changeStock(1)}>
        +1
      </Button>
      <Button size="sm" variant="outline" aria-label="Увеличить остаток" onClick={() => changeStock(2)}>
        +2
      </Button>
    </div>
  )

}
