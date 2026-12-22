import { describe, expect, it } from "vitest";
import {
  filterNeighborhoods,
  normalizeNeighborhoodSearchText,
} from "@/lib/domain/neighborhood-search";

const SAMPLE_NEIGHBORHOODS = [
  { id: "1", name: "Vila Jaraguá" },
  { id: "2", name: "Pajuçara" },
  { id: "3", name: "São José" },
  { id: "4", name: "Loteamento Jardim" },
  { id: "5", name: "Jardim Atlântico" },
  { id: "6", name: "Jaraguá" },
  { id: "7", name: "Centro" },
  { id: "8", name: "Ponta Verde" },
  { id: "9", name: "Aldeia São Pedro" },
];

describe("normalizeNeighborhoodSearchText", () => {
  it("removes accents, lowercases, and trims whitespace", () => {
    expect(normalizeNeighborhoodSearchText("  Pajuçara  ")).toBe("pajucara");
    expect(normalizeNeighborhoodSearchText("SÃO JOSÉ")).toBe("sao jose");
    expect(normalizeNeighborhoodSearchText("Jardim Atlântico")).toBe(
      "jardim atlantico"
    );
  });
});

describe("filterNeighborhoods", () => {
  it("returns the complete list sorted alphabetically in pt-BR when query is empty or whitespace", () => {
    const result = filterNeighborhoods(SAMPLE_NEIGHBORHOODS, "   ");
    expect(result.map((n) => n.name)).toEqual([
      "Aldeia São Pedro",
      "Centro",
      "Jaraguá",
      "Jardim Atlântico",
      "Loteamento Jardim",
      "Pajuçara",
      "Ponta Verde",
      "São José",
      "Vila Jaraguá",
    ]);
  });

  it("matches case- and accent-insensitively", () => {
    expect(
      filterNeighborhoods(SAMPLE_NEIGHBORHOODS, "pajucara").map((n) => n.name)
    ).toEqual(["Pajuçara"]);

    expect(
      filterNeighborhoods(SAMPLE_NEIGHBORHOODS, "PAJUCARA").map((n) => n.name)
    ).toEqual(["Pajuçara"]);

    expect(
      filterNeighborhoods(SAMPLE_NEIGHBORHOODS, "sao").map((n) => n.name)
    ).toEqual(["São José", "Aldeia São Pedro"]);

    expect(
      filterNeighborhoods(SAMPLE_NEIGHBORHOODS, "SÃO").map((n) => n.name)
    ).toEqual(["São José", "Aldeia São Pedro"]);
  });

  it("ranks prefix matches strictly before substring-middle matches, sorted alphabetically within each tier", () => {
    const result = filterNeighborhoods(SAMPLE_NEIGHBORHOODS, "jar");
    expect(result.map((n) => n.name)).toEqual([
      "Jaraguá",
      "Jardim Atlântico",
      "Loteamento Jardim",
      "Vila Jaraguá",
    ]);
  });

  it("returns an empty array when no neighborhood matches", () => {
    expect(filterNeighborhoods(SAMPLE_NEIGHBORHOODS, "xyz-inexistente")).toEqual(
      []
    );
  });

  it("does not mutate the input array", () => {
    const input = [
      { id: "b", name: "Zumbi" },
      { id: "a", name: "Abelha" },
    ];
    const snapshot = [...input];
    filterNeighborhoods(input, "");
    expect(input).toEqual(snapshot);
  });
});
