import type {
  AddonGroup,
  AddonItem,
  Category,
  Coupon,
  Neighborhood,
  Product,
  ProductWithAddons,
  StoreSettings,
} from "@/types/database";

export const mockStoreSettings: StoreSettings = {
  id: "store-delis-01",
  name: "Delis Burger & Grill",
  description:
    "Burgers artesanais na brasa, batatas crocantes e combos feitos na hora.",
  logo_url: "/images/logo.svg",
  banner_url: "/images/banner.svg",
  favicon_url: "/images/logo.svg",
  whatsapp: "5582999887766",
  instagram_url: "https://instagram.com/delisburger",
  address_text: "Av. Álvaro Otacílio, 2450 — Ponta Verde, Maceió - AL",
  is_open: true,
  manual_override: "FORCE_OPEN",
  opening_hours_json: [
    { day: 0, enabled: true, open: "18:00", close: "23:30" },
    { day: 1, enabled: false, open: "18:00", close: "23:30" },
    { day: 2, enabled: true, open: "18:00", close: "23:30" },
    { day: 3, enabled: true, open: "18:00", close: "23:30" },
    { day: 4, enabled: true, open: "18:00", close: "23:30" },
    { day: 5, enabled: true, open: "18:00", close: "23:59" },
    { day: 6, enabled: true, open: "18:00", close: "23:59" },
  ],
  min_order_value: 25,
  free_delivery_min_value: 80,
  auto_accept_ifood: true,
  ninety_nine_food_enabled: false,
  ninety_nine_food_store_id: null,
  ninety_nine_food_auto_accept: false,
  theme_json: {
    primary_color: "#ECB90B",
    primary_contrast_color: "#FFFFFF",
    secondary_color: "#1F2937",
    background_color: "#F4F5F7",
    text_color: "#1F2937",
    header_style: "light",
    layout_mode: "list",
    show_featured: true,
    show_promo_banners: false,
    promo_banners: [
      {
        id: "promo-1",
        badge: "FRETE GRÁTIS",
        title: "Entrega grátis acima de R$ 80",
        subtitle: "Válido para todos os bairros participantes hoje.",
      },
      {
        id: "promo-2",
        badge: "CUPOM DELIS10",
        title: "10% OFF no seu pedido",
        subtitle: "Use o código DELIS10 no carrinho em pedidos a partir de R$ 30.",
        highlight: "DELIS10",
      },
    ],
  },
  features_json: {
    enable_delivery: true,
    enable_pickup: true,
    enable_dine_in: false,
    enable_coupons: true,
    require_courier_on_dispatch: true,
    enable_waiter_ready_alert: false,
    auto_accept_orders: false,
    payment_methods: ["PIX", "CARD_ON_DELIVERY", "CASH"],
    card_brands: ["Visa", "Mastercard", "Elo", "Hipercard"],
    pix_key: "pagamentos@delisburger.com.br",
    receipt_footer_text: "Obrigado pela preferência! Siga @delisburger",
    closed_message:
      "No momento estamos fechados. Confira nosso horário de atendimento (Ter a Dom, 18h às 23h30) e volte em breve!",
    footer_message: "Delis Burger & Grill • Maceió - AL",
  },
};

export const mockNeighborhoods: Neighborhood[] = [
  {
    id: "nb-ponta-verde",
    name: "Ponta Verde",
    delivery_fee: 5,
    courier_fee: 4,
    estimated_minutes: 30,
    active: true,
  },
  {
    id: "nb-jatiuca",
    name: "Jatiúca",
    delivery_fee: 6,
    courier_fee: 5,
    estimated_minutes: 35,
    active: true,
  },
  {
    id: "nb-pajucara",
    name: "Pajuçara",
    delivery_fee: 6,
    courier_fee: 5,
    estimated_minutes: 35,
    active: true,
  },
  {
    id: "nb-mangabeiras",
    name: "Mangabeiras",
    delivery_fee: 8,
    courier_fee: 6,
    estimated_minutes: 40,
    active: true,
  },
  {
    id: "nb-farol",
    name: "Farol",
    delivery_fee: 10,
    courier_fee: 7.5,
    estimated_minutes: 45,
    active: true,
  },
  {
    id: "nb-benedito-bentes",
    name: "Benedito Bentes",
    delivery_fee: 14,
    courier_fee: 11,
    estimated_minutes: 55,
    active: true,
  },
];

