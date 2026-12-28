-- Откуда картинка: автор, лицензия и страница источника. Пустые строки — картинка не из интернета
ALTER TABLE products ADD COLUMN image_author TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN image_license TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN image_source TEXT NOT NULL DEFAULT '';
