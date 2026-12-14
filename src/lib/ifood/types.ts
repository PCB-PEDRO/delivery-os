export type IfoodEventCode =
  | "PLC"
  | "PLACED"
  | "CFM"
  | "CONFIRMED"
  | "DSP"
  | "DISPATCHED"
  | "CON"
  | "CONCLUDED"
  | "CAN"
  | "CANCELLED"
  | string;

export interface IfoodEvent {
  id: string;
  code: IfoodEventCode;
  fullCode?: string;
  orderId: string;
  merchantId?: string;
  createdAt?: string;
}

export interface IfoodOrderItemOption {
  id?: string;
  externalCode?: string;
  name: string;
  quantity: number;
  unitPrice?: number;
  addition?: number;
  price?: number;
  groupName?: string;
}

export interface IfoodOrderItem {
  id?: string;
  uniqueId?: string;
  externalCode?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  optionsPrice?: number;
  totalPrice?: number;
  observations?: string;
  options?: IfoodOrderItemOption[];
}

export interface IfoodPaymentMethod {
  value: number;
  currency?: string;
  method: string; // PIX | CASH | CREDIT | DEBIT | DIGITAL_WALLET | ...
  type?: "ONLINE" | "OFFLINE" | string;
  cash?: {
    changeFor?: number;
  };
}

export interface IfoodBenefit {
  value: number;
  target?: string;
  sponsorshipValues?: Array<{ name?: string; value?: number }>;
}

export interface IfoodDeliveryAddress {
  streetName?: string;
  streetNumber?: string;
  complement?: string;
  reference?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  formattedAddress?: string;
}

export interface IfoodOrderDetails {
  id: string;
  displayId?: string;
  orderType?: "DELIVERY" | "TAKEOUT" | "INDOOR" | string;
  createdAt?: string;
  customer?: {
    id?: string;
    name?: string;
    phone?: {
      number?: string;
      localizer?: string;
    };
  };
  delivery?: {
    mode?: string;
    deliveryAddress?: IfoodDeliveryAddress;
    observations?: string;
  };
  items: IfoodOrderItem[];
  total?: {
    subTotal?: number;
    deliveryFee?: number;
    benefits?: number;
    orderAmount?: number;
  };
  benefits?: IfoodBenefit[];
  payments?: {
    prepaid?: number;
    pending?: number;
    methods?: IfoodPaymentMethod[];
  };
  extraInfo?: string;
}

export type IfoodSyncAction =
  | "confirm"
  | "dispatch"
  | "readyToPickup"
  | "requestCancellation";

export interface IfoodSyncResult {
  synced: boolean;
  skipped: boolean;
  action?: IfoodSyncAction;
  error?: string;
}
