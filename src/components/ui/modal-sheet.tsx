"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils/cn";

interface ModalContainerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  hideDefaultClose?: boolean;
}

export function BottomSheetModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  hideDefaultClose = false,
}: ModalContainerProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px]" />
        <DialogPrimitive.Content
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[94dvh] w-full max-w-[430px] flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl focus:outline-none sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100%-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl",
            className
          )}
        >
          <DialogPrimitive.Title className="sr-only">
            {title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            {description ?? title}
          </DialogPrimitive.Description>
          {children}
          {!hideDefaultClose ? (
            <DialogPrimitive.Close
              aria-label="Fechar"
              className="absolute right-3.5 top-3.5 z-30 flex h-9 w-9 items-center justify-center rounded-full bg-white text-gray-700 shadow-sm ring-1 ring-black/10 transition hover:bg-gray-50 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </DialogPrimitive.Close>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function SideDrawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
}: ModalContainerProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px]" />
        <DialogPrimitive.Content
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[95dvh] w-full max-w-[430px] flex-col overflow-hidden rounded-t-2xl bg-[var(--brand-bg)] shadow-2xl focus:outline-none sm:inset-y-0 sm:left-auto sm:right-0 sm:mx-0 sm:h-full sm:rounded-none",
            className
          )}
        >
          <div
            style={{
              backgroundColor: "var(--brand-surface, #ffffff)",
              borderColor: "var(--brand-border, rgba(0,0,0,0.12))",
              color: "var(--brand-text, #1f2937)",
            }}
            className="flex items-center justify-between border-b px-4 py-3"
          >
            <div className="min-w-0">
              <DialogPrimitive.Title className="truncate text-lg font-medium">
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-xs opacity-70">
                {description ?? "Revise seus itens e finalize o pedido"}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              aria-label="Fechar sacola"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full opacity-75 transition hover:opacity-100 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </DialogPrimitive.Close>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
