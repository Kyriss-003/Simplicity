import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OAUTH_CALLBACK_EVENT,
  extractOAuthParamsFromUrl,
  getOAuthPayloadKey,
  isFreshStoredOAuthPayload,
  isTrustedCallbackOrigin,
  parseOAuthCallbackPayload,
} from '../src/lib/oauthCallback';

test('isTrustedCallbackOrigin allows currentOrigin, run.app, localhost, and 127.0.0.1', () => {
  assert.equal(isTrustedCallbackOrigin('https://example.com', 'https://example.com'), true);
  assert.equal(
    isTrustedCallbackOrigin(
      'https://ais-dev-wnuyl4sef4peyhi46pynux-380751046406.europe-west2.run.app',
      'https://other.example.com'
    ),
    true
  );
  assert.equal(isTrustedCallbackOrigin('http://localhost:3000'), true);
  assert.equal(isTrustedCallbackOrigin('http://127.0.0.1:3000'), true);
  assert.equal(isTrustedCallbackOrigin('https://evil.com', 'https://example.com'), false);
  assert.equal(isTrustedCallbackOrigin('javascript:alert(1)'), false);
  assert.equal(isTrustedCallbackOrigin(''), false);
});

test('parseOAuthCallbackPayload validates and normalizes valid callback payloads', () => {
  const parsed = parseOAuthCallbackPayload({
    type: OAUTH_CALLBACK_EVENT,
    code: '  pkce_code_123  ',
    flowId: 'flow_abc',
    timestamp: 1700000000000,
  });

  assert.deepEqual(parsed, {
    type: OAUTH_CALLBACK_EVENT,
    code: 'pkce_code_123',
    flowId: 'flow_abc',
    accessToken: null,
    refreshToken: null,
    error: null,
    errorDescription: null,
    timestamp: 1700000000000,
  });

  assert.equal(parseOAuthCallbackPayload(null), null);
  assert.equal(parseOAuthCallbackPayload({ type: 'OTHER' }), null);
  assert.equal(parseOAuthCallbackPayload({ type: OAUTH_CALLBACK_EVENT }), null);
});

test('getOAuthPayloadKey creates consistent deduplication keys across delivery channels', () => {
  const fromPostMessage = parseOAuthCallbackPayload({
    type: OAUTH_CALLBACK_EVENT,
    code: 'abc123',
    timestamp: 1000,
  });
  const fromBroadcast = parseOAuthCallbackPayload({
    type: OAUTH_CALLBACK_EVENT,
    code: 'abc123',
    timestamp: 1020,
  });
  if (!fromPostMessage || !fromBroadcast) {
    assert.fail('Expected parsed payloads');
  }
  assert.equal(getOAuthPayloadKey(fromPostMessage), getOAuthPayloadKey(fromBroadcast));
  assert.equal(getOAuthPayloadKey(fromPostMessage), 'code:abc123');
});

test('isFreshStoredOAuthPayload rejects stale payloads', () => {
  const payload = parseOAuthCallbackPayload({
    type: OAUTH_CALLBACK_EVENT,
    code: 'abc',
    timestamp: 100_000,
  });
  if (!payload) {
    assert.fail('Expected parsed payload');
  }
  assert.equal(isFreshStoredOAuthPayload(payload, 120_000, 60_000), true);
  assert.equal(isFreshStoredOAuthPayload(payload, 170_000, 60_000), false);
});

test('extractOAuthParamsFromUrl extracts PKCE code, sb_flow_id, implicit tokens, and errors', () => {
  const pkce = extractOAuthParamsFromUrl(
    'https://ais-dev.run.app/auth/callback?code=auth_999&sb_flow_id=f_1'
  );
  if (!pkce) assert.fail('Expected pkce payload');
  assert.equal(pkce.code, 'auth_999');
  assert.equal(pkce.flowId, 'f_1');

  const implicit = extractOAuthParamsFromUrl(
    'https://ais-dev.run.app/auth/callback#access_token=at_1&refresh_token=rt_1'
  );
  if (!implicit) assert.fail('Expected implicit payload');
  assert.equal(implicit.accessToken, 'at_1');
  assert.equal(implicit.refreshToken, 'rt_1');

  const err = extractOAuthParamsFromUrl(
    'https://ais-dev.run.app/auth/callback?error=access_denied&error_description=User+cancelled'
  );
  if (!err) assert.fail('Expected err payload');
  assert.equal(err.error, 'access_denied');
  assert.equal(err.errorDescription, 'User cancelled');

  assert.equal(extractOAuthParamsFromUrl('https://ais-dev.run.app/'), null);
});
