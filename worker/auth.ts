const COOKIE = 'sklad_session'
const DAYS = 30

const encoder = new TextEncoder()
const sha256 = (value: string) => crypto.subtle.digest('SHA-256', encoder.encode(value))
const hmacKey = (secret: string) =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])

// Подпись зависит от пароля: после смены пароля всем придётся войти заново
async function createSession(name: string, secret: string) {
  const data = `${Date.now() + DAYS * 86_400_000}.${encodeURIComponent(name)}`
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(data))
  const hex = [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex}.${data}`
}

/** Имя из cookie или null, если входа не было, он устарел или cookie подделана */
async function readSession(request: Request, secret: string) {
  const cookie = (request.headers.get('cookie') ?? '')
    .split('; ')
    .find((c) => c.startsWith(`${COOKIE}=`))
  if (!cookie) return null

  const [hex, expires, ...rest] = cookie.slice(COOKIE.length + 1).split('.')
  const name = rest.join('.')
  if (!/^[0-9a-f]{64}$/.test(hex) || !(Number(expires) > Date.now())) return null

  const signature = Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16))
  const valid = await crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret),
    signature,
    encoder.encode(`${expires}.${name}`),
  )
  return valid ? decodeURIComponent(name) : null
}

function redirect(url: URL, location: string, session?: string) {
  const headers = new Headers({ Location: location })
  if (session !== undefined) {
    const maxAge = session ? DAYS * 86_400 : 0
    const secure = url.protocol === 'https:' ? '; Secure' : ''
    headers.set(
      'Set-Cookie',
      `${COOKIE}=${session}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`,
    )
  }
  return new Response(null, { status: 303, headers })
}

function loginPage(error = '') {
  const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Вход — Склад электротоваров</title>
<style>
  * { box-sizing: border-box; margin: 0 }
  body { min-height: 100svh; display: grid; place-items: center; padding: 16px;
    font-family: system-ui, 'Segoe UI', sans-serif; color: #0f172a;
    background: linear-gradient(135deg, #0f172a, #1e3a8a 55%, #0e7490) }
  form { width: 100%; max-width: 360px; display: grid; gap: 14px; padding: 32px 28px;
    background: #fff; border-radius: 20px; box-shadow: 0 24px 60px #0006 }
  .logo { width: 64px; height: 64px; margin: 0 auto; display: grid; place-items: center;
    border-radius: 18px; background: #facc15 }
  h1 { font-size: 22px; text-align: center }
  p { text-align: center; font-size: 14px; color: #64748b }
  .error { padding: 10px; border-radius: 10px; background: #fee2e2; color: #b91c1c }
  label { display: grid; gap: 6px; font-size: 14px; font-weight: 600 }
  input:not([type=checkbox]) { width: 100%; padding: 11px 12px; font-size: 16px;
    border: 1px solid #cbd5e1; border-radius: 10px }
  input:focus { outline: 3px solid #93c5fd; border-color: #2563eb }
  .show { display: flex; align-items: center; gap: 8px; font-weight: 400 }
  button { padding: 12px; font-size: 16px; font-weight: 700; color: #fff; cursor: pointer;
    background: #16a34a; border: 0; border-radius: 10px }
  button:hover { background: #15803d }
</style>
</head>
<body>
<form method="post" action="/login">
  <div class="logo">
    <svg width="34" height="34" viewBox="0 0 24 24" fill="#0f172a"><path d="M13 2 4 14h6l-1 8 9-12h-6z"/></svg>
  </div>
  <h1>Склад электротоваров</h1>
  <p>Войдите, чтобы продолжить</p>
  ${error ? `<p class="error" role="alert">${error}</p>` : ''}
  <label>Ваше имя
    <input name="name" autocomplete="username" maxlength="50" required autofocus>
  </label>
  <label>Пароль
    <input id="password" name="password" type="password" autocomplete="current-password" required>
  </label>
  <label class="show">
    <input type="checkbox" onchange="document.getElementById('password').type = this.checked ? 'text' : 'password'">
    Показать пароль
  </label>
  <button type="submit">Войти</button>
</form>
</body>
</html>`

  return new Response(html, {
    status: error ? 401 : 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

/** Возвращает имя вошедшего или готовый ответ: страницу входа, переход, отказ */
export async function authenticate(request: Request, env: Env): Promise<string | Response> {
  const url = new URL(request.url)
  const secret: string = env.APP_PASSWORD

  if (url.pathname === '/logout') return redirect(url, '/login', '')

  if (url.pathname === '/login') {
    if (request.method !== 'POST') return loginPage()
    const form = await request.formData().catch(() => null)
    const name = String(form?.get('name') ?? '').trim().slice(0, 50)
    const password = String(form?.get('password') ?? '')
    // Если пароль на сервере не задан, не пускаем никого
    const ok =
      secret &&
      name &&
      crypto.subtle.timingSafeEqual(await sha256(password), await sha256(secret))
    if (!ok) return loginPage('Неверный пароль')
    return redirect(url, '/', await createSession(name, secret))
  }

  const user = secret ? await readSession(request, secret) : null
  if (user !== null) return user
  if (url.pathname.startsWith('/api/')) {
    return Response.json({ error: 'Нужно войти заново: обновите страницу' }, { status: 401 })
  }
  return redirect(url, '/login')
}