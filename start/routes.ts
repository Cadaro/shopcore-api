/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import { middleware } from './kernel.js';
import router from '@adonisjs/core/services/router';
import OrdersController from '#controllers/orders_controller';
import OrderStatusController from '#controllers/order_status_controller';
import AdminOrdersController from '#controllers/admin_orders_controller';
import AdminUsersController from '#controllers/admin_users_controller';
import AdminOrderStatusController from '#controllers/admin_order_status_controller';
import TokenController from '#controllers/token_controller';
import UsersController from '#controllers/users_controller';
import StocksController from '#controllers/stocks_controller';
import AdminStocksController from '#controllers/admin_stocks_controller';
import AdminCategoriesController from '#controllers/admin_categories_controller';
import InvoiceCustomersController from '#controllers/invoice_customers_controller';
import GuestsController from '#controllers/guests_controller';
import PaymentsController from '#controllers/payments_controller';
import CustomerReturnsController from '#controllers/customer_returns_controller';
import AdminReturnsController from '#controllers/admin_returns_controller';
import DeliveryOptionsController from '#controllers/delivery_options_controller';
import AdminDeliveryOptionsController from '#controllers/admin_delivery_options_controller';
import { Permission } from '#types/enum/permission';
import { guestSessionCreationThrottle, loginThrottle, registrationThrottle } from '#start/limiter';

