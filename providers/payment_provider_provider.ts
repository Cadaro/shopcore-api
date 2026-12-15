import type { ApplicationService } from '@adonisjs/core/types';
import env from '#start/env';
import EmulatedProvider from '#services/payment_providers/emulated_provider';
import PaymentProviderRegistry from '#services/payment_providers/payment_provider_registry';

export default class PaymentProviderServiceProvider {
  constructor(protected app: ApplicationService) {}

  register() {
    const enabledProviders = env
      .get('PAYMENT_PROVIDERS')
      .split(',')
      .map((provider) => provider.trim())
      .filter(Boolean);

    this.app.container.singleton(
      PaymentProviderRegistry,
      () => new PaymentProviderRegistry(enabledProviders)
    );
  }

  async boot() {
    const providers = await this.app.container.make(PaymentProviderRegistry);
    providers.register(new EmulatedProvider(env.get('PAYMENT_EMULATED_WEBHOOK_SECRET')));
  }
}
