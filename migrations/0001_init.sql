-- Товары. Количества хранятся в сотых долях: 150 = 1,5 м или 1,5 шт
CREATE TABLE products (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  sku      TEXT    NOT NULL UNIQUE,
  name     TEXT    NOT NULL,
  category TEXT    NOT NULL,
  unit     TEXT    NOT NULL CHECK (unit IN ('м', 'шт')),
  min_qty  INTEGER NOT NULL DEFAULT 0 CHECK (min_qty >= 0),
  price    INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0)
);

-- Операции. Приход со знаком плюс, расход со знаком минус
CREATE TABLE movements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products (id),
  type       TEXT    NOT NULL CHECK (type IN ('in', 'out', 'adjust')),
  qty        INTEGER NOT NULL,
  comment    TEXT    NOT NULL DEFAULT '',
  author     TEXT    NOT NULL DEFAULT '',
  created_at TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (type = 'in' AND qty > 0) OR
    (type = 'out' AND qty < 0) OR
    (type = 'adjust' AND qty <> 0)
  )
);

CREATE INDEX movements_product ON movements (product_id);