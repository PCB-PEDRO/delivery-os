export type UserRole = "ADMIN" | "ATTENDANT" | "COURIER";

export interface Profile {
  id: string;
  full_name: string;
  phone: string;
  role: UserRole;
  active: boolean;
}

export interface PromoBanner {
  id: string;
  title: string;
  subtitle: string;
  badge?: string;
  highlight?: string;
}

export interface ThemeConfig {
  primary_color: string;
  primary_contrast_color?: string;
  secondary_color: string;
  background_color: string;
  text_color: string;
  header_style: "light" | "dark";
  layout_mode: "list" | "grid";
  show_featured: boolean;
  show_promo_banners: boolean;
  promo_banners: PromoBanner[];
}

export interface OpeningHourSlot {
  day: 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Domingo ... 6 = Sábado
  enabled: boolean;
  open: string; // HH:mm
  close: string; // HH:mm
}

export type PaymentMethod = "PIX" | "CARD_ON_DELIVERY" | "CASH";
export type DeliveryType = "DELIVERY" | "PICKUP" | "DINE_IN";

export interface NightlyOfferConfig {
  enabled: boolean;
  product_id: string | null;
  product_ids?: string[];
  title?: string | null;
  description?: string | null;
  promo_price: number | null;
  promo_image_url: string | null;
  badge_text: string;
}

export interface FeaturesConfig {
  enable_delivery: boolean;
  enable_pickup: boolean;
  enable_dine_in: boolean;
  enable_coupons: boolean;
  require_courier_on_dispatch: boolean;
  enable_waiter_ready_alert: boolean;
  auto_accept_orders: boolean;
  nightly_offer?: NightlyOfferConfig;
  payment_methods: PaymentMethod[];
  card_brands: string[];
  pix_key: string;
  receipt_footer_text: string;
  closed_message: string;
  footer_message: string;
}

export type ManualOverride = "AUTO" | "FORCE_OPEN" | "FORCE_CLOSED";

export interface StoreSettings {
  id: string;
  name: string;
  description: string;
  logo_url: string;
  banner_url: string;
  favicon_url: string;
  whatsapp: string;
  instagram_url: string;
  address_text: string;
  is_open: boolean;
  manual_override?: ManualOverride;
  opening_hours_json: OpeningHourSlot[];
  min_order_value: number;
  free_delivery_min_value: number | null;
  auto_accept_ifood: boolean;
  ninety_nine_food_enabled?: boolean;
  ninety_nine_food_store_id?: string | null;
  ninety_nine_food_auto_accept?: boolean;
  theme_json: ThemeConfig;
  features_json: FeaturesConfig;
}

export type CouponDiscountType = "PERCENTAGE" | "FIXED";

export interface Coupon {
  id: string;
  code: string;
  discount_type: CouponDiscountType;
  discount_value: number;
  min_order_value: number;
  max_uses: number | null;
  current_uses: number;
  expires_at: string | null;
  active: boolean;
}

export interface Neighborhood {
  id: string;
  name: string;
  delivery_fee: number;
  courier_fee: number;
  estimated_minutes: number;
  active: boolean;
}

export interface Category {
  id: string;
  name: string;
  sort_order: number;
  active: boolean;
}

export type FractionalPricingRule = "HIGHEST" | "AVERAGE";

export interface Product {
  id: string;
  category_id: string;
  name: string;
  description: string;
  base_price: number;
  image_url: string;
  is_featured: boolean;
  allow_fractional: boolean;
  fractional_pricing_rule: FractionalPricingRule | null;
  available: boolean;
  external_code?: string | null;
  in_stock?: boolean;
  has_stock_tracking?: boolean;
  available_units?: number | null;
}

export type AddonGroupPricingRule = "SUM" | "AVERAGE" | "HIGHEST";

export interface AddonGroup {
  id: string;
  product_id: string;
  name: string;
  min_select: number;
  max_select: number;
  sort_order: number;
  pricing_rule?: AddonGroupPricingRule;
}

export interface AddonItem {
  id: string;
  group_id: string;
  name: string;
  description?: string | null;
  price: number;
  available: boolean;
  is_featured?: boolean;
  external_code?: string | null;
  linked_product_id?: string | null;
  in_stock?: boolean;
  has_stock_tracking?: boolean;
  available_units?: number | null;
  stock_source_label?: string | null;
}

export type OrderOrigin = "OWN_MENU" | "IFOOD" | "99FOOD" | "COUNTER";
export type OrderDeliveryType = DeliveryType | "COUNTER" | "TABLE";
export type OrderPaymentMethod = PaymentMethod | "PAY_LATER";
export type OrderPaymentStatus = "PAID" | "PENDING" | "PAY_LATER";

export type OrderStatus =
  | "PENDING"
  | "PREPARING"
  | "READY"
  | "DISPATCHED"
  | "CONCLUDED"
  | "CANCELLED";

export interface AddressData {
  street: string;
  number: string;
  complement?: string;
  reference?: string;
  neighborhood_name: string;
}

export type PrintJobReceiptType = "kitchen" | "customer" | "both";
export type PrintJobStatus = "PENDING" | "PRINTED" | "FAILED";

export interface PrintJob {
  id: string;
  order_id: string;
  receipt_type: PrintJobReceiptType;
  status: PrintJobStatus;
  requested_by: string | null;
  created_at: string;
  printed_at: string | null;
  order_display_number?: number | null;
}

