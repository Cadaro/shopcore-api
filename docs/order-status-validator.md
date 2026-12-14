# Order Status Validator Service

This service validates order status transitions according to business rules for the ShopCore API.

## Overview

The `OrderStatusValidatorService` ensures that order status changes follow the defined legal transition paths based on the delivery method and business logic.

## Legal Status Transition Paths

New orders currently start at `NEW`. The validator also supports
`WAITING_FOR_PAYMENT` for the future prepaid-payment workflow; the paths below
show that optional starting state.

### 1. Standard Home Delivery

```
WAITING_FOR_PAYMENT → NEW → PROCESSING → COMPLETED → SENT → ON_THE_WAY → DELIVERED
```

### 2. Standard Pickup Point Delivery

```
WAITING_FOR_PAYMENT → NEW → PROCESSING → COMPLETED → SENT → ON_THE_WAY → DELIVERED_PICKUP_POINT → DELIVERED
```

### 3. Failed Home Delivery

```
WAITING_FOR_PAYMENT → NEW → PROCESSING → COMPLETED → SENT → ON_THE_WAY → FAILED_DELIVERY → RETURN_TO_SENDER
```

### 4. Failed Pickup Point Delivery

```
WAITING_FOR_PAYMENT → NEW → PROCESSING → COMPLETED → SENT → ON_THE_WAY → DELIVERED_PICKUP_POINT → FAILED_DELIVERY → RETURN_TO_SENDER
```

### 5. Orders with Hold Status

Any of the above paths can include an `ON_HOLD` status between `PROCESSING` and `COMPLETED`:

```
... → PROCESSING → ON_HOLD → PROCESSING → COMPLETED → ...
```

### 6. Payment Cancellation

```
WAITING_FOR_PAYMENT → CANCELED
NEW → CANCELED
```

## Usage

### Basic Transition Validation

```typescript
import {
  OrderStatusValidatorService,
  OrderStatusValidationError,
} from '#services/order_status_validator_service';

try {
  // Validate a single status transition
  OrderStatusValidatorService.validateTransition('NEW', 'PROCESSING');
  console.log('✅ Transition is valid');
} catch (error) {
  if (error instanceof OrderStatusValidationError) {
    console.log(`❌ Invalid transition: ${error.message}`);
    console.log(`Current: ${error.currentStatus}, Target: ${error.targetStatus}`);
  }
}
```

### Delivery Method Specific Validation

```typescript
try {
  // This will fail because DELIVERED_PICKUP_POINT is only for PICKUP_POINT delivery
  OrderStatusValidatorService.validateTransition(
    'ON_THE_WAY',
    'DELIVERED_PICKUP_POINT',
    'HOME_DELIVERY'
  );
} catch (error) {
  console.log('Expected error for invalid delivery method combination');
}

// This will succeed
OrderStatusValidatorService.validateTransition(
  'ON_THE_WAY',
  'DELIVERED_PICKUP_POINT',
  'PICKUP_POINT'
);
```

### Validate Complete Order History

```typescript
const orderHistory = [
  'WAITING_FOR_PAYMENT',
  'NEW',
  'PROCESSING',
  'COMPLETED',
  'SENT',
  'ON_THE_WAY',
  'DELIVERED',
];

try {
  OrderStatusValidatorService.validateStatusHistory(orderHistory, 'HOME_DELIVERY');
  console.log('✅ Order history is valid');
} catch (error) {
  console.log(`❌ Invalid history: ${error.message}`);
}
```

### Check Without Throwing Errors

```typescript
// Check if transition is valid without throwing
const isValid = OrderStatusValidatorService.isValidTransition('NEW', 'PROCESSING');
console.log(`Transition is ${isValid ? 'valid' : 'invalid'}`);
```

### Get Valid Next Statuses

```typescript
// Get all valid next statuses
const nextStatuses = OrderStatusValidatorService.getValidNextStatuses('ON_THE_WAY');
console.log(`From ON_THE_WAY, can transition to: ${nextStatuses.join(', ')}`);

// Get valid statuses for specific delivery method
const homeDeliveryNext = OrderStatusValidatorService.getValidNextStatuses(
  'ON_THE_WAY',
  'HOME_DELIVERY'
);
console.log(`For home delivery: ${homeDeliveryNext.join(', ')}`);
```

### Check Final Statuses

```typescript
const isFinal = OrderStatusValidatorService.isFinalStatus('DELIVERED');
console.log(`DELIVERED is ${isFinal ? 'a final' : 'not a final'} status`);
```

## Error Handling

The service throws `OrderStatusValidationError` with detailed information:

```typescript
class OrderStatusValidationError extends Error {
  currentStatus: OrderStatus;
  targetStatus: OrderStatus;
  deliveryMethod?: DeliveryMethod;
}
```

## Business Rules

1. **Cancellation**: Customers can cancel their own orders in `WAITING_FOR_PAYMENT`; staff and admins can also cancel in `NEW`. The system can cancel unpaid orders in `WAITING_FOR_PAYMENT`.
2. **Delivery Method Restrictions**: `DELIVERED_PICKUP_POINT` is only valid for pickup-point delivery, and must precede `DELIVERED` for that delivery method.
3. **Sequential Flow**: Most status changes must follow the sequential order (no skipping steps)
4. **Hold State**: `ON_HOLD` can only be reached from `PROCESSING` and resumes to `PROCESSING`.
5. **Final States**: `DELIVERED`, `CANCELED`, `RETURN_TO_SENDER`, `RETURNED` are final states

## Integration Examples

Use `OrderStatusService.updateStatus` for changes, rather than saving an order
directly. Calls without an initiator are treated as trusted system operations.
An endpoint must pass its authenticated user's ID as the initiator, never an ID
or system flag from the request body. The service reloads the user's current
role and checks ownership where applicable.

```typescript
await statusService.updateStatus(
  {
    orderId,
    status: OrderStatus.PROCESSING,
    statusDatetime: DateTime.utc(),
    isVisibleToCustomer: true,
  },
  { type: 'user', userId: authenticatedUser.uuid }
);
```

The service writes the status and history atomically; cancellation also restores
or records stock in that transaction. History uses `shopcore` for both `source`
and `createdBy`, regardless of who initiated the change. Recovered-stock records
also use `shopcore` for `createdBy`. Historical entries with unknown authors use
the same fallback; it does not establish who actually made the change.
New history entries have no `updatedBy`. Generic user attribution and a
status-update endpoint are outside this issue's scope.

## Testing

Tests are available in `tests/functional/orders/order_status_validator.spec.ts`
and `tests/functional/orders/order_status_workflow.spec.ts`.

To run the tests:

```bash
npm test functional
```
