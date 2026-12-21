import { z } from 'zod'

// Fields without defaults: `.partial()` keeps a default, so an update would reset every field it left out.
const PostFields = z.object({
  title: z.string().min(1, 'Title is required').max(300),
  slug: z
    .string()
    .min(1, 'Slug is required')
    .max(150)
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase letters, numbers, and hyphens only'),
  excerpt: z.string().max(500).optional(),
  content: z.string().min(1, 'Content is required'),
  coverImage: z.union([z.string().url(), z.literal('')]).optional(),
  isPublished: z.boolean(),
})

export const CreatePostSchema = PostFields.extend({
  isPublished: PostFields.shape.isPublished.default(false),
})

export const UpdatePostSchema = PostFields.partial()

export type CreatePostInput = z.infer<typeof CreatePostSchema>
export type UpdatePostInput = z.infer<typeof UpdatePostSchema>
