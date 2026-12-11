import { Button } from '@/components/ui/button'

type ProductRowProps = {
  name: string
  category: string
  initialStock: number
}

export function ProductRow({ name, category, initialStock }: ProductRowProps) {
  // Обычная переменная: React не знает о её изменениях и не перерисовывает строку
  let stock = initialStock

  return (
    <div className="flex items-center gap-3 py-3">
      <div className="flex-1">
        <div className="font-medium">{name}</div>
        <div className="text-xs text-muted-foreground">{category}</div>
      </div>
      <span className="min-w-12 text-right font-semibold tabular-nums">{stock}</span>
      <Button
        size="sm"
        variant="outline"
        aria-label="Уменьшить остаток"
        onClick={() => {
          stock = stock - 1
          console.log(name, stock)
        }}
      >
        −
      </Button>
      <Button
        size="sm"
        variant="outline"
        aria-label="Увеличить остаток"
        onClick={() => {
          stock = stock + 1
          console.log(name, stock)
        }}
      >
        +
      </Button>
    </div>
  )
}