export const mockCategories: Category[] = [
  { id: "cat-burgers", name: "Burgers Artesanais", sort_order: 1, active: true },
  { id: "cat-combos", name: "Combos", sort_order: 2, active: true },
  {
    id: "cat-sides",
    name: "Porções & Acompanhamentos",
    sort_order: 3,
    active: true,
  },
  { id: "cat-drinks", name: "Bebidas", sort_order: 4, active: true },
];

export const mockProducts: Product[] = [
  {
    id: "prod-smash-classico",
    category_id: "cat-burgers",
    name: "Delis Clássico Smash",
    description:
      "Dois blends bovinos 90g prensados na chapa, queijo cheddar inglês duplo, picles da casa e molho especial.",
    base_price: 29.9,
    image_url: "/images/burger-smash.svg",
    is_featured: true,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
  },
  {
    id: "prod-bacon-supreme",
    category_id: "cat-burgers",
    name: "Bacon Supreme na Brasa",
    description:
      "Hambúrguer 160g grelhado no carvão, bacon artesanal em tiras, cheddar cremoso e cebola caramelizada.",
    base_price: 36.9,
    image_url: "/images/burger-bacon.svg",
    is_featured: true,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
  },
  {
    id: "prod-truffle-melt",
    category_id: "cat-burgers",
    name: "Truffle Brie Melt",
    description:
      "Blend angus 180g, queijo brie derretido, cogumelos salteados e maionese trufada no pão brioche.",
    base_price: 42.9,
    image_url: "/images/burger-truffle.svg",
    is_featured: false,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
  },
  {
    id: "prod-veggie-garden",
    category_id: "cat-burgers",
    name: "Garden Veggie Burger",
    description:
      "Burger crocante de grão-de-bico e cogumelos, queijo prato, alface americana, tomate e aioli de ervas.",
    base_price: 31.9,
    image_url: "/images/burger-veggie.svg",
    is_featured: false,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
  },
  {
    id: "prod-combo-individual",
    category_id: "cat-combos",
    name: "Combo Delis Individual",
    description:
      "1 Delis Clássico Smash + Batata Frita Crocante P + 1 Refrigerante lata à sua escolha.",
    base_price: 46.9,
    image_url: "/images/combo-individual.svg",
    is_featured: true,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
  },
  {
    id: "prod-combo-casal",
    category_id: "cat-combos",
    name: "Combo Casal na Brasa",
    description:
      "2 Burgers artesanais + 1 Batata Cheddar & Bacon G + 2 Refrigerantes lata para compartilhar.",
    base_price: 89.9,
    image_url: "/images/combo-casal.svg",
    is_featured: true,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
  },
  {
    id: "prod-batata-cheddar",
    category_id: "cat-sides",
    name: "Batata Cheddar & Bacon",
    description:
      "Porção generosa de batatas rústicas crocantes cobertas com cheddar cremoso e farofa de bacon.",
    base_price: 26.9,
    image_url: "/images/fries-cheddar.svg",
    is_featured: false,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
  },
  {
    id: "prod-onion-rings",
    category_id: "cat-sides",
    name: "Onion Rings Empanadas",
    description:
      "12 anéis de cebola dourados e super crocantes acompanhados de molho barbecue defumado.",
    base_price: 22.9,
    image_url: "/images/onion-rings.svg",
    is_featured: false,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
  },
  {
    id: "prod-coca-lata",
    category_id: "cat-drinks",
    name: "Coca-Cola Lata 350ml",
    description: "Bem gelada na temperatura ideal para acompanhar seu burger.",
    base_price: 7.5,
    image_url: "/images/coca-cola.svg",
    is_featured: false,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
  },
  {
    id: "prod-limonada",
    category_id: "cat-drinks",
    name: "Limonada Suíça da Casa 400ml",
    description: "Preparada na hora com limão tahiti fresco e toque de hortelã.",
    base_price: 12.9,
    image_url: "/images/limonada.svg",
    is_featured: false,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
  },
];

