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
import { Permission } from '#types/enum/permission';
import { guestSessionCreationThrottle, loginThrottle, registrationThrottle } from '#start/limiter';

router
  .group(() => {
    // User and guest routes
    router.post('v1/guests', [GuestsController, 'store']).use(guestSessionCreationThrottle);
    router.post('payments/:provider/webhook', [PaymentsController, 'webhook']);
    router.group(() => {
      router
        .resource('stocks', StocksController)
        .params({ stocks: 'itemId' })
        .apiOnly()
        .only(['index', 'show'])
        .use('index', middleware.businessRateLimit({ group: 'read', allowGuests: true }))
        .use('show', middleware.businessRateLimit({ group: 'read', allowGuests: true }));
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
        .post('orders/:orderId/cancel', [OrdersController, 'cancel'])
        .use(middleware.permission({ permission: Permission.ORDERS_CREATE }))
        .use(middleware.businessRateLimit({ group: 'write' }));
      router
        .get('orders/:orderId/status-history', [OrderStatusController, 'history'])
        .use(middleware.permission({ permission: Permission.ORDERS_VIEW }))
        .use(middleware.businessRateLimit({ group: 'read' }));
      router
        .post('orders/:orderId/payments', [PaymentsController, 'store'])
        .use(middleware.permission({ permission: Permission.ORDERS_CREATE }))
        .use(middleware.businessRateLimit({ group: 'write' }));
      router
        .resource('customers/invoice-data', InvoiceCustomersController)
        .apiOnly()
        .only(['index', 'store'])
        .use(
          ['index', 'store'],
          middleware.permission({ permission: Permission.INVOICE_DATA_MANAGE })
        )
        .use('index', middleware.businessRateLimit({ group: 'read' }))
        .use('store', middleware.businessRateLimit({ group: 'write' }));
      router
        .put('customers/invoice-data', [InvoiceCustomersController, 'update'])
        .use(middleware.permission({ permission: Permission.INVOICE_DATA_MANAGE }));
    });
    // Admin/staff routes
    router
      .group(() => {
        router
          .post('stocks', [AdminStocksController, 'store'])
          .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
        router
          .patch('auth/users/:userId/role', [AdminUsersController, 'updateRole'])
          .use(middleware.permission({ permission: Permission.ROLES_ASSIGN }));
        router
          .get('stocks', [AdminStocksController, 'index'])
          .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
        router
          .get('stocks/:itemId', [AdminStocksController, 'show'])
          .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
        router
          .patch('stocks/:itemId', [AdminStocksController, 'update'])
          .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
        router
          .delete('stocks/:itemId', [AdminStocksController, 'destroy'])
          .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
        router
          .get('categories', [AdminCategoriesController, 'index'])
          .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
        router
          .get('categories/:categoryId', [AdminCategoriesController, 'show'])
          .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
        router
          .post('categories', [AdminCategoriesController, 'store'])
          .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
        router
          .patch('categories/:categoryId', [AdminCategoriesController, 'update'])
          .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
        router
          .delete('categories/:categoryId', [AdminCategoriesController, 'destroy'])
          .use(middleware.permission({ permission: Permission.PRODUCTS_MANAGE }));
        router
          .get('orders', [AdminOrdersController, 'index'])
          .use(middleware.permission({ permission: Permission.ORDERS_MANAGE }))
          .use(middleware.businessRateLimit({ group: 'read' }));
        router
          .get('orders/:orderId', [AdminOrdersController, 'show'])
          .use(middleware.permission({ permission: Permission.ORDERS_MANAGE }))
          .use(middleware.businessRateLimit({ group: 'read' }));
        router
          .get('orders/:orderId/status-history', [AdminOrderStatusController, 'history'])
          .use(middleware.permission({ permission: Permission.ORDERS_MANAGE }))
          .use(middleware.businessRateLimit({ group: 'read' }));
        router
          .post('orders/:orderId/cancel', [AdminOrderStatusController, 'cancel'])
          .use(middleware.permission({ permission: Permission.ORDERS_MANAGE }))
          .use(middleware.businessRateLimit({ group: 'write' }));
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
