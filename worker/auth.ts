// В npm run dev пароль не спрашиваем: Vite подставляет это значение при сборке
declare global {
  interface ImportMeta {
    readonly env: { readonly DEV: boolean }
  }
}

const sha256 = (value: string) =>
  crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))

/** Имя вошедшего или null, если пароль не подошёл */
export async function authenticate(request: Request, env: Env) {
  if (import.meta.env.DEV) return 'dev'

  const [scheme, encoded] = (request.headers.get('authorization') ?? '').split(' ')
  // Если пароль на сервере не задан, не пускаем никого
  if (!env.APP_PASSWORD || scheme !== 'Basic' || !encoded) return null

  let decoded: string
  try {
    decoded = new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)))
  } catch {
    return null
  }
  const colon = decoded.indexOf(':')
  const name = decoded.slice(0, colon).trim()
  const password = decoded.slice(colon + 1)

  // Сравнение за постоянное время, чтобы пароль нельзя было подобрать по задержке
  const ok = crypto.subtle.timingSafeEqual(
    await sha256(password),
    await sha256(env.APP_PASSWORD),
  )
  return colon > 0 && ok && name ? name.slice(0, 50) : null
}