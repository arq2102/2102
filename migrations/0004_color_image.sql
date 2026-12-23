-- Цвет товара. Пустая строка — цвет не указан
ALTER TABLE products ADD COLUMN color TEXT NOT NULL DEFAULT '';

-- Ключ картинки от Workers AI в KV. Пустая строка — берём рисунок по артикулу
ALTER TABLE products ADD COLUMN image TEXT NOT NULL DEFAULT '';
