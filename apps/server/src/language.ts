import {z} from 'zod';

// A catalog can be selected only after both HTML and plain-text mail are available.
export const languageSchema=z.enum(['en','de']);
export type Language=z.infer<typeof languageSchema>;
export const profileSchema=z.object({
 name:z.string().trim().min(1).max(80).optional(),
 language:languageSchema.nullable().optional(),
}).refine(value=>value.name!==undefined||value.language!==undefined);
export type ProfileChange=z.infer<typeof profileSchema>;
