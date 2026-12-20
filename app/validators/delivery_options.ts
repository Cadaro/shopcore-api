import { CountryCode } from '#types/enum/country_code';
import vine from '@vinejs/vine';

export const listDeliveryOptionsValidator = vine.compile(
  vine.object({
    countryCode: vine.enum(CountryCode),
  })
);
