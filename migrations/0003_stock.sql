-- Текущий остаток товара, общий для всех устройств. qty в сотых долях: 150 = 1,5
CREATE TABLE stock (
  product_id INTEGER PRIMARY KEY REFERENCES products (id),
  qty        INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0)
);

-- Начальный остаток каждого товара: сумма его прихода и расхода
INSERT INTO stock (product_id, qty)
SELECT p.id, MAX(0, COALESCE(SUM(m.qty), 0))
FROM products p
LEFT JOIN movements m ON m.product_id = p.id
GROUP BY p.id;
