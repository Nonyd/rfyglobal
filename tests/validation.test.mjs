// A partial update may only change the fields that were sent. Run: npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// The schemas import each other through the `@/` path from tsconfig, which Node doesn't know.
registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier.startsWith('@/') ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href : specifier, context),
})
const { CreatePostSchema, UpdatePostSchema } = await import('../src/lib/validations/blog.ts')
const { CreateScriptureSchema, UpdateScriptureSchema } = await import('../src/lib/validations/scripture.ts')
const { CreateFormSchema, UpdateFormSchema } = await import('../src/lib/validations/form.ts')

const updates = {
  post: [UpdatePostSchema, { title: 'T', slug: 't', excerpt: 'E', content: 'C', coverImage: '', isPublished: true }],
  scripture: [
    UpdateScriptureSchema,
    { reference: 'John 3:16', text: 'T', translation: 'NIV', audioUrl: '', scheduledAt: '', isActive: false, isDraft: true },
  ],
  form: [
    UpdateFormSchema,
    {
      title: 'T',
      description: 'D',
      isActive: false,
      slug: 't',
      notifyEmail: '',
      redirectUrl: null,
      fields: [{ label: 'Name', type: 'SHORT_TEXT', required: true, order: 0 }],
    },
  ],
}

for (const [name, [schema, full]] of Object.entries(updates)) {
  test(`${name}: an update returns exactly the fields that were sent`, () => {
    assert.deepEqual(Object.keys(full).sort(), Object.keys(schema.shape).sort(), 'every field is covered here')
    assert.deepEqual(schema.parse({}), {})
    for (const [key, value] of Object.entries(full)) assert.deepEqual(schema.parse({ [key]: value }), { [key]: value })
    assert.deepEqual(schema.parse(full), full)
  })
}

test('creating still fills in the defaults', () => {
  assert.equal(CreatePostSchema.parse({ title: 'T', slug: 't', content: 'C' }).isPublished, false)
  assert.deepEqual(CreateScriptureSchema.parse({ reference: 'John 3:16', text: 'T' }), {
    reference: 'John 3:16',
    text: 'T',
    translation: 'KJV',
    isActive: true,
    isDraft: false,
  })
  const form = CreateFormSchema.parse({ title: 'T', slug: 't', fields: [{ label: 'Name', type: 'SHORT_TEXT', order: 0 }] })
  assert.equal(form.fields[0].required, false)
})

test('creating still needs the required fields', () => {
  assert.equal(CreatePostSchema.safeParse({ title: 'T' }).success, false)
  assert.equal(CreateScriptureSchema.safeParse({ reference: 'John 3:16' }).success, false)
})
