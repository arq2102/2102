export type Unit = 'м' | 'шт'
export type MovementType = 'in' | 'out' | 'adjust'

// Откуда картинка. Пустые строки — не из интернета
export type Credit = {
  imageAuthor: string
  imageLicense: string
  imageSource: string
}

export type Product = Credit & {
  id: number
  sku: string
  name: string
  description: string // пустая строка — описания нет
  category: string
  color: string // пустая строка — не указан
  image: string // ключ картинки из редактора, пустая строка — рисунок по артикулу
  preview?: string // новая картинка, пока её может не быть в KV
  unit: Unit
  price: number
  minQty: number
  stock: number
  low: boolean
}

export type Movement = {
  id: number
  productId: number
  name: string
  unit: Unit
  type: MovementType
  qty: number
  comment: string
  author: string
  createdAt: string
}

// Ошибка с кодом ответа: 404 — не найдено, 409 — конфликт и так далее
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T>(path: string, method = 'GET', body?: unknown) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = (await res.json().catch(() => null)) as { error?: string } | null
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Ошибка ${res.status}`)
  return data as T
}

// Принимает и «1,5», и «1.5»
export const toNumber = (value: string) => Number(value.trim().replace(',', '.') || NaN)

export const formatNumber = (value: number) => value.toLocaleString('ru-RU')