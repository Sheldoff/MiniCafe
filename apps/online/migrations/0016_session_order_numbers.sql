WITH ranked AS (
  SELECT id, session_id, ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY id) AS number
  FROM orders WHERE session_id > 0
)
UPDATE orders
SET data=json_set(data,
  '$.session_number', (SELECT number FROM ranked WHERE ranked.id=orders.id),
  '$.number_session_id', session_id)
WHERE session_id > 0 AND json_extract(data, '$.session_number') IS NULL;

UPDATE sessions
SET data=json_set(data, '$.next_order_number',
  MAX(COALESCE(json_extract(data, '$.next_order_number'), 1),
    COALESCE((SELECT MAX(json_extract(orders.data, '$.session_number'))
      FROM orders WHERE orders.session_id=sessions.id), 0)+1));

UPDATE metadata SET revision=revision+1 WHERE id=1;
