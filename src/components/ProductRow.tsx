import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

type ProductRowProps = {
  name: string
  category: string
  stock: number
  message: string
  minStock: number
  onChange: (delta: number) => void
}

// Остаток и подпись приходят из App; строка только показывает их и сообщает о нажатии
export function ProductRow({ name, category, stock, message, minStock, onChange }: ProductRowProps) {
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
  )
}
