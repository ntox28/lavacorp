import type { BillingProviderType } from '../../types';
import { ManualTransferProvider } from './manualTransferProvider';
import { MidtransProvider } from './midtransProvider';
import { SimulationProvider } from './simulationProvider';
import type { PaymentProvider } from './types';

const providers: Record<BillingProviderType, PaymentProvider> = {
  manual_transfer: new ManualTransferProvider(),
  simulation: new SimulationProvider(),
  midtrans: new MidtransProvider(),
};

export function getPaymentProvider(provider: BillingProviderType): PaymentProvider {
  const instance = providers[provider];
  if (!instance) {
    throw new Error(`Payment provider "${provider}" tidak didukung.`);
  }
  return instance;
}

export function isValidBillingProvider(value: unknown): value is BillingProviderType {
  return value === 'manual_transfer' || value === 'simulation' || value === 'midtrans';
}
