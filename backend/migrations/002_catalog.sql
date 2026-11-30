INSERT INTO products(slug,title,genre,platform,region,description,art,list_cents) VALUES
('neon-overdrive','Neon Overdrive','Racing','Steam','Global','Chase the last light through a rain-slick megacity. Thread the night traffic, tune your ride and master the midnight circuit.','/art/neon-overdrive.png',2999),
('solstice-drift','Solstice Drift','Adventure','Steam','Global','Sail the sand seas of a hollow planet in a solar-powered skiff. Follow a lost transmission beyond the dunes.','/art/solstice-drift.png',2499),
('lunar-signal','Lunar Signal','Exploration','Xbox','Europe','Explore an abandoned relay on the dark side of a distant moon and piece together its final broadcast.','/art/lunar-signal.png',1999),
('crimson-keep','Crimson Keep','Action RPG','Steam','Global','Climb the towers of a forgotten fortress, master its duels and break the curse of the crimson moon.','/art/crimson-keep.png',3499),
('tidal-echo','Tidal Echo','Exploration','Nintendo Switch','Europe','Pilot a deep-sea research vessel through ancient trenches and follow the echoes of a sunken city.','/art/tidal-echo.png',1799),
('alpine-frequency','Alpine Frequency','Adventure','Steam','Europe','Restore a chain of mountain radio stations as dusk falls across the highlands.','/art/alpine-frequency.png',1699),
('orbital-runner','Orbital Runner','Arcade','Xbox','Global','Skim the rings of a gas giant and pilot your courier ship through an orbital rush hour.','/art/orbital-runner.png',2299),
('ember-valley','Ember Valley','Adventure','Nintendo Switch','Global','Cross a volcanic valley and guide the last ember to its mountain shrine.','/art/ember-valley.png',1899);
INSERT INTO sellers VALUES (1,'Pixel Port'),(2,'Night Shift Games'),(3,'Key District');
INSERT INTO offers(product_id,seller_id,price_cents)
SELECT p.id,s.id,(ARRAY[999,799,1199,1499,699,899,1099,599])[p.id]+(s.id-1)*125
FROM products p CROSS JOIN sellers s ORDER BY p.id,s.id;
INSERT INTO inventory(offer_id,code)
SELECT o.id,'DEMO-'||upper(replace(gen_random_uuid()::text,'-',''))
FROM offers o CROSS JOIN generate_series(1,12);
INSERT INTO campaigns SELECT 1,id,'Spotlight pick','Neon Overdrive','Midnight streets. Full throttle.','Explore game' FROM products WHERE slug='neon-overdrive';
INSERT INTO staff_picks SELECT n,id FROM unnest(ARRAY['solstice-drift','lunar-signal','crimson-keep','tidal-echo']) WITH ORDINALITY AS picks(slug,n) JOIN products USING(slug);
