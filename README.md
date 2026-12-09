# Vite + React + shadcn/ui + Cloudflare

Демо-проект: фронтенд на React (Vite) с компонентами shadcn/ui и API на Cloudflare Worker
через `@cloudflare/vite-plugin`.

## Команды

```sh
npm install
npm run dev      # Vite + Worker в workerd, http://localhost:5173
npm run build    # сборка и проверка типов
npm run preview  # предпросмотр сборки в рантайме Workers
npm run deploy   # сборка и деплой (cf deploy, нужна авторизация: cf auth)
```

## Структура

- `src/` — React-приложение, `src/components/ui` — компоненты shadcn/ui
- `worker/index.ts` — Worker, эндпоинт `/api/hello`
- `cloudflare.config.ts` — конфигурация Cloudflare (плагин v2 не читает `wrangler.jsonc`)
- `.cloudflare/` — сгенерированные типы и результат сборки (в `.gitignore`)

Добавить компонент shadcn: `npx shadcn@latest add dialog`.
