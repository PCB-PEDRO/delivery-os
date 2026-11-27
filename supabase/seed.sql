-- Delis Delivery — Initial Seed Data (mirrors src/lib/mock-data.ts)

insert into public.store_settings (
  id,
  name,
  description,
  logo_url,
  banner_url,
  favicon_url,
  whatsapp,
  instagram_url,
  address_text,
  is_open,
  manual_override,
  opening_hours_json,
  min_order_value,
  free_delivery_min_value,
  auto_accept_ifood,
  theme_json,
  features_json
)
values (
  '00000000-0000-4000-8000-000000000001',
  'Delis Burger & Grill',
  'Burgers artesanais na brasa, batatas crocantes e combos feitos na hora.',
  '/images/logo.svg',
  '/images/banner.svg',
  '/images/logo.svg',
  '5582999887766',
  'https://instagram.com/delisburger',
  'Av. Álvaro Otacílio, 2450 — Ponta Verde, Maceió - AL',
  true,
  'FORCE_OPEN',
  '[
    {"day": 0, "enabled": true, "open": "18:00", "close": "23:30"},
    {"day": 1, "enabled": false, "open": "18:00", "close": "23:30"},
    {"day": 2, "enabled": true, "open": "18:00", "close": "23:30"},
    {"day": 3, "enabled": true, "open": "18:00", "close": "23:30"},
    {"day": 4, "enabled": true, "open": "18:00", "close": "23:30"},
    {"day": 5, "enabled": true, "open": "18:00", "close": "23:59"},
    {"day": 6, "enabled": true, "open": "18:00", "close": "23:59"}
  ]'::jsonb,
  25.00,
  80.00,
  true,
  '{
    "primary_color": "#ECB90B",
    "primary_contrast_color": "#FFFFFF",
    "secondary_color": "#1F2937",
    "background_color": "#F4F5F7",
    "text_color": "#1F2937",
    "header_style": "light",
    "layout_mode": "list",
    "show_featured": true,
    "show_promo_banners": false,
    "promo_banners": [
      {
        "id": "promo-1",
        "badge": "FRETE GRÁTIS",
        "title": "Entrega grátis acima de R$ 80",
        "subtitle": "Válido para todos os bairros participantes hoje."
      },
      {
        "id": "promo-2",
        "badge": "CUPOM DELIS10",
        "title": "10% OFF no seu pedido",
        "subtitle": "Use o código DELIS10 no carrinho em pedidos a partir de R$ 30.",
        "highlight": "DELIS10"
      }
    ]
  }'::jsonb,
  '{
    "enable_delivery": true,
    "enable_pickup": true,
    "enable_dine_in": false,
    "enable_coupons": true,
    "payment_methods": ["PIX", "CARD_ON_DELIVERY", "CASH"],
    "card_brands": ["Visa", "Mastercard", "Elo", "Hipercard"],
    "pix_key": "pagamentos@delisburger.com.br",
    "receipt_footer_text": "Obrigado pela preferência! Siga @delisburger",
    "closed_message": "No momento estamos fechados. Confira nosso horário de atendimento (Ter a Dom, 18h às 23h30) e volte em breve!",
    "footer_message": "Delis Burger & Grill • Maceió - AL"
  }'::jsonb
)
on conflict (id) do nothing;

-- Neighborhoods
insert into public.neighborhoods (id, name, delivery_fee, courier_fee, estimated_minutes, active)
values
  ('00000000-0000-4000-8000-000000000101', 'Ponta Verde', 5.00, 4.00, 30, true),
  ('00000000-0000-4000-8000-000000000102', 'Jatiúca', 6.00, 5.00, 35, true),
  ('00000000-0000-4000-8000-000000000103', 'Pajuçara', 6.00, 5.00, 35, true),
  ('00000000-0000-4000-8000-000000000104', 'Mangabeiras', 8.00, 6.00, 40, true),
  ('00000000-0000-4000-8000-000000000105', 'Farol', 10.00, 7.50, 45, true),
  ('00000000-0000-4000-8000-000000000106', 'Benedito Bentes', 14.00, 11.00, 55, true)
on conflict (id) do nothing;

-- Categories
insert into public.categories (id, name, sort_order, active)
values
  ('00000000-0000-4000-8000-000000000201', 'Burgers Artesanais', 1, true),
  ('00000000-0000-4000-8000-000000000202', 'Combos', 2, true),
  ('00000000-0000-4000-8000-000000000203', 'Porções & Acompanhamentos', 3, true),
  ('00000000-0000-4000-8000-000000000204', 'Bebidas', 4, true)
on conflict (id) do nothing;

