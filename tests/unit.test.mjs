// Unit tests for pure helpers. Run: npm test (Node 22+, uses built-in TypeScript type stripping).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { automationToday } from '../src/lib/automation-date.ts'
import { moduleForUploadUrl, resolveUploadPath, UPLOADS_DIR } from '../src/lib/upload-local.ts'
import { createHmac } from 'node:crypto'
import { manageToken, readManageToken } from '../src/lib/payments/manage-link.ts'
import { givingTypeOf, matchesRecord } from '../src/lib/payments/paid-check.ts'
import { clientIp } from '../src/lib/client-ip.ts'
import { underMemoryLimit } from '../src/lib/memory-limit.ts'
import { isSignedByHub } from '../src/lib/payments/hub-signature.ts'
import { audioSlug, audioExtension, isAcceptedAudio, isValidUploadId, titleFromFileName } from '../src/lib/audio-media.ts'

test('automationToday uses Lagos time, not the server clock', () => {
  // 23:30 UTC on 24 Dec is already 00:30 on 25 Dec in Lagos (UTC+1).
  assert.deepEqual(automationToday(new Date('2026-12-24T23:30:00Z')), {
    year: 2026,
    month: 12,
    day: 25,
    iso: '2026-12-25',
  })
  assert.equal(automationToday(new Date('2027-01-01T00:30:00Z')).iso, '2027-01-01')
  assert.equal(automationToday(new Date('2026-12-31T22:59:00Z')).iso, '2026-12-31')
})

test('moduleForUploadUrl finds the module that owns a file, however the address is written', () => {
  assert.equal(moduleForUploadUrl('/uploads/gallery/a.jpg'), 'gallery')
  assert.equal(moduleForUploadUrl('/uploads/portraits/a.jpg'), 'cms')
  assert.equal(moduleForUploadUrl('/uploads//blog/covers/a.jpg'), 'blog')
  assert.equal(moduleForUploadUrl(String.raw`/uploads/\events\a.jpg`), 'events')
  for (const unknown of [undefined, '', '/uploads/a.jpg', '/uploads/gallery-old/a.jpg', 'https://x.com/uploads/gallery/a.jpg']) {
    assert.equal(moduleForUploadUrl(unknown), null)
  }
})

test('resolveUploadPath stays inside the uploads folder', () => {
  assert.equal(resolveUploadPath('gallery/a.jpg'), path.join(UPLOADS_DIR, 'gallery', 'a.jpg'))
  for (const bad of ['../.env', 'gallery/../../.env', '..', '', '.env', 'gallery/.hidden', '/etc/passwd', String.raw`..\..\x`]) {
    const resolved = resolveUploadPath(bad)
    assert.ok(resolved === null || resolved.startsWith(UPLOADS_DIR + path.sep), `escaped with ${bad}`)
  }
  assert.equal(resolveUploadPath('../.env'), null)
  assert.equal(resolveUploadPath('.env'), null)
})

test('audio media helpers: slugs, types and upload ids', () => {
  assert.equal(audioSlug('Sunday Service: Grace & Truth!', 'ab12cd34'), 'sunday-service-grace-truth-ab12cd34')
  assert.equal(audioSlug('Ẹ̀mí Mímọ́', 'x1'), 'emi-mimo-x1')
  assert.equal(audioSlug('!!!', 'x1'), 'x1')
  assert.ok(audioSlug('a'.repeat(200), 'x1').length <= 63)
  assert.equal(audioExtension('Worship.MP3'), '.mp3')
  assert.equal(audioExtension('no-extension'), '')
  assert.ok(isAcceptedAudio('voice.opus') && isAcceptedAudio('take.FLAC') && isAcceptedAudio('memo.m4a'))
  assert.ok(isAcceptedAudio('sermon.mpeg') && isAcceptedAudio('Service.MPG') && isAcceptedAudio('clip.mpga') && isAcceptedAudio('old.mp2'))
  assert.ok(!isAcceptedAudio('virus.exe') && !isAcceptedAudio('photo.jpg') && !isAcceptedAudio('page.html'))
  assert.equal(titleFromFileName('2026_11_sunday-service.mp3'), '2026 11 sunday service')
  assert.ok(isValidUploadId('0123456789abcdef0123456789abcdef'))
  assert.ok(!isValidUploadId('../../etc') && !isValidUploadId('short') && !isValidUploadId('ABCDEF0123456789ABCD'))
})

