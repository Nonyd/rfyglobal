import { z } from 'zod'

// Fields without defaults: `.partial()` keeps a default, so an update would reset every field it left out.
const ScriptureFields = z.object({
  reference: z.string().min(1, 'Reference is required').max(100),
  text: z.string().min(1, 'Scripture text is required').max(2000),
  translation: z.string(),
  audioUrl: z.union([z.string().url(), z.literal('')]).optional(),
  scheduledAt: z.union([z.string().datetime(), z.literal('')]).optional(),
  isActive: z.boolean(),
  isDraft: z.boolean(),
})

export const CreateScriptureSchema = ScriptureFields.extend({
  translation: ScriptureFields.shape.translation.default('KJV'),
  isActive: ScriptureFields.shape.isActive.default(true),
  isDraft: ScriptureFields.shape.isDraft.default(false),
})

export const UpdateScriptureSchema = ScriptureFields.partial()

export type CreateScriptureInput = z.infer<typeof CreateScriptureSchema>
export type UpdateScriptureInput = z.infer<typeof UpdateScriptureSchema>