-- Products
insert into public.products (id, category_id, name, description, base_price, image_url, is_featured, allow_fractional, fractional_pricing_rule, available)
values
  ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000201', 'Delis Clássico Smash', 'Dois blends bovinos 90g prensados na chapa, queijo cheddar inglês duplo, picles da casa e molho especial.', 29.90, '/images/burger-smash.svg', true, false, null, true),
  ('00000000-0000-4000-8000-000000000302', '00000000-0000-4000-8000-000000000201', 'Bacon Supreme na Brasa', 'Hambúrguer 160g grelhado no carvão, bacon artesanal em tiras, cheddar cremoso e cebola caramelizada.', 36.90, '/images/burger-bacon.svg', true, false, null, true),
  ('00000000-0000-4000-8000-000000000303', '00000000-0000-4000-8000-000000000201', 'Truffle Brie Melt', 'Blend angus 180g, queijo brie derretido, cogumelos salteados e maionese trufada no pão brioche.', 42.90, '/images/burger-truffle.svg', false, false, null, true),
  ('00000000-0000-4000-8000-000000000304', '00000000-0000-4000-8000-000000000201', 'Garden Veggie Burger', 'Burger crocante de grão-de-bico e cogumelos, queijo prato, alface americana, tomate e aioli de ervas.', 31.90, '/images/burger-veggie.svg', false, false, null, true),
  ('00000000-0000-4000-8000-000000000305', '00000000-0000-4000-8000-000000000202', 'Combo Delis Individual', '1 Delis Clássico Smash + Batata Frita Crocante P + 1 Refrigerante lata à sua escolha.', 46.90, '/images/combo-individual.svg', true, false, null, true),
  ('00000000-0000-4000-8000-000000000306', '00000000-0000-4000-8000-000000000202', 'Combo Casal na Brasa', '2 Burgers artesanais + 1 Batata Cheddar & Bacon G + 2 Refrigerantes lata para compartilhar.', 89.90, '/images/combo-casal.svg', true, false, null, true),
  ('00000000-0000-4000-8000-000000000307', '00000000-0000-4000-8000-000000000203', 'Batata Cheddar & Bacon', 'Porção generosa de batatas rústicas crocantes cobertas com cheddar cremoso e farofa de bacon.', 26.90, '/images/fries-cheddar.svg', false, false, null, true),
  ('00000000-0000-4000-8000-000000000308', '00000000-0000-4000-8000-000000000203', 'Onion Rings Empanadas', '12 anéis de cebola dourados e super crocantes acompanhados de molho barbecue defumado.', 22.90, '/images/onion-rings.svg', false, false, null, true),
  ('00000000-0000-4000-8000-000000000309', '00000000-0000-4000-8000-000000000204', 'Coca-Cola Lata 350ml', 'Bem gelada na temperatura ideal para acompanhar seu burger.', 7.50, '/images/coca-cola.svg', false, false, null, true),
  ('00000000-0000-4000-8000-000000000310', '00000000-0000-4000-8000-000000000204', 'Limonada Suíça da Casa 400ml', 'Preparada na hora com limão tahiti fresco e toque de hortelã.', 12.90, '/images/limonada.svg', false, false, null, true)
on conflict (id) do nothing;

-- Addon Groups
insert into public.addon_groups (id, product_id, name, min_select, max_select, sort_order)
values
  ('00000000-0000-4000-8000-000000000401', '00000000-0000-4000-8000-000000000301', 'Ponto da Carne', 1, 1, 1),
  ('00000000-0000-4000-8000-000000000402', '00000000-0000-4000-8000-000000000301', 'Escolha o Pão', 1, 1, 2),
  ('00000000-0000-4000-8000-000000000403', '00000000-0000-4000-8000-000000000301', 'Turbine seu Burger', 0, 3, 3),
  ('00000000-0000-4000-8000-000000000404', '00000000-0000-4000-8000-000000000302', 'Ponto da Carne', 1, 1, 1),
  ('00000000-0000-4000-8000-000000000405', '00000000-0000-4000-8000-000000000302', 'Adicionais Especiais', 0, 3, 2),
  ('00000000-0000-4000-8000-000000000406', '00000000-0000-4000-8000-000000000303', 'Ponto da Carne', 1, 1, 1),
  ('00000000-0000-4000-8000-000000000407', '00000000-0000-4000-8000-000000000303', 'Molhos Extras', 0, 2, 2),
  ('00000000-0000-4000-8000-000000000408', '00000000-0000-4000-8000-000000000305', 'Escolha a Bebida', 1, 1, 1),
  ('00000000-0000-4000-8000-000000000409', '00000000-0000-4000-8000-000000000305', 'Molhos da Casa', 0, 2, 2),
  ('00000000-0000-4000-8000-000000000410', '00000000-0000-4000-8000-000000000306', 'Ponto dos Burgers', 1, 1, 1),
  ('00000000-0000-4000-8000-000000000411', '00000000-0000-4000-8000-000000000306', 'Escolha 2 Bebidas', 2, 2, 2),
  ('00000000-0000-4000-8000-000000000412', '00000000-0000-4000-8000-000000000307', 'Molhos Extras', 0, 2, 1)
on conflict (id) do nothing;

