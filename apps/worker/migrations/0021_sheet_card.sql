-- Tarjeta de Koyrax de cada artista (embed en JSON): ya no va en su canal, sale en el Daily Release
-- del día anterior a su venta y con cada gira nueva en #releases-tickets.
ALTER TABLE sheet ADD COLUMN card_json TEXT;
