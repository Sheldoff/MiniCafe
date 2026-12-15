CREATE TABLE IF NOT EXISTS cashier_stickers (
  request TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS finish_cashier_sticker AFTER INSERT ON orders
BEGIN
  DELETE FROM cashier_stickers WHERE request = NEW.request;
END;
