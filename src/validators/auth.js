import { z } from 'zod';
const email = z.string().trim().toLowerCase().email().max(254);
const currentPassword = z.string().min(1).refine(s => Buffer.byteLength(s, 'utf8') <= 72, 'Password is too long.');
const newPassword = z.string().min(12).refine(s => Buffer.byteLength(s, 'utf8') <= 72, 'Password cannot exceed 72 bytes.');
export const loginSchema = z.object({ email, password: currentPassword }).strict();
export const passwordSchema = z.object({ currentPassword, newPassword }).strict().refine(
  v => v.currentPassword !== v.newPassword, { path: ['newPassword'], message: 'Choose a different password.' });
export const seedAdminSchema = z.object({ email, name: z.string().trim().min(1).max(100), password: newPassword });
