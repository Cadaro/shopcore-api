import { test } from '@japa/runner';
import { orderCreateDifferentItemAndDeliveryCurrency } from '#tests/data/orders/order_create_different_item_and_delivery_currency';
import TokenService from '#services/token_service';
import { orderCreateDifferentItemsCurrency } from '#tests/data/orders/order_create_different_items_currency';
import { CreateUser } from '#tests/data/users/user';
import { generateRoleUser } from '#tests/data/users/role_user';
import OrderService from '#services/order_service';
import { orderCreateWithAvailableStock } from '#tests/data/orders/order_create_with_available_stock';

test.group('Orders create', () => {
  const tokenService = new TokenService();

  test('rejects orders without items before resolving a delivery currency', async ({ assert }) => {
    await assert.rejects(
      () =>
        new OrderService().createOrder(
          { ...orderCreateWithAvailableStock, items: [] },
          'unused-user'
        ),
      'Order must contain at least one item'
    );
  });

  test('should fail create order with different currency between items and delivery', async ({
    client,
  }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);

    const response = await client
      .post('/api/orders')
      .bearerToken(token.token)
      .header('content-type', 'application/json')
      .json(orderCreateDifferentItemAndDeliveryCurrency);

    response.assertStatus(422);
  });

  test('should fail create order with different currency between items', async ({ client }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);

    const response = await client
      .post('/api/orders')
      .bearerToken(token.token)
      .header('content-type', 'application/json')
      .json(orderCreateDifferentItemsCurrency);

    response.assertStatus(422);
  });
});
