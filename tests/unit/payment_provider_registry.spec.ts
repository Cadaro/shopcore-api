import { test } from '@japa/runner';
import PaymentProviderRegistry from '#services/payment_providers/payment_provider_registry';
import type { PaymentProvider } from '#types/contracts/payment_provider';
import { PaymentStatus } from '#types/enum/payment_status';

const makeProvider = (name: string): PaymentProvider => ({
  name,
  createPayment: async () => ({ reference: name, status: PaymentStatus.SUCCEEDED }),
  capture: async (reference) => ({ reference, status: PaymentStatus.SUCCEEDED }),
  refund: async (reference) => ({ reference, status: PaymentStatus.REFUNDED }),
  handleWebhook: async () => ({
    eventId: `${name}-event`,
    providerReference: `${name}-reference`,
    status: PaymentStatus.SUCCEEDED,
  }),
});

test.group('Payment provider registry', () => {
  test('resolves multiple active providers by name', ({ assert }) => {
    const firstProvider = makeProvider('first');
    const secondProvider = makeProvider('second');
    const registry = new PaymentProviderRegistry(['first', 'second']);

    registry.register(firstProvider);
    registry.register(secondProvider);

    assert.strictEqual(registry.get('first'), firstProvider);
    assert.strictEqual(registry.get('second'), secondProvider);
  });

  test('rejects providers not enabled in configuration', ({ assert }) => {
    const registry = new PaymentProviderRegistry(['first']);

    assert.throws(() => registry.get('second'), /not enabled/);
  });
});
