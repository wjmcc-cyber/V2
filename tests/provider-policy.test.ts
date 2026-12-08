import { test } from 'node:test'
import assert from 'node:assert/strict'
import { providerDestination, providerViewBounds, safeHttpsUrl, validateFixtureOrigin } from '../src/main/provider-policy.ts'

test('ChatGPT and explicitly supported identity origins can stay embedded', () => {
  for (const url of ['https://chatgpt.com/', 'https://www.chatgpt.com/c/example', 'https://auth.openai.com/log-in',
    'https://login.microsoftonline.com/', 'https://appleid.apple.com/']) {
    assert.ok(['chatgpt', 'sign-in'].includes(providerDestination(url)))
  }
})

test('Google OAuth is recognized as unsupported inside the embedded browser', () => {
  assert.equal(providerDestination('https://accounts.google.com/o/oauth2/v2/auth'), 'restricted-sign-in')
  assert.equal(providerDestination('https://accounts.google.com.evil.example/'), 'external')
})

test('lookalike and unrelated HTTPS origins require an external-browser decision', () => {
  for (const url of ['https://chatgpt.com.evil.example/', 'https://evil.example/?next=https://chatgpt.com',
    'https://help.openai.com/', 'https://example.com/']) assert.equal(providerDestination(url), 'external')
})

test('remote content cannot navigate to local files, scripts, cleartext or credential-bearing URLs', () => {
  for (const url of ['file:///C:/private.txt', 'javascript:alert(1)', 'data:text/html,hello', 'about:blank',
    'http://chatgpt.com/', 'https://user:secret@chatgpt.com/', 'https://chatgpt.com:8443/', 'not a URL']) {
    assert.equal(providerDestination(url), 'blocked')
    assert.equal(safeHttpsUrl(url), null)
  }
  assert.equal(safeHttpsUrl('https://chatgpt.com:443/')?.origin, 'https://chatgpt.com')
})

test('a loopback fixture is available only when explicitly injected for native tests', () => {
  const fixture = 'http://127.0.0.1:54321'
  assert.equal(providerDestination(`${fixture}/`), 'blocked')
  assert.equal(providerDestination(`${fixture}/conversation`, fixture), 'chatgpt')
  assert.equal(providerDestination('http://127.0.0.1:54322/', fixture), 'blocked')
  for (const value of ['https://example.com', 'http://localhost:5000', `${fixture}/path`, `${fixture}/?secret=1`]) {
    assert.throws(() => validateFixtureOrigin(value))
  }
})

test('native browser bounds reject malformed inputs and fit the content window', () => {
  const size = [800, 600]
  for (const bounds of [null, { x: 0, y: 0, width: '800', height: 400 },
    { x: -1, y: 0, width: 800, height: 400 }, { x: 0, y: NaN, width: 800, height: 400 },
    { x: 0, y: 0, width: 900, height: 400 }]) assert.throws(() => providerViewBounds(bounds, size))
  assert.deepEqual(providerViewBounds({ x: 0, y: 160, width: 800, height: 440 }, size),
    { x: 0, y: 160, width: 800, height: 440 })
  assert.deepEqual(providerViewBounds({ x: 790, y: 160, width: 50, height: 500 }, size),
    { x: 790, y: 160, width: 10, height: 440 })
  assert.equal(providerViewBounds({ x: 0, y: 160, width: 0, height: 0 }, size), null)
})