export const mockAddonGroups: AddonGroup[] = [
  // Delis Clássico Smash
  {
    id: "grp-smash-ponto",
    product_id: "prod-smash-classico",
    name: "Ponto da Carne",
    min_select: 1,
    max_select: 1,
    sort_order: 1,
  },
  {
    id: "grp-smash-pao",
    product_id: "prod-smash-classico",
    name: "Escolha o Pão",
    min_select: 1,
    max_select: 1,
    sort_order: 2,
  },
  {
    id: "grp-smash-extras",
    product_id: "prod-smash-classico",
    name: "Turbine seu Burger",
    min_select: 0,
    max_select: 3,
    sort_order: 3,
  },

  // Bacon Supreme
  {
    id: "grp-bacon-ponto",
    product_id: "prod-bacon-supreme",
    name: "Ponto da Carne",
    min_select: 1,
    max_select: 1,
    sort_order: 1,
  },
  {
    id: "grp-bacon-extras",
    product_id: "prod-bacon-supreme",
    name: "Adicionais Especiais",
    min_select: 0,
    max_select: 3,
    sort_order: 2,
  },

  // Truffle Brie Melt
  {
    id: "grp-truffle-ponto",
    product_id: "prod-truffle-melt",
    name: "Ponto da Carne",
    min_select: 1,
    max_select: 1,
    sort_order: 1,
  },
  {
    id: "grp-truffle-molhos",
    product_id: "prod-truffle-melt",
    name: "Molhos Extras",
    min_select: 0,
    max_select: 2,
    sort_order: 2,
  },

  // Combo Individual
  {
    id: "grp-combo-ind-bebida",
    product_id: "prod-combo-individual",
    name: "Escolha a Bebida",
    min_select: 1,
    max_select: 1,
    sort_order: 1,
  },
  {
    id: "grp-combo-ind-molho",
    product_id: "prod-combo-individual",
    name: "Molhos da Casa",
    min_select: 0,
    max_select: 2,
    sort_order: 2,
  },

  // Combo Casal
  {
    id: "grp-combo-casal-burgers",
    product_id: "prod-combo-casal",
    name: "Ponto dos Burgers",
    min_select: 1,
    max_select: 1,
    sort_order: 1,
  },
  {
    id: "grp-combo-casal-bebidas",
    product_id: "prod-combo-casal",
    name: "Escolha 2 Bebidas",
    min_select: 2,
    max_select: 2,
    sort_order: 2,
  },

  // Batata Cheddar
  {
    id: "grp-batata-extras",
    product_id: "prod-batata-cheddar",
    name: "Molhos Extras",
    min_select: 0,
    max_select: 2,
    sort_order: 1,
  },
];