router
  .group(() => {
    // Guest and public webhook routes
    router
      .group(() => {
        router.post('guests', [GuestsController, 'store']).use(guestSessionCreationThrottle);
      })
      .prefix('v1');
    router
      .group(() => {
        router.post(':provider/webhook', [PaymentsController, 'webhook']);
      })
      .prefix('payments');

    // Customer-facing domain routes
    router.group(() => {
      router
        .get('delivery-options', [DeliveryOptionsController, 'index'])
        .use(middleware.businessRateLimit({ group: 'read', allowGuests: true }));
      // Stocks
      router
        .resource('stocks', StocksController)
        .params({ stocks: 'itemId' })
        .apiOnly()
        .only(['index', 'show'])
        .use('index', middleware.businessRateLimit({ group: 'read', allowGuests: true }))
        .use('show', middleware.businessRateLimit({ group: 'read', allowGuests: true }));

      // Orders
      router
        .resource('orders', OrdersController)
        .params({ orders: 'orderId' })
        .apiOnly()
        .only(['index', 'store', 'show'])
        .use('index', middleware.permission({ permission: Permission.ORDERS_VIEW }))
        .use('store', middleware.permission({ permission: Permission.ORDERS_CREATE }))
        .use('show', middleware.permission({ permission: Permission.ORDERS_VIEW }))
        .use('index', middleware.businessRateLimit({ group: 'read' }))
        .use('store', middleware.businessRateLimit({ group: 'write' }))
        .use('show', middleware.businessRateLimit({ group: 'read' }));
      router
        .group(() => {
          router
            .get(':orderId/returns', [CustomerReturnsController, 'index'])
            .use(middleware.permission({ permission: Permission.RETURNS_CREATE }))
            .use(middleware.businessRateLimit({ group: 'read' }));
          router
            .post(':orderId/returns', [CustomerReturnsController, 'store'])
            .use(middleware.permission({ permission: Permission.RETURNS_CREATE }))
            .use(middleware.businessRateLimit({ group: 'write' }));
          router
            .post(':orderId/cancel', [OrdersController, 'cancel'])
            .use(middleware.permission({ permission: Permission.ORDERS_CREATE }))
            .use(middleware.businessRateLimit({ group: 'write' }));
          router
            .get(':orderId/status-history', [OrderStatusController, 'history'])
            .use(middleware.permission({ permission: Permission.ORDERS_VIEW }))
            .use(middleware.businessRateLimit({ group: 'read' }));
          router
            .post(':orderId/payments', [PaymentsController, 'store'])
            .use(middleware.permission({ permission: Permission.ORDERS_CREATE }))
            .use(middleware.businessRateLimit({ group: 'write' }));
        })
        .prefix('orders');

      // Invoice data
      router
        .group(() => {
          router
            .resource('invoice-data', InvoiceCustomersController)
            .as('customers_invoice_data')
            .apiOnly()
            .only(['index', 'store'])
            .use(
              ['index', 'store'],
              middleware.permission({ permission: Permission.INVOICE_DATA_MANAGE })
            )
            .use('index', middleware.businessRateLimit({ group: 'read' }))
            .use('store', middleware.businessRateLimit({ group: 'write' }));
          router
            .put('invoice-data', [InvoiceCustomersController, 'update'])
            .use(middleware.permission({ permission: Permission.INVOICE_DATA_MANAGE }));
        })
        .prefix('customers');
    });

    // Admin/staff domain routes
    router
      .group(() => {
        // User roles
        router
          .patch('auth/users/:userId/role', [AdminUsersController, 'updateRole'])
          .use(middleware.permission({ permission: Permission.ROLES_ASSIGN }));

        // Delivery options
        router
          .resource('delivery-options', AdminDeliveryOptionsController)
          .as('admin_delivery_options')
          .apiOnly()
          .only(['index'])
          .use('index', middleware.permission({ permission: Permission.PRODUCTS_MANAGE }))
          .use('index', middleware.businessRateLimit({ group: 'read' }));

        // Stocks
        router
          .resource('stocks', AdminStocksController)
          .as('admin_stocks')
          .params({ stocks: 'itemId' })
          .apiOnly()
          .only(['index', 'show', 'store', 'destroy'])
          .use(
            ['index', 'show', 'store', 'destroy'],
            middleware.permission({
              permission: Permission.PRODUCTS_MANAGE,
            })
          );
        router
          .group(() => {
            router
              .patch(':itemId', [AdminStocksController, 'update'])
              .as('admin_stocks.update')
              .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
          })
          .prefix('stocks');

        // Categories
        router
          .resource('categories', AdminCategoriesController)
          .as('admin_categories')
          .params({ categories: 'categoryId' })
          .apiOnly()
          .only(['index', 'show', 'store', 'destroy'])
          .use(
            ['index', 'show', 'store', 'destroy'],
            middleware.permission({
              permission: Permission.PRODUCTS_MANAGE,
            })
          );
        router
          .group(() => {
            router
              .patch(':categoryId', [AdminCategoriesController, 'update'])
              .as('admin_categories.update')
              .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
          })
          .prefix('categories');

        // Orders
        router
          .resource('orders', AdminOrdersController)
          .as('admin_orders')
          .params({ orders: 'orderId' })
          .apiOnly()
          .only(['index', 'show'])
          .use(
            ['index', 'show'],
            middleware.permission({
              permission: Permission.ORDERS_MANAGE,
            })
          )
          .use(['index', 'show'], middleware.businessRateLimit({ group: 'read' }));
        router
          .group(() => {
            router
              .get(':orderId/returns', [AdminReturnsController, 'index'])
              .use(middleware.permission({ permission: Permission.RETURNS_MANAGE }))
              .use(middleware.businessRateLimit({ group: 'read' }));
            router
              .post(':orderId/returns/:returnId/inspect', [AdminReturnsController, 'inspect'])
              .use(middleware.permission({ permission: Permission.RETURNS_MANAGE }))
              .use(middleware.businessRateLimit({ group: 'write' }));
            router
              .get(':orderId/refunds', [AdminReturnsController, 'refunds'])
              .use(middleware.permission({ permission: Permission.RETURNS_MANAGE }))
              .use(middleware.businessRateLimit({ group: 'read' }));
            router
              .post(':orderId/refunds', [AdminReturnsController, 'createRefund'])
              .use(middleware.permission({ permission: Permission.RETURNS_MANAGE }))
              .use(middleware.businessRateLimit({ group: 'write' }));
            router
              .post(':orderId/cod-payment', [AdminReturnsController, 'recordCodPayment'])
              .use(middleware.permission({ permission: Permission.ORDERS_MANAGE }))
              .use(middleware.businessRateLimit({ group: 'write' }));
            router
              .get(':orderId/status-history', [AdminOrderStatusController, 'history'])
              .use(middleware.permission({ permission: Permission.ORDERS_MANAGE }))
              .use(middleware.businessRateLimit({ group: 'read' }));
            router
              .post(':orderId/cancel', [AdminOrderStatusController, 'cancel'])
              .use(middleware.permission({ permission: Permission.ORDERS_MANAGE }))
              .use(middleware.businessRateLimit({ group: 'write' }));
            router
              .patch(':orderId/status', [AdminOrderStatusController, 'updateStatus'])
              .use(middleware.permission({ permission: Permission.ORDERS_MANAGE }))
              .use(middleware.businessRateLimit({ group: 'write' }));
          })
          .prefix('orders');
        router
          .group(() => {
            router
              .post(':refundId/confirm', [AdminReturnsController, 'confirmManualRefund'])
              .use(middleware.permission({ permission: Permission.RETURNS_MANAGE }))
              .use(middleware.businessRateLimit({ group: 'write' }));
          })
          .prefix('refunds');
      })
      .prefix('admin');
    // Authentication routes
    router
      .group(() => {
        router
          .resource('users', UsersController)
          .only(['index'])
          .apiOnly()
          .use('index', middleware.permission({ permission: Permission.USERS_VIEW }));
        router
          .patch('users', [UsersController, 'update'])
          .use(middleware.permission({ permission: Permission.USERS_UPDATE }));
        router
          .resource('users', UsersController)
          .apiOnly()
          .only(['store'])
          .use('store', registrationThrottle);
        router.post('token', [TokenController, 'store']).use(loginThrottle);
        router.delete('token', [TokenController, 'destroy']).use(middleware.user());
      })
      .prefix('auth');
  })
  .prefix('api');
