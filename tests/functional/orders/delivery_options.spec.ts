import { test } from '@japa/runner';
import DeliveryOption from '#models/delivery_option';
import Order from '#models/order';
import TokenService from '#services/token_service';
import AdminDeliveryOptionService from '#services/admin_delivery_option_service';
import DeliveryOptionService from '#services/delivery_option_service';
import { Currency } from '#types/enum/currency_code';
import { CountryCode } from '#types/enum/country_code';
import { DeliveryMethod } from '#types/enum/delivery_method';
import { orderCreateWithAvailableStock } from '#tests/data/orders/order_create_with_available_stock';
import { CreateUser } from '#tests/data/users/user';
import { generateRoleUser } from '#tests/data/users/role_user';
import { generateRoleAdmin } from '#tests/data/users/role_admin';
import { generateRoleStaff } from '#tests/data/users/role_staff';
import clearRateLimits from '#tests/helpers/clear_rate_limits';
import db from '@adonisjs/lucid/services/db';

test.group('Delivery options', (group) => {
  let ids: {
    selected: number;
    cheap: number;
    pickup: number;
    unavailable: number;
    pickupSek: number;
    otherCountry: number;
    wrongCurrency: number;
  };
  let token: string;

  group.setup(async () => {
    const user = await new CreateUser(generateRoleUser()).create();
    token = (await new TokenService().createToken(user)).token;
    const common = {
      courier: 'Test courier',
      countryCode: CountryCode.DE,
      currency: Currency.EUR,
      vatRate: 0.19,
    };
    const [selected, cheap, pickup, unavailable, pickupSek, otherCountry, wrongCurrency] =
      await DeliveryOption.createMany([
        {
          ...common,
          courier: 'Cheaper courier',
          method: DeliveryMethod.HOME_DELIVERY,
          price: 12,
          isAvailable: true,
        },
        {
          ...common,
          method: DeliveryMethod.HOME_DELIVERY,
          price: 3.25,
          isAvailable: true,
        },
        {
          ...common,
          method: DeliveryMethod.PERSONAL_PICKUP,
          price: 0,
          isAvailable: true,
        },
        {
          ...common,
          method: DeliveryMethod.HOME_DELIVERY,
          price: 1,
          isAvailable: false,
        },
        {
          ...common,
          countryCode: CountryCode.SE,
          currency: Currency.SEK,
          method: DeliveryMethod.PERSONAL_PICKUP,
          price: 0,
          isAvailable: true,
        },
        {
          ...common,
          countryCode: CountryCode.FR,
          method: DeliveryMethod.HOME_DELIVERY,
          price: 0.01,
          isAvailable: true,
        },
        {
          ...common,
          courier: 'Other currency courier',
          currency: Currency.CHF,
          method: DeliveryMethod.HOME_DELIVERY,
          price: 1,
          isAvailable: true,
        },
      ]);
    ids = {
      selected: selected.id,
      cheap: cheap.id,
      pickup: pickup.id,
      unavailable: unavailable.id,
      pickupSek: pickupSek.id,
      otherCountry: otherCountry.id,
      wrongCurrency: wrongCurrency.id,
    };
  });
  group.teardown(async () => {
    await DeliveryOption.query().whereIn('id', Object.values(ids)).delete();
  });

  test('lists available options for guests', async ({ client, assert }) => {
    await clearRateLimits();
    const guest = await client.post('/api/v1/guests');
    guest.assertStatus(201);
    const response = await client
      .get('/api/delivery-options')
      .qs({ countryCode: CountryCode.DE })
      .header('X-Guest-Token', guest.body().guest_token);
    response.assertStatus(200);
    const options = response.body();
    assert.include(
      options.map((option: { optionId: number }) => option.optionId),
      ids.selected
    );
    assert.notInclude(
      options.map((option: { optionId: number }) => option.optionId),
      ids.unavailable
    );
    assert.notInclude(
      options.map((option: { optionId: number }) => option.optionId),
      ids.otherCountry
    );
    const selected = options.find(
      (option: { optionId: number }) => option.optionId === ids.selected
    );
    assert.deepEqual(selected, {
      optionId: ids.selected,
      courier: 'Cheaper courier',
      method: DeliveryMethod.HOME_DELIVERY,
      countryCode: CountryCode.DE,
      price: 12,
      currency: Currency.EUR,
      vatRate: 0.19,
    });
  });

  test('lists active and inactive options only to authorized catalog managers', async ({
    client,
    assert,
  }) => {
    for (const roleData of [generateRoleAdmin(), generateRoleStaff()]) {
      const user = await new CreateUser(roleData).create();
      const accessToken = (await new TokenService().createToken(user)).token;
      const response = await client.get('/api/admin/delivery-options').bearerToken(accessToken);
      response.assertStatus(200);
      const options = response.body() as Array<{
        optionId: number;
        countryCode: CountryCode;
        isAvailable: boolean;
      }>;
      assert.include(
        options.map((option) => option.optionId),
        ids.selected
      );
      assert.include(
        options.map((option) => option.optionId),
        ids.unavailable
      );
      assert.include(
        options.map((option) => option.optionId),
        ids.otherCountry
      );
      assert.equal(
        options.find((option) => option.optionId === ids.unavailable)?.isAvailable,
        false
      );
      assert.equal(options.find((option) => option.optionId === ids.selected)?.isAvailable, true);
      assert.equal(
        options.find((option) => option.optionId === ids.otherCountry)?.countryCode,
        CountryCode.FR
      );
      assert.deepEqual(
        options.find((option) => option.optionId === ids.unavailable),
        {
          optionId: ids.unavailable,
          courier: 'Test courier',
          method: DeliveryMethod.HOME_DELIVERY,
          countryCode: CountryCode.DE,
          price: 1,
          currency: Currency.EUR,
          vatRate: 0.19,
          isAvailable: false,
        }
      );
    }

    const customerResponse = await client.get('/api/admin/delivery-options').bearerToken(token);
    customerResponse.assertStatus(403);

    const anonymousResponse = await client.get('/api/admin/delivery-options');
    anonymousResponse.assertStatus(401);
  });

  test('returns mapped DTOs rather than database models from both listing services', async ({
    assert,
  }) => {
    const customerOptions = await new DeliveryOptionService().fetchAvailableOptions(CountryCode.DE);
    const adminOptions = await new AdminDeliveryOptionService().fetchAllOptions();
    const customerOption = customerOptions.find((option) => option.optionId === ids.selected);
    const adminOption = adminOptions.find((option) => option.optionId === ids.unavailable);
    assert.exists(customerOption);
    assert.exists(adminOption);
    assert.notInstanceOf(customerOption, DeliveryOption);
    assert.notInstanceOf(adminOption, DeliveryOption);
    assert.notProperty(customerOption, 'isAvailable');
    assert.propertyVal(adminOption, 'isAvailable', false);
  });

  test('rejects unknown, unavailable and wrong-currency selections', async ({ client }) => {
    for (const optionId of [
      4294967295,
      ids.unavailable,
      ids.otherCountry,
      ids.wrongCurrency,
      '1',
      0,
      -1,
      1.5,
      4294967296,
    ]) {
      const response = await client
        .post('/api/orders')
        .bearerToken(token)
        .json({
          ...orderCreateWithAvailableStock,
          delivery: { ...orderCreateWithAvailableStock.delivery, optionId },
        });
      response.assertStatus(422);
    }
  });

  test('validates the market and requires a matching delivery address country', async ({
    client,
  }) => {
    for (const countryCode of [undefined, 'XX']) {
      const response = await client
        .get('/api/delivery-options')
        .bearerToken(token)
        .qs(countryCode ? { countryCode } : {});
      response.assertStatus(422);
    }
    const frenchOptions = await client
      .get('/api/delivery-options')
      .bearerToken(token)
      .qs({ countryCode: CountryCode.FR });
    frenchOptions.assertStatus(200);
    frenchOptions.assertBodyContains([{ optionId: ids.otherCountry }]);

    for (const countryCode of [undefined, 'XX']) {
      const response = await client
        .post('/api/orders')
        .bearerToken(token)
        .json({
          ...orderCreateWithAvailableStock,
          delivery: { ...orderCreateWithAvailableStock.delivery, countryCode },
        });
      response.assertStatus(422);
    }
    const mismatch = await client
      .post('/api/orders')
      .bearerToken(token)
      .json({
        ...orderCreateWithAvailableStock,
        delivery: {
          ...orderCreateWithAvailableStock.delivery,
          optionId: ids.selected,
          address: {
            ...orderCreateWithAvailableStock.delivery.address,
            countryCode: CountryCode.FR,
            postalCode: '75001',
          },
        },
      });
    mismatch.assertStatus(422);
  });

  test('snapshots catalog prices and excludes personal pickup, even after catalog edits', async ({
    client,
    assert,
  }) => {
    const response = await client
      .post('/api/orders')
      .bearerToken(token)
      .json({
        ...orderCreateWithAvailableStock,
        delivery: {
          ...orderCreateWithAvailableStock.delivery,
          optionId: ids.selected,
          deliveryPrice: 0.01,
        },
      });
    response.assertStatus(201);
    const orderId = response.body().orderId;
    let order = await Order.findByOrFail('orderId', orderId);
    assert.equal(order.deliveryPrice, 12);
    assert.equal(order.cheapestDeliveryPrice, 3.25);
    assert.isNumber(order.deliveryOptionId);
    assert.equal(order.deliveryOptionId, ids.selected);
    await DeliveryOption.query()
      .whereIn('id', [ids.selected, ids.cheap])
      .update({ price: 9999, is_available: false });
    order = await Order.findByOrFail('orderId', orderId);
    assert.equal(order.deliveryPrice, 12);
    assert.equal(order.cheapestDeliveryPrice, 3.25);
    await DeliveryOption.query().where('id', ids.selected).delete();
    order = await Order.findByOrFail('orderId', orderId);
    assert.equal(order.deliveryOptionId, ids.selected);
    await DeliveryOption.query().where('id', ids.cheap).update({ price: 325, is_available: true });
  });

  test('records personal pickup separately and uses eligible non-pickup options', async ({
    client,
    assert,
  }) => {
    const response = await client
      .post('/api/orders')
      .bearerToken(token)
      .json({
        ...orderCreateWithAvailableStock,
        delivery: {
          optionId: ids.pickup,
          countryCode: CountryCode.DE,
          pickupPointId: 'irrelevant-point',
        },
      });
    response.assertStatus(201);
    const order = await Order.findByOrFail('orderId', response.body().orderId);
    assert.equal(order.deliveryMethod, DeliveryMethod.PERSONAL_PICKUP);
    assert.isNull(order.pickupPointId);
    assert.equal(order.deliveryPrice, 0);
    assert.equal(order.cheapestDeliveryPrice, 3.25);
  });

  test('uses the committed availability when a catalog update is in progress', async ({
    client,
    assert,
  }) => {
    const option = await DeliveryOption.create({
      courier: 'Concurrent test courier',
      method: DeliveryMethod.HOME_DELIVERY,
      countryCode: CountryCode.DE,
      price: 4,
      currency: Currency.EUR,
      vatRate: 0.19,
      isAvailable: true,
    });
    const trx = await db.transaction();
    const knexClient = db.connection().getWriteClient().client;
    let onQuery: (query: { sql: string }) => void = () => {};
    const queryStarted = new Promise<void>((resolve) => {
      onQuery = (query) => {
        if (/select .* from `delivery_options`/i.test(query.sql)) resolve();
      };
      knexClient.on('query', onQuery);
    });
    try {
      await trx.from('delivery_options').where('id', option.id).update({ is_available: false });
      const pending = Promise.resolve(
        client
          .post('/api/orders')
          .bearerToken(token)
          .json({
            ...orderCreateWithAvailableStock,
            delivery: { ...orderCreateWithAvailableStock.delivery, optionId: option.id },
          })
      );
      await queryStarted;
      await trx.commit();
      const response = await pending;
      response.assertStatus(422);
      assert.equal(response.body().code, 'DOMAIN_RULE_VIOLATION');
    } finally {
      knexClient.off('query', onQuery);
      if (!trx.isCompleted) await trx.rollback();
      await option.delete();
    }
  });

  test('uses zero as the cheapest delivery when only personal pickup is available', async ({
    client,
    assert,
  }) => {
    const response = await client
      .post('/api/orders')
      .bearerToken(token)
      .json({
        ...orderCreateWithAvailableStock,
        delivery: { optionId: ids.pickupSek, countryCode: CountryCode.SE },
        items: orderCreateWithAvailableStock.items.map((item) => ({
          ...item,
          currency: Currency.SEK,
        })),
      });
    response.assertStatus(201);
    const order = await Order.findByOrFail('orderId', response.body().orderId);
    assert.equal(order.cheapestDeliveryPrice, 0);
  });
});
