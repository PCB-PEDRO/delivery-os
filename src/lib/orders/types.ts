import type { CustomerUpsertInput } from "@/lib/domain/customers";
import type { CartInventoryCheckItem } from "@/lib/domain/inventory";
import type {
  AddressData,
  Coupon,
  DeliveryType,
  Neighborhood,
  PaymentMethod,
  ProductWithAddons,
  SelectedAddon,
  StoreSettings,
} from "@/types/database";

export interface OrderItemInput {
  productId: string;
  quantity: number;
  selectedAddonItemIds: string[];
  notes?: string;
}

export interface CreateOrderAddressInput {
  street: string;
  number: string;
  complement?: string;
  reference?: string;
}

export interface CreateOrderRequestPayload {
  customerName: string;
  customerPhone: string;
  deliveryType: DeliveryType;
  neighborhoodId?: string;
  address?: CreateOrderAddressInput;
  couponCode?: string;
  paymentMethod: PaymentMethod;
  changeFor?: number | null;
  items: OrderItemInput[];
}

export interface PersistedOrderItem {
  product_id?: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  addons_json: SelectedAddon[];
  notes: string | null;
}

export interface PersistOrderInput {
  customer_name: string;
  customer_phone: string;
  delivery_type: DeliveryType;
  address_json: AddressData | null;
  neighborhood_id: string | null;
  coupon_code: string | null;
  discount_amount: number;
  subtotal: number;
  delivery_fee: number;
  total: number;
  payment_method: PaymentMethod;
  change_for: number | null;
  courier_fee: number;
  cash_register_id?: string | null;
  items: PersistedOrderItem[];
}

export interface OrderRepository {
  getStoreSettings(): Promise<StoreSettings | null>;
  getCashRegisterStatus?(): Promise<{
    isOpen: boolean;
    openCashRegisterId: string | null;
  }>;
  getProductsWithAddonsByIds(ids: string[]): Promise<ProductWithAddons[]>;
  getNeighborhoodById(id: string): Promise<Neighborhood | null>;
  getCouponByCode(code: string): Promise<Coupon | null>;
  validateCartInventory?(
    items: CartInventoryCheckItem[]
  ): Promise<{ ok: boolean; message?: string }>;
  insertOrder(
    input: PersistOrderInput
  ): Promise<{
    orderId: string;
    displayNumber: number;
    trackingToken?: string;
    insertedItems?: Array<{
      id: string;
      product_id?: string | null;
      product_name: string;
      quantity: number;
      addons_json: SelectedAddon[];
    }>;
  }>;
  deductInventory?(input: {
    orderId: string;
    items: Array<{
      id: string;
      product_id?: string | null;
      product_name: string;
      quantity: number;
      addons_json: SelectedAddon[];
    }>;
  }): Promise<void>;
  incrementCouponUses(couponId: string): Promise<void>;
  upsertCustomer?(input: CustomerUpsertInput): Promise<void>;
}

export interface CreateOrderResponseData {
  orderId: string;
  displayNumber: number;
  trackingToken: string;
  subtotal: number;
  discountAmount: number;
  deliveryFee: number;
  total: number;
  whatsappMessage: string;
  whatsappUrl: string;
  mockFallback?: boolean;
}