test('isSignedByHub accepts only a fresh signature over the exact body', () => {
  const now = Date.parse('2026-12-19T12:00:00Z')
  const sign = (t, body, secret = 's3cret') => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`
  const t = now / 1000
  assert.equal(isSignedByHub('{"a":1}', sign(t, '{"a":1}'), 's3cret', now), true)
  assert.equal(isSignedByHub('{"a":2}', sign(t, '{"a":1}'), 's3cret', now), false)
  assert.equal(isSignedByHub('{"a":1}', sign(t, '{"a":1}', 'other'), 's3cret', now), false)
  assert.equal(isSignedByHub('{"a":1}', sign(t - 301, '{"a":1}'), 's3cret', now), false)
  for (const bad of [null, '', 'nonsense', `t=${t},v1=`]) assert.equal(isSignedByHub('{"a":1}', bad, 's3cret', now), false)
  assert.equal(isSignedByHub('{"a":1}', sign(t, '{"a":1}', ''), '', now), false)
})

test('a manage link opens only its own gift', () => {
  const id = 'cmxurgknm00063fg930u1f8ek'
  const token = manageToken(id, 'secret')
  assert.equal(readManageToken(token, 'secret'), id)
  assert.equal(readManageToken(token, 'other'), null)
  assert.equal(readManageToken(token.replace('cmx', 'cmy'), 'secret'), null)
  for (const bad of ['', id, `${id}.`, `${token}.x`, '../x.y']) assert.equal(readManageToken(bad, 'secret'), null)
  assert.equal(readManageToken(manageToken(id, ''), ''), null)
})

test("a small gift can't pass itself off as a paid event registration", () => {
  assert.equal(givingTypeOf({ givingType: 'partnership' }, { type: 'event', eventId: 'e1' }), 'partnership')
  assert.equal(givingTypeOf({ givingType: 'event' }, {}), 'event')
  assert.equal(givingTypeOf({}, { type: 'event' }), 'event')
  assert.equal(givingTypeOf({}, {}), 'partnership')
  assert.ok(matchesRecord({ amount: 1500.5, currency: 'NGN' }, { amount: 150050, currency: 'NGN' }))
  assert.ok(!matchesRecord({ amount: 1500, currency: 'NGN' }, { amount: 100, currency: 'NGN' }))
  assert.ok(!matchesRecord({ amount: 1500, currency: 'NGN' }, { amount: 150000, currency: 'USD' }))
})

test('the visitor address comes from the proxies, not from what the visitor sent', () => {
  const ip = (chain) => clientIp({ headers: new Headers(chain ? { 'x-forwarded-for': chain } : {}) })
  assert.equal(ip('1.1.1.1, 102.89.1.2, 172.70.1.1'), '102.89.1.2')
  assert.equal(ip('1.1.1.1, 102.89.1.2'), '102.89.1.2')
  assert.equal(ip('102.89.1.2'), '102.89.1.2')
  assert.equal(ip(''), 'unknown')
})

test('the in-process limit blocks, then lets go when the window has passed', () => {
  assert.deepEqual([1, 2, 3, 4].map((n) => underMemoryLimit('t', 3, 1000, n)), [true, true, true, false])
  assert.ok(underMemoryLimit('t', 3, 1000, 1500))
  assert.ok(underMemoryLimit('other', 3, 1000, 4))
})
