import { test } from 'node:test';
import assert from 'node:assert/strict';
import identity from '../netlify/functions/identity.mts';

test('nye brukarar får den felles tilgangsrolla utan å miste metadata', () => {
  const result = identity.userSignup({ user: { id: '123', appMetadata: { provider: 'email' } } });
  assert.deepEqual(result.user.appMetadata.roles, ['medlem']);
  assert.equal(result.user.appMetadata.provider, 'email');
  assert.equal(result.user.id, '123');
});
