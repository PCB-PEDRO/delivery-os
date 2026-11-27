import { z } from "zod";
import type { UserRole } from "@/types/database";

export const createTeamMemberSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, "Informe o nome completo (mín. 2 caracteres).")
    .max(120, "Nome muito longo."),
  email: z
    .string()
    .trim()
    .email("Informe um e-mail válido.")
    .transform((v) => v.toLowerCase()),
  password: z
    .string()
    .min(6, "A senha deve ter ao menos 6 caracteres.")
    .max(100, "Senha muito longa."),
  phone: z.string().trim().max(30).optional().default(""),
  role: z.enum(["ADMIN", "ATTENDANT", "COURIER"]),
});

export const updateTeamMemberSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, "Informe o nome completo (mín. 2 caracteres).")
    .max(120, "Nome muito longo.")
    .optional(),
  phone: z.string().trim().max(30).optional(),
  role: z.enum(["ADMIN", "ATTENDANT", "COURIER"]).optional(),
  active: z.boolean().optional(),
  password: z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val : undefined))
    .refine(
      (val) => val === undefined || val.length >= 6,
      "A nova senha deve ter ao menos 6 caracteres."
    ),
});

export interface TeamSelfModCheckInput {
  actingAdminId: string;
  targetUserId: string;
  nextActive?: boolean;
  nextRole?: UserRole;
}

export function validateTeamSelfModification({
  actingAdminId,
  targetUserId,
  nextActive,
  nextRole,
}: TeamSelfModCheckInput): { valid: boolean; error?: string } {
  if (actingAdminId !== targetUserId) {
    return { valid: true };
  }

  if (nextActive === false) {
    return {
      valid: false,
      error: "Você não pode desativar sua própria conta de administrador.",
    };
  }

  if (nextRole !== undefined && nextRole !== "ADMIN") {
    return {
      valid: false,
      error: "Você não pode rebaixar sua própria função de administrador.",
    };
  }

  return { valid: true };
}
