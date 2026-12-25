-- Описание товара. Пустая строка — описания нет
ALTER TABLE products ADD COLUMN description TEXT NOT NULL DEFAULT '';
