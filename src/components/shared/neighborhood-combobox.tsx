"use client";

import * as React from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { filterNeighborhoods } from "@/lib/domain/neighborhood-search";
import { formatBRL } from "@/lib/utils/currency";
import type { Neighborhood } from "@/types/database";

export interface NeighborhoodComboboxProps {
  id?: string;
  neighborhoods: Neighborhood[];
  value: string;
  onChange: (neighborhoodId: string) => void;
  placeholder?: string;
  disabled?: boolean;
  variant?: "store" | "admin";
  hasError?: boolean;
  showEstimatedMinutes?: boolean;
  dataTestId?: string;
  className?: string;
}

export function NeighborhoodCombobox({
  id,
  neighborhoods,
  value,
  onChange,
  placeholder = "Digite ou selecione o bairro...",
  disabled = false,
  variant = "store",
  hasError = false,
  showEstimatedMinutes = false,
  dataTestId,
  className,
}: NeighborhoodComboboxProps) {
  const reactId = React.useId();
  const inputId = id ?? `neighborhood-combobox-${reactId}`;
  const listboxId = `${inputId}-listbox`;

  const selectedNeighborhood = React.useMemo(
    () => neighborhoods.find((n) => n.id === value) ?? null,
    [neighborhoods, value]
  );

  const [open, setOpen] = React.useState(false);
  const [inputText, setInputText] = React.useState(
    selectedNeighborhood?.name ?? ""
  );
  const [isFiltering, setIsFiltering] = React.useState(false);
  const [highlightedIndex, setHighlightedIndex] = React.useState(0);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLUListElement>(null);

  // Sync display text when value changes externally (e.g., customer autocomplete or form reset)
  React.useEffect(() => {
    setInputText(selectedNeighborhood?.name ?? "");
    setIsFiltering(false);
  }, [value, selectedNeighborhood?.name]);

  const filtered = React.useMemo(
    () => filterNeighborhoods(neighborhoods, isFiltering ? inputText : ""),
    [neighborhoods, isFiltering, inputText]
  );

  const closeAndRestore = React.useCallback(() => {
    setOpen(false);
    setIsFiltering(false);
    setInputText(selectedNeighborhood?.name ?? "");
  }, [selectedNeighborhood?.name]);

  const openList = React.useCallback(() => {
    if (disabled) return;
    setOpen(true);
    setIsFiltering(false);
    const allSorted = filterNeighborhoods(neighborhoods, "");
    const selectedIdx = value
      ? allSorted.findIndex((n) => n.id === value)
      : -1;
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : 0);
  }, [disabled, neighborhoods, value]);

  const handleSelect = React.useCallback(
    (neighborhood: Neighborhood) => {
      onChange(neighborhood.id);
      setInputText(neighborhood.name);
      setIsFiltering(false);
      setOpen(false);
    },
    [onChange]
  );

  const handleClear = React.useCallback(() => {
    if (disabled) return;
    onChange("");
    setInputText("");
    setIsFiltering(true);
    setOpen(true);
    setHighlightedIndex(0);
    inputRef.current?.focus();
  }, [disabled, onChange]);

  // Close dropdown on outside pointer interaction
  React.useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        closeAndRestore();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open, closeAndRestore]);

  // Keep keyboard-highlighted item visible inside the scrollable listbox
  React.useEffect(() => {
    if (!open || highlightedIndex < 0) return;
    const optionEl = listRef.current?.querySelector<HTMLElement>(
      `[data-option-index="${highlightedIndex}"]`
    );
    optionEl?.scrollIntoView({ block: "nearest" });
  }, [open, highlightedIndex, filtered.length]);

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextValue = event.target.value;
    setInputText(nextValue);
    setIsFiltering(true);
    setOpen(true);
    setHighlightedIndex(0);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      if (filtered.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filtered.length);
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      if (filtered.length > 0) {
        setHighlightedIndex(
          (prev) => (prev - 1 + filtered.length) % filtered.length
        );
      }
      return;
    }

    if (event.key === "Enter") {
      if (open) {
        event.preventDefault();
        const activeOption = filtered[highlightedIndex];
        if (activeOption) {
          handleSelect(activeOption);
        }
      }
      return;
    }

    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        closeAndRestore();
      }
      return;
    }

    if (event.key === "Tab") {
      if (open) {
        closeAndRestore();
      }
    }
  };

  const isStore = variant === "store";
  const showClear = !disabled && (Boolean(value) || inputText.length > 0);
  const activeOptionId =
    open && filtered[highlightedIndex]
      ? `${listboxId}-option-${highlightedIndex}`
      : undefined;

  const wrapperClasses = [
    "relative flex w-full items-center rounded-md border transition-colors",
    isStore
      ? "min-h-[44px] bg-[var(--brand-surface,#ffffff)] text-sm text-[var(--brand-text,#1f2937)]"
      : "h-9 bg-white text-xs text-gray-900",
    hasError
      ? "border-rose-500 focus-within:border-rose-500"
      : isStore
        ? "border-black/15 focus-within:border-[var(--brand-primary)]"
        : "border-black/12 focus-within:border-zinc-900",
    disabled ? "cursor-not-allowed opacity-60" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const inputClasses = [
    "h-full w-full bg-transparent outline-none placeholder:text-gray-400 disabled:cursor-not-allowed",
    isStore ? "min-h-[42px] pl-3" : "pl-2.5",
    showClear ? "pr-14" : "pr-9",
  ]
    .filter(Boolean)
    .join(" ");

  const dropdownClasses = [
    "absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto overscroll-contain rounded-lg border shadow-lg",
    isStore
      ? "border-black/12 bg-[var(--brand-surface,#ffffff)] text-[var(--brand-text,#1f2937)]"
      : "border-gray-200 bg-white text-gray-900",
  ].join(" ");

  return (
    <div
      ref={containerRef}
      className={["relative w-full", className].filter(Boolean).join(" ")}
    >
      <div className={wrapperClasses}>
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          data-testid={dataTestId}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          aria-autocomplete="list"
          aria-invalid={hasError || undefined}
          value={inputText}
          placeholder={placeholder}
          onFocus={openList}
          onClick={() => {
            if (!open) openList();
          }}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          className={inputClasses}
        />

        <div className="pointer-events-auto absolute right-1 flex items-center gap-0.5">
          {showClear ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Limpar bairro"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleClear}
              className={[
                "flex items-center justify-center rounded p-1 text-gray-400 transition-colors hover:bg-black/5 hover:text-gray-700 cursor-pointer",
                isStore ? "h-7 w-7" : "h-6 w-6",
              ].join(" ")}
            >
              <X className={isStore ? "h-3.5 w-3.5" : "h-3 w-3"} />
            </button>
          ) : null}

          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label={open ? "Fechar lista de bairros" : "Abrir lista de bairros"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (open) {
                closeAndRestore();
              } else {
                openList();
                inputRef.current?.focus();
              }
            }}
            className={[
              "flex items-center justify-center rounded p-1 text-gray-400 transition-colors hover:text-gray-700 disabled:cursor-not-allowed cursor-pointer",
              isStore ? "h-7 w-7" : "h-6 w-6",
            ].join(" ")}
          >
            <ChevronDown
              className={[
                "transition-transform duration-150",
                isStore ? "h-4 w-4" : "h-3.5 w-3.5",
                open ? "rotate-180" : "",
              ]
                .filter(Boolean)
                .join(" ")}
            />
          </button>
        </div>
      </div>

      {open ? (
        <ul
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label="Bairros disponíveis"
          className={dropdownClasses}
        >
          {filtered.length === 0 ? (
            <li
              className={[
                "text-center text-gray-500",
                isStore ? "px-3 py-4 text-sm" : "px-2.5 py-3 text-xs",
              ].join(" ")}
            >
              Nenhum bairro encontrado
            </li>
          ) : (
            filtered.map((neighborhood, index) => {
              const isSelected = neighborhood.id === value;
              const isHighlighted = index === highlightedIndex;
              const feeLabel =
                neighborhood.delivery_fee <= 0
                  ? "Grátis"
                  : formatBRL(neighborhood.delivery_fee);

              const optionClasses = [
                "flex w-full cursor-pointer items-center justify-between gap-2 text-left transition-colors",
                isStore ? "min-h-[44px] px-3 py-2 text-sm" : "px-2.5 py-2 text-xs",
                isStore
                  ? isHighlighted || isSelected
                    ? "bg-[var(--brand-primary-soft,rgba(0,0,0,0.05))]"
                    : "hover:bg-black/[0.03]"
                  : isHighlighted
                    ? "bg-zinc-100"
                    : isSelected
                      ? "bg-zinc-50"
                      : "hover:bg-zinc-50",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <li
                  key={neighborhood.id}
                  id={`${listboxId}-option-${index}`}
                  role="option"
                  aria-selected={isSelected}
                  data-option-index={index}
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => handleSelect(neighborhood)}
                    className={optionClasses}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span
                        className={[
                          "truncate",
                          isSelected
                            ? isStore
                              ? "font-semibold text-[var(--brand-primary)]"
                              : "font-semibold text-zinc-900"
                            : isStore
                              ? "text-[var(--brand-text,#1f2937)]"
                              : "text-gray-800",
                        ].join(" ")}
                      >
                        {neighborhood.name}
                      </span>
                      {showEstimatedMinutes &&
                      neighborhood.estimated_minutes > 0 ? (
                        <span className="shrink-0 text-[11px] text-gray-500">
                          ~{neighborhood.estimated_minutes} min
                        </span>
                      ) : null}
                    </span>

                    <span className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={[
                          "font-medium tabular-nums",
                          neighborhood.delivery_fee <= 0
                            ? "text-emerald-600"
                            : isSelected && isStore
                              ? "text-[var(--brand-primary)]"
                              : "text-gray-600",
                        ].join(" ")}
                      >
                        {feeLabel}
                      </span>
                      {isSelected ? (
                        <Check
                          className={[
                            "shrink-0",
                            isStore
                              ? "h-4 w-4 text-[var(--brand-primary)]"
                              : "h-3.5 w-3.5 text-zinc-900",
                          ].join(" ")}
                        />
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      ) : null}
    </div>
  );
}
