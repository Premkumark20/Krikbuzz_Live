import { z } from "zod";
import { PREDICTION_BUCKETS } from "@/types/cricket";

export const signupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(60, "Name must be at most 60 characters"),
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password is too long"),
});

export const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  password: z.string().min(1, "Password is required").max(128),
});

export const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(50),
  bucket: z.enum(PREDICTION_BUCKETS),
});

export const chatSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Message cannot be empty")
    .max(400, "Message must be at most 400 characters"),
});

export const askSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, "Question is too short")
    .max(300, "Question must be at most 300 characters"),
});

export const simulateSchema = z
  .object({
    action: z
      .enum(["step", "start", "pause", "reset", "next"])
      .optional()
      .default("step"),
  })
  .optional()
  .default({ action: "step" });

export function formatZodError(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join("; ");
}
