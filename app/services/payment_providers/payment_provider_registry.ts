import { DomainRuleException, InternalServerException } from '#exceptions/domain_exception';
import type { PaymentProvider } from '#types/contracts/payment_provider';

export default class PaymentProviderRegistry {
  private readonly providers = new Map<string, PaymentProvider>();
  private readonly enabledProviderNames: ReadonlySet<string>;

  constructor(enabledProviderNames: string[]) {
    const uniqueNames = new Set(enabledProviderNames);
    if (uniqueNames.size !== enabledProviderNames.length || uniqueNames.size === 0) {
      throw new Error('PAYMENT_PROVIDERS must contain unique provider names');
    }
    this.enabledProviderNames = uniqueNames;
  }

  register(provider: PaymentProvider): void {
    if (this.providers.has(provider.name)) {
      throw new Error(`Payment provider "${provider.name}" is already registered`);
    }
    this.providers.set(provider.name, provider);
  }

  get(providerName: string): PaymentProvider {
    if (!this.enabledProviderNames.has(providerName)) {
      throw new DomainRuleException(`Payment provider "${providerName}" is not enabled`);
    }
    const provider = this.providers.get(providerName);
    if (!provider) {
      throw new InternalServerException(
        `Payment provider "${providerName}" is enabled but not registered`
      );
    }
    return provider;
  }
}
