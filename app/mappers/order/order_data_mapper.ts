import Order from '#models/order';
import {
  OrderDetailCreateDb,
  OrderSummaryDto,
  OrderWithDetailsDb,
  OrderDataDto,
  ResolvedOrderCreateDto,
  OrderHeadDb,
} from '#types/order';
import { OrderStatus } from '#types/enum/order_status';
import { randomUUID } from 'crypto';
import { DeliveryAddressDb } from '#types/delivery_data';
import { DeliveryMethod } from '#types/enum/delivery_method';
import logger from '@adonisjs/core/services/logger';
import { Address } from '#types/address';
import { DomainRuleException } from '#exceptions/domain_exception';
import { sumLineAmounts } from '#common/money';
import { PaymentMethod } from '#types/enum/payment_method';

export default class OrderDataMapper {
  mapOrderModelToOrderDataType(orderModel: Order): OrderDataDto {
    const result: Partial<OrderDataDto> = {
      orderId: orderModel.orderId,
      status: orderModel.status,
      email: orderModel.email,
      phoneNumber: orderModel.phoneNumber,
      paymentMethod: orderModel.paymentMethod,
      delivery: {
        courier: orderModel.courier,
        method: orderModel.deliveryMethod,
        deliveryPrice: orderModel.deliveryPrice,
        deliveryCurrency: orderModel.deliveryCurrency,
        deliveryVatRate: orderModel.deliveryVatRate,
      },
      details: orderModel.details.map((sku) => ({
        itemId: sku.itemId,
        sku: sku.sku,
        itemName: sku.itemName,
        qty: sku.qty,
        itemPrice: sku.itemPrice,
        currency: sku.currency,
        vatAmount: sku.vatAmount,
        vatRate: sku.vatRate,
      })),
      createdAt: orderModel.createdAt,
    };

    if (orderModel.firstName) {
      result.firstName = orderModel.firstName;
    }

    if (orderModel.lastName) {
      result.lastName = orderModel.lastName;
    }

    if (orderModel.companyName) {
      result.companyName = orderModel.companyName;
    }

    if (orderModel.additionalNote) {
      result.delivery!.additionalNote = orderModel.additionalNote;
    }

    if (orderModel.deliveryMethod === DeliveryMethod.PICKUP_POINT) {
      if (!orderModel.pickupPointId) {
        throw new DomainRuleException('Missing pickup point ID for PICKUP_POINT method');
      }
      result.delivery!.pickupPointId = orderModel.pickupPointId;
    }

    if (orderModel.deliveryMethod === DeliveryMethod.HOME_DELIVERY) {
      if (!orderModel.deliveryAddress) {
        throw new DomainRuleException('Missing delivery address for HOME_DELIVERY method');
      }
      result.delivery!.address = {
        streetName: orderModel.deliveryAddress.streetName,
        streetNumber: orderModel.deliveryAddress.streetNumber,
        city: orderModel.deliveryAddress.city,
        postalCode: orderModel.deliveryAddress.postalCode,
        countryCode: orderModel.deliveryAddress.countryCode,
      };

      if (orderModel.deliveryAddress.apartmentNumber) {
        result.delivery!.address!.apartmentNumber = orderModel.deliveryAddress.apartmentNumber;
      }
      if (orderModel.deliveryAddress.region) {
        result.delivery!.address!.region = orderModel.deliveryAddress.region;
      }
    }

    return result as OrderDataDto;
  }

  mapOrderModelToOrderSummaryType(ordersWithDetailsDb: Array<Order>): Array<OrderSummaryDto> {
    const orderSummaries: Array<OrderSummaryDto> = [];
    ordersWithDetailsDb.forEach((order) => {
      if (order.details.length === 0) {
        throw new DomainRuleException(`Order ${order.orderId} has no details`);
      }
      //check if all items have the same currency
      const allItemsSameCurrency = order.details.every(
        (item) => item.currency === order.details[0].currency
      );
      if (!allItemsSameCurrency) {
        throw new DomainRuleException(`Order ${order.orderId} has items with different currencies`);
      }
      if (order.details[0].currency !== order.deliveryCurrency) {
        throw new DomainRuleException(
          `Order ${order.orderId} has different currency between items and delivery`
        );
      }

      const totalAmount = sumLineAmounts(
        order.details.map((item) => ({ amount: item.itemPrice, qty: item.qty }))
      );
      const itemsCount = order.details.reduce((count, item) => count + item.qty, 0);
      orderSummaries.push({
        orderId: order.orderId,
        status: order.status,
        itemsCount,
        totalAmount,
        courier: order.courier,
        deliveryMethod: order.deliveryMethod,
        currency: order.details[0].currency,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        paymentMethod: order.paymentMethod,
      });
    });
    return orderSummaries;
  }

