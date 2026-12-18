import { z } from "zod";

export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const name = z.string().trim().min(1).max(30);
export const newPassword = z.string().min(8).max(200);
export const password = z.string().min(1).max(200);
export const ticket = z.string().min(20).max(100);
export const code = z.string().regex(/^\d{6}$/);
