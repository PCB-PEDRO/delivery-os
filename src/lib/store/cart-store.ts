"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { roundCurrency } from "@/lib/utils/currency";
import type {
  CartItem,
  DeliveryType,
  PaymentMethod,
  SelectedAddon,
} from "@/types/database";

interface AddCartItemInput {
  product_id: string;
  product_name: string;
  product_image: string;
  base_price: number;
  quantity: number;
  selected_addons: SelectedAddon[];
  unit_price: number;
  notes: string;
}

interface CartStoreState {
  items: CartItem[];
  deliveryType: DeliveryType;
  neighborhoodId: string;
  couponCode: string;
  paymentMethod: PaymentMethod;
  _hasHydrated: boolean;
  setHasHydrated: (value: boolean) => void;
  addItem: (input: AddCartItemInput) => void;
  updateItemQuantity: (cartItemId: string, quantity: number) => void;
  removeItem: (cartItemId: string) => void;
  clearCart: () => void;
  setDeliveryType: (deliveryType: DeliveryType) => void;
  setNeighborhoodId: (neighborhoodId: string) => void;
  setCouponCode: (couponCode: string) => void;
  setPaymentMethod: (paymentMethod: PaymentMethod) => void;
}

function buildItemSignature(
  productId: string,
  addons: SelectedAddon[],
  notes: string
): string {
  const sortedAddons = [...addons]
    .sort((a, b) => a.item_id.localeCompare(b.item_id))
    .map((a) => `${a.group_id}:${a.item_id}:${a.quantity}`)
    .join("|");
  return `${productId}::${sortedAddons}::${notes.trim().toLowerCase()}`;
}

export const useCartStore = create<CartStoreState>()(
  persist(
    (set) => ({
      items: [],
      deliveryType: "DELIVERY",
      neighborhoodId: "",
      couponCode: "",
      paymentMethod: "PIX",
      _hasHydrated: false,

      setHasHydrated: (value) => set({ _hasHydrated: value }),

      addItem: (input) =>
        set((state) => {
          const incomingSig = buildItemSignature(
            input.product_id,
            input.selected_addons,
            input.notes
          );

          const existingIndex = state.items.findIndex(
            (existing) =>
              buildItemSignature(
                existing.product_id,
                existing.selected_addons,
                existing.notes
              ) === incomingSig
          );

          if (existingIndex >= 0) {
            const updatedItems = state.items.map((item, idx) => {
              if (idx !== existingIndex) return item;
              const nextQty = item.quantity + input.quantity;
              return {
                ...item,
                quantity: nextQty,
                total_price: roundCurrency(item.unit_price * nextQty),
              };
            });
            return { items: updatedItems };
          }

          const newItem: CartItem = {
            cartItemId: `${input.product_id}-${Date.now()}-${Math.random()
              .toString(36)
              .slice(2, 7)}`,
            product_id: input.product_id,
            product_name: input.product_name,
            product_image: input.product_image,
            base_price: input.base_price,
            quantity: input.quantity,
            selected_addons: input.selected_addons,
            unit_price: roundCurrency(input.unit_price),
            total_price: roundCurrency(input.unit_price * input.quantity),
            notes: input.notes.trim(),
          };

          return { items: [...state.items, newItem] };
        }),

      updateItemQuantity: (cartItemId, quantity) =>
        set((state) => {
          if (quantity <= 0) {
            return {
              items: state.items.filter(
                (item) => item.cartItemId !== cartItemId
              ),
            };
          }
          return {
            items: state.items.map((item) =>
              item.cartItemId === cartItemId
                ? {
                    ...item,
                    quantity,
                    total_price: roundCurrency(item.unit_price * quantity),
                  }
                : item
            ),
          };
        }),

      removeItem: (cartItemId) =>
        set((state) => ({
          items: state.items.filter((item) => item.cartItemId !== cartItemId),
        })),

      clearCart: () => set({ items: [], couponCode: "" }),

      setDeliveryType: (deliveryType) => set({ deliveryType }),
      setNeighborhoodId: (neighborhoodId) => set({ neighborhoodId }),
      setCouponCode: (couponCode) => set({ couponCode }),
      setPaymentMethod: (paymentMethod) => set({ paymentMethod }),
    }),
    {
      name: "delis-delivery-cart-v1",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        items: state.items,
        deliveryType: state.deliveryType,
        neighborhoodId: state.neighborhoodId,
        couponCode: state.couponCode,
        paymentMethod: state.paymentMethod,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    }
  )
);