  mapOrderCreateRequestTypeToOrderWithDetailsModel(
    orderCreate: ResolvedOrderCreateDto
  ): OrderWithDetailsDb {
    //check if all items have the same currency
    const allItemsSameCurrency = orderCreate.items.every(
      (item) => item.currency === orderCreate.items[0].currency
    );
    if (!allItemsSameCurrency) {
      logger.error('Currency mismatch between items in the order');
      throw new DomainRuleException('Order has items with different currencies');
    }
    if (orderCreate.items[0].currency !== orderCreate.delivery.deliveryCurrency) {
      logger.error('Currency mismatch between items and delivery');
      throw new DomainRuleException('Order has different currency between items and delivery');
    }

    logger.info('All items have the same currency, proceeding with mapping');
    const orderId = randomUUID();
    logger.info(`Assigned order id: ${orderId}`);
    const orderHeadDb: OrderHeadDb = {
      orderId,
      firstName: orderCreate.firstName,
      lastName: orderCreate.lastName,
      companyName: orderCreate.companyName,
      email: orderCreate.email,
      phoneNumber: orderCreate.phoneNumber,
      status:
        orderCreate.paymentMethod === PaymentMethod.CASH_ON_DELIVERY
          ? OrderStatus.NEW
          : OrderStatus.WAITING_FOR_PAYMENT,
      courier: orderCreate.delivery.courier,
      deliveryMethod: orderCreate.delivery.method,
      pickupPointId:
        orderCreate.delivery.method === DeliveryMethod.PICKUP_POINT
          ? orderCreate.delivery.pickupPointId
          : undefined,
      additionalNote: orderCreate.delivery.additionalNote,
      deliveryPrice: orderCreate.delivery.deliveryPrice,
      deliveryCurrency: orderCreate.delivery.deliveryCurrency,
      deliveryVatRate: orderCreate.delivery.deliveryVatRate,
      paymentMethod: orderCreate.paymentMethod,
    };
    logger.info(`Mapped order head: ${JSON.stringify(orderHeadDb)}`);
    const orderSkuDb: Array<OrderDetailCreateDb> = [];
    orderCreate.items.map((sku) => {
      const result: OrderDetailCreateDb = {
        itemId: sku.itemId,
        itemName: sku.itemName,
        qty: sku.qty,
        itemPrice: sku.itemPrice,
        currency: sku.currency,
        vatAmount: sku.vatAmount,
        vatRate: sku.vatRate,
      };
      orderSkuDb.push(result);
    });
    logger.info(`Mapped order SKUs: ${JSON.stringify(orderSkuDb)}`);

    const orderWithDetailsDb: OrderWithDetailsDb = {
      orderHead: orderHeadDb,
      details: orderSkuDb,
    };
    return orderWithDetailsDb;
  }

  mapOrderCreateRequestTypeToDeliveryAddressModel(
    orderDeliveryAddress: Address
  ): DeliveryAddressDb {
    const orderAddressDb: DeliveryAddressDb = {
      streetName: orderDeliveryAddress.streetName,
      streetNumber: orderDeliveryAddress.streetNumber,
      apartmentNumber: orderDeliveryAddress.apartmentNumber,
      city: orderDeliveryAddress.city,
      postalCode: orderDeliveryAddress.postalCode,
      countryCode: orderDeliveryAddress.countryCode,
      region: orderDeliveryAddress.region,
    };
    logger.info(`Mapped delivery address: ${JSON.stringify(orderAddressDb)}`);
    return orderAddressDb;
  }
}
