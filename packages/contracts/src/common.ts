import {
  COMPANY_SIZES,
  CURRENCIES,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  SALARY_PERIODS,
  WORK_MODES,
} from "@xjobs/config";
import { z } from "zod";

export const IdParamSchema = z.object({
  id: z.string().uuid(),
});

export const JobIdParamSchema = z.object({
  jobId: z.string().uuid(),
});

export const AppIdParamSchema = z.object({
  appId: z.string().uuid(),
});

export const ReferenceParamSchema = z.object({
  reference: z.string().min(3).max(100),
});

export const PG_INT32_MAX = 2_147_483_647;

export const rejectBooleanCoercion = (val: unknown): unknown => {
  if (typeof val === "boolean" || Array.isArray(val)) return Number.NaN;
  if (typeof val === "string" && val.trim() === "") return Number.NaN;
  return val;
};

export const coercedNonNegativeInt32Schema = z.preprocess(
  rejectBooleanCoercion,
  z.coerce.number().int().nonnegative().max(PG_INT32_MAX),
);

export const coercedPositiveInt32Schema = z.preprocess(
  rejectBooleanCoercion,
  z.coerce.number().int().positive().max(PG_INT32_MAX),
);

export const PaginationQuerySchema = z.object({
  page: z
    .preprocess(rejectBooleanCoercion, z.coerce.number().int().min(1).max(PG_INT32_MAX))
    .default(1),
  limit: z
    .preprocess(rejectBooleanCoercion, z.coerce.number().int().min(1).max(100))
    .default(20),
});

export const ApiErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  statusCode: z.number().int(),
  details: z.unknown().optional(),
});

export const CurrencySchema = z.enum(CURRENCIES);
export const ExperienceLevelSchema = z.enum(EXPERIENCE_LEVELS);
export const EmploymentTypeSchema = z.enum(EMPLOYMENT_TYPES);
export const WorkModeSchema = z.enum(WORK_MODES);
export const SalaryPeriodSchema = z.enum(SALARY_PERIODS);
export const CompanySizeSchema = z.enum(COMPANY_SIZES);

export const httpUrlSchema = z
  .string()
  .trim()
  .url()
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "URL must use http:// or https:// protocol" },
  );

export type IdParam = z.infer<typeof IdParamSchema>;
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;
export type ApiError = z.infer<typeof ApiErrorSchema>;