export const mockAddonItems: AddonItem[] = [
  // Ponto Smash
  {
    id: "add-smash-mal",
    group_id: "grp-smash-ponto",
    name: "Mal Passado",
    price: 0,
    available: true,
  },
  {
    id: "add-smash-ponto",
    group_id: "grp-smash-ponto",
    name: "Ao Ponto",
    price: 0,
    available: true,
  },
  {
    id: "add-smash-bem",
    group_id: "grp-smash-ponto",
    name: "Bem Passado",
    price: 0,
    available: true,
  },

  // Pão Smash
  {
    id: "add-pao-brioche",
    group_id: "grp-smash-pao",
    name: "Brioche na Manteiga",
    price: 0,
    available: true,
  },
  {
    id: "add-pao-australiano",
    group_id: "grp-smash-pao",
    name: "Pão Australiano",
    price: 2.5,
    available: true,
  },

  // Extras Smash
  {
    id: "add-smash-bacon",
    group_id: "grp-smash-extras",
    name: "Bacon Crocante Extra",
    price: 5.0,
    available: true,
  },
  {
    id: "add-smash-blend",
    group_id: "grp-smash-extras",
    name: "Blend Smash 90g Extra",
    price: 8.0,
    available: true,
  },
  {
    id: "add-smash-cheddar",
    group_id: "grp-smash-extras",
    name: "Cheddar Inglês Extra",
    price: 4.0,
    available: true,
  },

  // Ponto Bacon Supreme
  {
    id: "add-bacon-ponto-ao",
    group_id: "grp-bacon-ponto",
    name: "Ao Ponto (Recomendado)",
    price: 0,
    available: true,
  },
  {
    id: "add-bacon-ponto-bem",
    group_id: "grp-bacon-ponto",
    name: "Bem Passado",
    price: 0,
    available: true,
  },

  // Extras Bacon Supreme
  {
    id: "add-bacon-extra-cebola",
    group_id: "grp-bacon-extras",
    name: "Cebola Crispy",
    price: 4.5,
    available: true,
  },
  {
    id: "add-bacon-extra-ovo",
    group_id: "grp-bacon-extras",
    name: "Ovo Caipira na Chapa",
    price: 3.5,
    available: true,
  },
  {
    id: "add-bacon-extra-cheddar",
    group_id: "grp-bacon-extras",
    name: "Dobro de Cheddar",
    price: 5.5,
    available: true,
  },

  // Ponto Truffle
  {
    id: "add-truffle-ao",
    group_id: "grp-truffle-ponto",
    name: "Ao Ponto",
    price: 0,
    available: true,
  },
  {
    id: "add-truffle-mal",
    group_id: "grp-truffle-ponto",
    name: "Mal Passado",
    price: 0,
    available: true,
  },

  // Molhos Truffle
  {
    id: "add-truffle-maionese",
    group_id: "grp-truffle-molhos",
    name: "Maionese Trufada Extra",
    price: 4.5,
    available: true,
  },
  {
    id: "add-truffle-barbecue",
    group_id: "grp-truffle-molhos",
    name: "Barbecue Defumado",
    price: 3.0,
    available: true,
  },

  // Bebida Combo Individual
  {
    id: "add-combo-coca",
    group_id: "grp-combo-ind-bebida",
    name: "Coca-Cola 350ml",
    price: 0,
    available: true,
  },
  {
    id: "add-combo-cocazero",
    group_id: "grp-combo-ind-bebida",
    name: "Coca-Cola Zero 350ml",
    price: 0,
    available: true,
  },
  {
    id: "add-combo-guarana",
    group_id: "grp-combo-ind-bebida",
    name: "Guaraná Antarctica 350ml",
    price: 0,
    available: true,
  },
  {
    id: "add-combo-limonada",
    group_id: "grp-combo-ind-bebida",
    name: "Limonada Suíça 400ml",
    price: 4.5,
    available: true,
  },

  // Molhos Combo Individual
  {
    id: "add-combo-verde",
    group_id: "grp-combo-ind-molho",
    name: "Maionese Verde da Casa",
    price: 2.5,
    available: true,
  },
  {
    id: "add-combo-bacon-sauce",
    group_id: "grp-combo-ind-molho",
    name: "Molho Bacon Defumado",
    price: 3.0,
    available: true,
  },

  // Combo Casal
  {
    id: "add-casal-ponto-ao",
    group_id: "grp-combo-casal-burgers",
    name: "Ambos Ao Ponto",
    price: 0,
    available: true,
  },
  {
    id: "add-casal-ponto-bem",
    group_id: "grp-combo-casal-burgers",
    name: "Ambos Bem Passados",
    price: 0,
    available: true,
  },
  {
    id: "add-casal-beb-coca",
    group_id: "grp-combo-casal-bebidas",
    name: "Coca-Cola 350ml",
    price: 0,
    available: true,
  },
  {
    id: "add-casal-beb-cocazero",
    group_id: "grp-combo-casal-bebidas",
    name: "Coca-Cola Zero 350ml",
    price: 0,
    available: true,
  },
  {
    id: "add-casal-beb-guarana",
    group_id: "grp-combo-casal-bebidas",
    name: "Guaraná Antarctica 350ml",
    price: 0,
    available: true,
  },

  // Batata Extras
  {
    id: "add-batata-verde",
    group_id: "grp-batata-extras",
    name: "Maionese Verde",
    price: 2.5,
    available: true,
  },
  {
    id: "add-batata-bbq",
    group_id: "grp-batata-extras",
    name: "Barbecue da Casa",
    price: 2.5,
    available: true,
  },
];

export const mockCoupons: Coupon[] = [
  {
    id: "coup-delis10",
    code: "DELIS10",
    discount_type: "PERCENTAGE",
    discount_value: 10,
    min_order_value: 30,
    max_uses: 500,
    current_uses: 42,
    expires_at: "2027-12-31T23:59:59.000Z",
    active: true,
  },
  {
    id: "coup-primeira",
    code: "PRIMEIRACOMPRA",
    discount_type: "FIXED",
    discount_value: 12,
    min_order_value: 40,
    max_uses: 200,
    current_uses: 15,
    expires_at: "2027-12-31T23:59:59.000Z",
    active: true,
  },
  {
    id: "coup-expirado",
    code: "EXPIRADO",
    discount_type: "PERCENTAGE",
    discount_value: 20,
    min_order_value: 20,
    max_uses: 100,
    current_uses: 10,
    expires_at: "2024-01-01T00:00:00.000Z",
    active: true,
  },
];

export function getProductsWithAddons(): ProductWithAddons[] {
  return mockProducts
    .filter((product) => product.available)
    .map((product) => {
      const groups = mockAddonGroups
        .filter((group) => group.product_id === product.id)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((group) => ({
          ...group,
          items: mockAddonItems.filter(
            (item) => item.group_id === group.id && item.available
          ),
        }));

      return {
        ...product,
        addon_groups: groups,
      };
    });
}
