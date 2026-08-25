import { AsyncLocalStorage } from 'async_hooks';

const correlationStorage = new AsyncLocalStorage<string>();
const correlationPattern = /^[A-Za-z0-9._-]{1,128}$/;

export function runWithAuditCorrelation<T>(correlationId: string | undefined, operation: () => T) {
  return correlationId && correlationPattern.test(correlationId)
    ? correlationStorage.run(correlationId, operation)
    : operation();
}

export function currentAuditCorrelation() {
  return correlationStorage.getStore();
}