-- Addon Items
insert into public.addon_items (id, group_id, name, price, available)
values
  ('00000000-0000-4000-8000-000000000501', '00000000-0000-4000-8000-000000000401', 'Mal Passado', 0.00, true),
  ('00000000-0000-4000-8000-000000000502', '00000000-0000-4000-8000-000000000401', 'Ao Ponto', 0.00, true),
  ('00000000-0000-4000-8000-000000000503', '00000000-0000-4000-8000-000000000401', 'Bem Passado', 0.00, true),
  ('00000000-0000-4000-8000-000000000504', '00000000-0000-4000-8000-000000000402', 'Brioche na Manteiga', 0.00, true),
  ('00000000-0000-4000-8000-000000000505', '00000000-0000-4000-8000-000000000402', 'Pão Australiano', 2.50, true),
  ('00000000-0000-4000-8000-000000000506', '00000000-0000-4000-8000-000000000403', 'Bacon Crocante Extra', 5.00, true),
  ('00000000-0000-4000-8000-000000000507', '00000000-0000-4000-8000-000000000403', 'Blend Smash 90g Extra', 8.00, true),
  ('00000000-0000-4000-8000-000000000508', '00000000-0000-4000-8000-000000000403', 'Cheddar Inglês Extra', 4.00, true),
  ('00000000-0000-4000-8000-000000000509', '00000000-0000-4000-8000-000000000404', 'Ao Ponto (Recomendado)', 0.00, true),
  ('00000000-0000-4000-8000-000000000510', '00000000-0000-4000-8000-000000000404', 'Bem Passado', 0.00, true),
  ('00000000-0000-4000-8000-000000000511', '00000000-0000-4000-8000-000000000405', 'Cebola Crispy', 4.50, true),
  ('00000000-0000-4000-8000-000000000512', '00000000-0000-4000-8000-000000000405', 'Ovo Caipira na Chapa', 3.50, true),
  ('00000000-0000-4000-8000-000000000513', '00000000-0000-4000-8000-000000000405', 'Dobro de Cheddar', 5.50, true),
  ('00000000-0000-4000-8000-000000000514', '00000000-0000-4000-8000-000000000406', 'Ao Ponto', 0.00, true),
  ('00000000-0000-4000-8000-000000000515', '00000000-0000-4000-8000-000000000406', 'Mal Passado', 0.00, true),
  ('00000000-0000-4000-8000-000000000516', '00000000-0000-4000-8000-000000000407', 'Maionese Trufada Extra', 4.50, true),
  ('00000000-0000-4000-8000-000000000517', '00000000-0000-4000-8000-000000000407', 'Barbecue Defumado', 3.00, true),
  ('00000000-0000-4000-8000-000000000518', '00000000-0000-4000-8000-000000000408', 'Coca-Cola 350ml', 0.00, true),
  ('00000000-0000-4000-8000-000000000519', '00000000-0000-4000-8000-000000000408', 'Coca-Cola Zero 350ml', 0.00, true),
  ('00000000-0000-4000-8000-000000000520', '00000000-0000-4000-8000-000000000408', 'Guaraná Antarctica 350ml', 0.00, true),
  ('00000000-0000-4000-8000-000000000521', '00000000-0000-4000-8000-000000000408', 'Limonada Suíça 400ml', 4.50, true),
  ('00000000-0000-4000-8000-000000000522', '00000000-0000-4000-8000-000000000409', 'Maionese Verde da Casa', 2.50, true),
  ('00000000-0000-4000-8000-000000000523', '00000000-0000-4000-8000-000000000409', 'Molho Bacon Defumado', 3.00, true),
  ('00000000-0000-4000-8000-000000000524', '00000000-0000-4000-8000-000000000410', 'Ambos Ao Ponto', 0.00, true),
  ('00000000-0000-4000-8000-000000000525', '00000000-0000-4000-8000-000000000410', 'Ambos Bem Passados', 0.00, true),
  ('00000000-0000-4000-8000-000000000526', '00000000-0000-4000-8000-000000000411', 'Coca-Cola 350ml', 0.00, true),
  ('00000000-0000-4000-8000-000000000527', '00000000-0000-4000-8000-000000000411', 'Coca-Cola Zero 350ml', 0.00, true),
  ('00000000-0000-4000-8000-000000000528', '00000000-0000-4000-8000-000000000411', 'Guaraná Antarctica 350ml', 0.00, true),
  ('00000000-0000-4000-8000-000000000529', '00000000-0000-4000-8000-000000000412', 'Maionese Verde', 2.50, true),
  ('00000000-0000-4000-8000-000000000530', '00000000-0000-4000-8000-000000000412', 'Barbecue da Casa', 2.50, true)
on conflict (id) do nothing;

-- Coupons
insert into public.coupons (id, code, discount_type, discount_value, min_order_value, max_uses, current_uses, expires_at, active)
values
  ('00000000-0000-4000-8000-000000000601', 'DELIS10', 'PERCENTAGE', 10.00, 30.00, 500, 42, '2027-12-31T23:59:59.000Z', true),
  ('00000000-0000-4000-8000-000000000602', 'PRIMEIRACOMPRA', 'FIXED', 12.00, 40.00, 200, 15, '2027-12-31T23:59:59.000Z', true),
  ('00000000-0000-4000-8000-000000000603', 'EXPIRADO', 'PERCENTAGE', 20.00, 20.00, 100, 10, '2024-01-01T00:00:00.000Z', true)
on conflict (id) do nothing;