export interface Order {
  id: string;
  display_number: number;
  tracking_token?: string;
  origin: OrderOrigin;
  external_id: string | null;
  status: OrderStatus;
  customer_name: string;
  customer_phone: string;
  delivery_type: OrderDeliveryType;
  table_number?: string | null;
  address_json: AddressData | null;
  neighborhood_id: string | null;
  coupon_code: string | null;
  discount_amount: number;
  subtotal: number;
  delivery_fee: number;
  total: number;
  payment_method: OrderPaymentMethod;
  payment_status?: OrderPaymentStatus;
  paid_at?: string | null;
  payment_notes?: string | null;
  change_for: number | null;
  courier_id: string | null;
  courier_fee: number | null;
  cash_register_id?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at?: string;
  delivered_at: string | null;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id?: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  addons_json: SelectedAddon[];
  notes: string | null;
  added_at?: string;
  updated_at?: string;
}

export interface OrderLiveLocation {
  order_id: string;
  courier_id: string | null;
  lat: number;
  lng: number;
  accuracy: number | null;
  heading: number | null;
  updated_at: string;
}

export type InventoryUnitType = "UNIT" | "WEIGHT_PORTION";
export type InventoryMovementType =
  | "RESTOCK"
  | "SALE"
  | "CANCEL_RESTORE"
  | "ADJUSTMENT"
  | "WASTE";
export type InventoryStatus = "OUT_OF_STOCK" | "LOW" | "OK";

export interface InventoryItem {
  id: string;
  name: string;
  unit_type: InventoryUnitType;
  current_quantity: number;
  portion_weight_grams: number | null;
  min_quantity: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InventoryMovement {
  id: string;
  inventory_item_id: string;
  type: InventoryMovementType;
  quantity_delta: number;
  order_id: string | null;
  order_item_id: string | null;
  reason: string | null;
  created_by: string | null;
  created_at: string;
}

export interface ProductInventoryRecipe {
  id: string;
  product_id: string;
  inventory_item_id: string;
  quantity_consumed: number;
}

export interface AddonInventoryRecipe {
  id: string;
  addon_item_id: string;
  inventory_item_id: string;
  quantity_consumed: number;
}

export interface CourierLocation {
  courier_id: string;
  lat: number;
  lng: number;
  updated_at: string;
}

export interface Customer {
  id: string;
  phone: string;
  full_name: string;
  neighborhood_id: string | null;
  neighborhood_name?: string | null;
  street: string | null;
  address_number: string | null;
  complement: string | null;
  reference: string | null;
  notes: string | null;
  orders_count: number;
  last_order_at: string;
  created_at: string;
  updated_at: string;
}

export type CashRegisterStatus = "OPEN" | "CLOSED";
export type CashMovementType = "SUPPLY" | "WITHDRAWAL";
export type SalesChannel = "OWN_DELIVERY" | "IFOOD" | "99FOOD" | "LOCAL";

export interface ChannelBreakdownEntry {
  count: number;
  total: number;
}

export interface CashRegisterSummary {
  completed_orders_count: number;
  in_progress_count: number;
  gross_revenue: number;
  average_ticket: number;
  total_delivery_fees: number;
  total_discounts: number;
  channels: {
    own_delivery: ChannelBreakdownEntry;
    ifood: ChannelBreakdownEntry;
    ninety_nine_food?: ChannelBreakdownEntry;
    local: ChannelBreakdownEntry;
  };
  payments: {
    CASH: ChannelBreakdownEntry;
    PIX: ChannelBreakdownEntry;
    CARD_ON_DELIVERY: ChannelBreakdownEntry;
  };
  cancelled: ChannelBreakdownEntry;
  open_tabs: ChannelBreakdownEntry;
  movements: {
    supplies_count: number;
    total_supplies: number;
    withdrawals_count: number;
    total_withdrawals: number;
  };
  drawer: {
    opening_balance: number;
    cash_sales_paid: number;
    total_supplies: number;
    total_withdrawals: number;
    expected_cash: number;
    counted_cash: number | null;
    cash_difference: number | null;
  };
}

export interface CashRegister {
  id: string;
  status: CashRegisterStatus;
  opened_by: string | null;
  opened_at: string;
  opening_balance: number;
  closed_by: string | null;
  closed_at: string | null;
  expected_cash: number | null;
  counted_cash: number | null;
  cash_difference: number | null;
  summary_json: CashRegisterSummary | null;
  notes: string | null;
}

export interface CashRegisterMovement {
  id: string;
  cash_register_id: string;
  type: CashMovementType;
  amount: number;
  reason: string;
  created_by: string | null;
  created_at: string;
}

export interface MonthlyPaymentBreakdownEntry {
  count: number;
  total: number;
}

export interface MonthlyTopProduct {
  product_name: string;
  quantity: number;
  revenue: number;
}

export interface MonthlySalesSummary {
  id?: string;
  year_month: string;
  orders_count: number;
  canceled_count: number;
  gross_revenue: number;
  delivery_fees: number;
  discounts_total: number;
  net_revenue: number;
  average_ticket: number;
  payment_breakdown_json: Record<string, MonthlyPaymentBreakdownEntry>;
  top_products_json: MonthlyTopProduct[];
  updated_at: string;
}

// Composite UI & Cart contracts

export interface AddonGroupWithItems extends AddonGroup {
  items: AddonItem[];
}

export interface ProductWithAddons extends Product {
  addon_groups: AddonGroupWithItems[];
}

export interface SelectedAddon {
  group_id: string;
  group_name: string;
  item_id: string;
  item_name: string;
  price: number;
  quantity: number;
  pricing_rule?: AddonGroupPricingRule;
}

export interface CartItem {
  cartItemId: string;
  product_id: string;
  product_name: string;
  product_image: string;
  base_price: number;
  quantity: number;
  selected_addons: SelectedAddon[];
  unit_price: number;
  total_price: number;
  notes: string;
}
