-- The Go handler validates positive IDs, bounded quantities, and distinct lines.
-- All normal outcomes, including payment declines, are persisted for safe retries.
CREATE FUNCTION buy(buyer bigint, request_key uuid, cart jsonb, payment text)
RETURNS TABLE(order_number bigint, outcome text) LANGUAGE plpgsql AS $$
DECLARE
  receipt orders%ROWTYPE;
  line record;
  current_price integer;
  available integer;
  chosen bigint[];
  payload_in jsonb := jsonb_build_object('items',cart,'payment',payment);
BEGIN
  INSERT INTO orders(user_id,request_id,payload,status)
    VALUES(buyer,request_key,payload_in,'paid')
    ON CONFLICT(user_id,request_id) DO NOTHING RETURNING * INTO receipt;
  IF NOT FOUND THEN
    SELECT * INTO STRICT receipt FROM orders WHERE user_id=buyer AND request_id=request_key;
    RETURN QUERY SELECT receipt.id, CASE WHEN receipt.payload=payload_in THEN receipt.status ELSE 'reused' END;
    RETURN;
  END IF;
  -- Lock in the same order for every cart. Check every line before allocating any key.
  FOR line IN SELECT * FROM jsonb_to_recordset(cart) AS x(offer integer,qty integer,cents integer) ORDER BY offer LOOP
    SELECT price_cents INTO current_price FROM offers WHERE id=line.offer FOR UPDATE;
    IF NOT FOUND THEN receipt.status := 'stock'; EXIT; END IF;
    IF current_price<>line.cents THEN receipt.status := 'price'; EXIT; END IF;
    SELECT stock INTO available FROM offer_stock WHERE id=line.offer;
    IF available<line.qty THEN receipt.status := 'stock'; EXIT; END IF;
  END LOOP;
  IF receipt.status='paid' AND payment='decline' THEN receipt.status := 'declined'; END IF;
  IF receipt.status='paid' THEN
    FOR line IN SELECT * FROM jsonb_to_recordset(cart) AS x(offer integer,qty integer,cents integer) LOOP
      SELECT ARRAY(SELECT k.id FROM inventory k WHERE k.offer_id=line.offer
        AND NOT EXISTS (SELECT FROM order_items i WHERE i.key_id=k.id)
        ORDER BY k.id LIMIT line.qty) INTO chosen;
      INSERT INTO order_items(key_id,order_id,unit_cents,title,seller)
        SELECT k.id,receipt.id,o.price_cents,p.title,s.name FROM inventory k
        JOIN offers o ON o.id=k.offer_id JOIN products p ON p.id=o.product_id
        JOIN sellers s ON s.id=o.seller_id WHERE k.id=ANY(chosen);
    END LOOP;
  END IF;
  UPDATE orders SET status=receipt.status,total_cents=(SELECT coalesce(sum(unit_cents),0)
    FROM order_items WHERE order_id=receipt.id) WHERE id=receipt.id;
  RETURN QUERY SELECT receipt.id,receipt.status;
END $$;
