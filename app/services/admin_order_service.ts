import { DomainRuleException, NotFoundException } from '#exceptions/domain_exception';
import orderPaginationConfig from '#config/pagination';
import { orderSortColumns } from '#common/pagination';
import OrderDataMapper from '#mappers/order/order_data_mapper';
import PaginationDataMapper from '#mappers/pagination_data_mapper';
import Order from '#models/order';
import type { OrderDataDto, OrderListFilters, OrderSummaryDto } from '#types/order';
import type { PaginationQuery } from '#types/pagination';
import { DateTime } from 'luxon';

export default class AdminOrderService {
  private orderDataMapper = new OrderDataMapper();
  private paginationDataMapper = new PaginationDataMapper();

  async fetchOrderPage(pagination: PaginationQuery, filters: OrderListFilters) {
    const page = pagination.page ?? orderPaginationConfig.defaultPage;
    const perPage = pagination.perPage ?? orderPaginationConfig.defaultPerPage;
    const [sortField, sortDirection] = (pagination.sort ?? 'createdAt:desc').split(':');
    const sortColumn = orderSortColumns[sortField];
    if (!sortColumn || (sortDirection !== 'asc' && sortDirection !== 'desc')) {
      throw new DomainRuleException('Invalid order pagination sort', [
        { field: 'sort', rule: 'enum', message: 'Invalid sort field or direction' },
      ]);
    }

    if (
      filters.createdAtFrom &&
      filters.createdAtTo &&
      filters.createdAtFrom > filters.createdAtTo
    ) {
      throw new DomainRuleException('Invalid order date range', [
        {
          field: 'createdAtTo',
          rule: 'after_or_equal',
          message: 'The end date must be on or after the start date',
        },
      ]);
    }

    const query = Order.query();
    if (filters.status) {
      query.where('status', filters.status);
    }
    if (filters.customerEmail) {
      query.whereRaw('LOWER(email) = ?', [filters.customerEmail.toLowerCase()]);
    }
    if (filters.createdAtFrom) {
      query.where('created_at', '>=', `${filters.createdAtFrom} 00:00:00`);
    }
    if (filters.createdAtTo) {
      const endExclusive = DateTime.fromISO(filters.createdAtTo, { zone: 'utc' })
        .plus({ days: 1 })
        .startOf('day')
        .toFormat('yyyy-MM-dd');
      query.where('created_at', '<', `${endExclusive} 00:00:00`);
    }

    const paginator = await query
      .orderBy(sortColumn, sortDirection)
      .orderBy('id', 'asc')
      .preload('details')
      .paginate(page, perPage);
    const summaries: Array<OrderSummaryDto> = this.orderDataMapper.mapOrderModelToOrderSummaryType(
      paginator.all()
    );
    const meta = paginator.getMeta();
    return this.paginationDataMapper.map(summaries, meta.currentPage, meta.perPage, meta.total);
  }

  async fetchSingleOrder(orderId: string): Promise<OrderDataDto> {
    const order = await Order.query()
      .where('orderId', orderId)
      .preload('details')
      .preload('deliveryAddress')
      .first();
    if (!order) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }
    return this.orderDataMapper.mapOrderModelToOrderDataType(order);
  }
}
