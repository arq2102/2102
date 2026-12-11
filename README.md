# Склад электротоваров

Dashboard склада магазина: кабель, автоматы, розетки, выключатели, лампы, расходники.

React, shadcn/ui и Vite, API на Cloudflare Workers, база Cloudflare D1.

## Возможности

- Сводка: число позиций, заканчивающиеся товары, стоимость склада
- Остатки с картинками, поиском и фильтром по категориям
- Приход, расход и пересчёт; списать больше остатка нельзя
- История операций с именем сотрудника
- Вход по паролю

## Дерево компонентов

```text
main.tsx
└── App                         состояние всего dashboard
    ├── Header                  children: кнопки «+ Новый товар» и «Выйти»
    ├── StatsCards
    │   └── StatCard ×3         children: число
    │       └── Card → CardHeader → CardDescription, CardTitle
    ├── Button ×2               вкладки «Остатки» и «История»
    ├── Filters                 Input, select, checkbox
    ├── StockList
    │   └── Card → CardContent
    │       └── ProductRow ×N
    │           ├── ProductImage
    │           ├── StockBadge → Badge   «отсутствует», «мало», «много»
    │           └── Button ×3   «Приход», «Расход», «Пересчёт»
    ├── HistoryList
    │   └── Card → CardHeader → CardTitle, CardContent
    │       └── HistoryRow ×N
    ├── MovementForm            окно операции
    │   └── FormDialog          children: Field ×2 → Input
    └── ProductForm             окно товара
        └── FormDialog          children: Field ×6 → Input, select
```

## Контролируемые компоненты

Значения полей хранятся в состоянии React и передаются в `value` или `checked`,
а изменения приходят через `onChange`:

- `Filters`: значения лежат в `App` и передаются через props
- `MovementForm` и `ProductForm`: значения лежат в самой форме

## Компоненты с children

- `Header` получает кнопки
- `StatCard` получает значение показателя
- `FormDialog` получает поля формы
- `Field` получает элемент ввода

## Запуск

Создайте в корне файл `.dev.vars` (в git не попадает):

```text
APP_PASSWORD="не меньше 16 символов"
```

```sh
npm install
npx cf d1 migrations apply a6db591f-6af3-424e-aed6-4e5d765c365f --local
npm run dev
```

## Деплой

```sh
npm run build
npx cf deploy --secrets-file .dev.vars
```

## Структура

- `src/App.tsx` — состояние и сборка страницы
- `src/components/dashboard.tsx` — части dashboard
- `src/components/forms.tsx` — окна и формы
- `src/components/ui` — компоненты shadcn/ui
- `src/lib/api.ts` — запросы к API
- `public/products` — картинки товаров
- `worker/auth.ts` — страница входа и пароль
- `worker/index.ts` — API
- `migrations/` — таблицы и начальный список товаров